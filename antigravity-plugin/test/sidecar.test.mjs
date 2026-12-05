import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { startServer } from '../agy-quantchem-suite/sidecars/quantchem_workbench/server.mjs';
import { SUITE_VERSION } from '../agy-quantchem-suite/sidecars/quantchem_workbench/qc_service.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '../..');
const FIXTURES_DIR = join(REPO_ROOT, 'tests', 'fixtures');

function createHarnessSdk(expectedToken) {
  class Response {
    constructor(body, { status = 200, contentType = 'text/plain', headers = {} } = {}) {
      this.body = body;
      this.status = status;
      this.contentType = contentType;
      this.headers = headers;
    }
  }

  class SidecarApp {
    constructor() {
      this.pages = new Map();
      this.apis = new Map();
      this.server = null;
      this.port = 0;
    }

    page(path, handler) {
      this.pages.set(path, handler);
    }

    api(path, handler, method = 'POST') {
      this.apis.set(`${method.toUpperCase()} ${path}`, handler);
    }

    async run() {
      this.server = http.createServer(async (req, res) => {
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const method = (req.method || 'GET').toUpperCase();

        if (method === 'GET' && this.pages.has(url.pathname)) {
          const html = await this.pages.get(url.pathname)();
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(html);
          return;
        }

        const token = req.headers['x-antigravity-sidecar-token'];
        const handler = this.apis.get(`${method} ${url.pathname}`);
        if (!handler) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'not_found' }));
          return;
        }

        if (method === 'POST' && expectedToken && token !== expectedToken) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'unauthorized' }));
          return;
        }

        let body = {};
        if (method === 'POST') {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const raw = Buffer.concat(chunks).toString('utf8').trim();
          if (raw) body = JSON.parse(raw);
        }

        const out = await handler(body);
        if (out instanceof Response) {
          res.writeHead(out.status, { 'Content-Type': out.contentType, ...out.headers });
          res.end(out.body);
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(out));
      });

      await new Promise(r => this.server.listen(0, '127.0.0.1', r));
      this.port = this.server.address().port;
    }

    async close() {
      if (this.server) {
        await new Promise(r => this.server.close(r));
      }
    }
  }

  return { SidecarApp, Response };
}

test('fail-closed: refuses to start without ANTIGRAVITY_SIDECAR_UI_TOKEN', async () => {
  const started = await startServer({
    loadSdk: async () => createHarnessSdk(''),
    env: { ...process.env, ANTIGRAVITY_SIDECAR_UI_TOKEN: '' },
  });
  assert.equal(started, null);
});

test('real Sidecar HTTP security + live Python backend round-trip', async () => {
  const token = 'test-quantchem-token-050';
  const started = await startServer({
    loadSdk: async () => createHarnessSdk(token),
    env: {
      ...process.env,
      ANTIGRAVITY_SIDECAR_UI_TOKEN: token,
      QUANTCHEM_REPO_ROOT: REPO_ROOT,
      GAUSSIAN_ALLOW_REAL_EXECUTION: 'false',
    },
  });
  assert.ok(started, 'Sidecar should start when token is present');
  const baseUrl = `http://127.0.0.1:${started.app.port}`;
  const postJson = async (path, payload = {}, useToken = true) => {
    const headers = { 'Content-Type': 'application/json' };
    if (useToken) headers['X-Antigravity-Sidecar-Token'] = token;
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    return { status: res.status, data: await res.json() };
  };

  try {
    // 1. HTML page serves isolated --qc-* UI
    const pageRes = await fetch(`${baseUrl}/`);
    assert.equal(pageRes.status, 200);
    const html = await pageRes.text();
    assert.match(html, /QuantChem Suite/);
    assert.match(html, /--qc-bg/);
    assert.ok(html.includes(`v${SUITE_VERSION}`));

    // 2. GET on POST-only API routes returns 405 Method Not Allowed
    for (const ep of ['/api/health', '/api/doctor', '/api/gjf/generate', '/api/log/parse', '/api/postprocess/recipe']) {
      const getRes = await fetch(`${baseUrl}${ep}`);
      assert.equal(getRes.status, 405, `GET ${ep} must return 405`);
      assert.equal(getRes.headers.get('allow'), 'POST');
    }

    // 3. Unauthenticated POST returns 401
    const unauth = await postJson('/api/health', {}, false);
    assert.equal(unauth.status, 401);

    // 4. Authenticated /api/health
    const health = await postJson('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.version, SUITE_VERSION);
    assert.equal(health.data.realExecutionEnabled, false);

    // 5. Real /api/doctor
    const doc = await postJson('/api/doctor');
    assert.equal(doc.status, 200);
    assert.equal(doc.data.ok, true, doc.data.error || 'doctor failed');
    assert.ok(doc.data.report?.executables, 'doctor report must contain executables');
    assert.ok(Array.isArray(doc.data.report?.checks), 'doctor report must contain checks');
    assert.ok(doc.data.report?.companions, 'doctor report must contain companions');

    // 6. Real /api/gjf/generate from XYZ + validation + safe save
    const gjf = await postJson('/api/gjf/generate', {
      jobName: 'h2o_test',
      jobType: 'opt+freq',
      method: 'B3LYP',
      basis: '6-31G(d,p)',
      dispersion: 'gd3bj',
      solventModel: 'smd',
      solventName: 'water',
      xyzText: 'O 0.0 0.0 0.1173\nH 0.0 0.7572 -0.4692\nH 0.0 -0.7572 -0.4692',
    });
    assert.equal(gjf.status, 200);
    assert.equal(gjf.data.ok, true, gjf.data.error || 'gjf generate failed');
    assert.equal(gjf.data.atom_count, 3);
    assert.match(gjf.data.content, /empiricaldispersion=gd3bj/i);
    assert.match(gjf.data.content, /scrf=\(smd,solvent=water\)/i);
    assert.equal(gjf.data.validation?.valid, true);

    // Reject non-.gjf save path; accept valid temp .gjf save
    const badSave = await postJson('/api/gjf/save', { outputPath: 'bad.exe', content: gjf.data.content });
    assert.equal(badSave.data.ok, false);
    const tmpDir = mkdtempSync(join(tmpdir(), 'qc-suite-test-'));
    try {
      const targetGjf = join(tmpDir, 'h2o_test.gjf');
      const goodSave = await postJson('/api/gjf/save', { outputPath: targetGjf, content: gjf.data.content });
      assert.equal(goodSave.data.ok, true);
      assert.equal(existsSync(targetGjf), true);
      assert.equal(readFileSync(targetGjf, 'utf8'), gjf.data.content);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }

    // 7. Real /api/log/parse on Gaussian reference fixtures
    const h2oLog = await postJson('/api/log/parse', {
      filePath: join(FIXTURES_DIR, 'h2o_freq_reference.log'),
    });
    assert.equal(h2oLog.data.ok, true, h2oLog.data.error || 'h2o log parse failed');
    assert.equal(h2oLog.data.parsed.normal_termination, true);
    assert.equal(h2oLog.data.parsed.imaginary_frequencies.length, 0);

    const tsLog = await postJson('/api/log/parse', {
      filePath: join(FIXTURES_DIR, 'ts_imag_reference.log'),
    });
    assert.equal(tsLog.data.ok, true, tsLog.data.error || 'ts log parse failed');
    assert.ok(tsLog.data.parsed.imaginary_frequencies.length >= 1, 'TS fixture must detect imaginary frequency');

    const failLog = await postJson('/api/log/parse', {
      filePath: join(FIXTURES_DIR, 'scf_failed_reference.log'),
    });
    assert.equal(failLog.data.ok, true, failLog.data.error || 'scf failed log parse failed');
    assert.equal(failLog.data.parsed.normal_termination, false);
    assert.ok(failLog.data.diagnoses.length >= 1, 'SCF failure must trigger builtin l502 diagnosis');

    // 8. Real /api/postprocess/recipe + 16M cube grid OOM guard
    const espSafe = await postJson('/api/postprocess/recipe', { kind: 'esp', grid: 'medium', stem: 'opv_donor' });
    assert.equal(espSafe.data.ok, true);
    assert.equal(espSafe.data.grid_guard.within_limit, true);
    assert.match(espSafe.data.vmd_tcl, /color scale method BWR/);

    const espBlocked = await postJson('/api/postprocess/recipe', { kind: 'esp', nx: 300, ny: 300, nz: 300, stem: 'huge' });
    assert.equal(espBlocked.data.ok, true);
    assert.equal(espBlocked.data.grid_guard.within_limit, false);
    assert.equal(espBlocked.data.multiwfn_input, '');
    assert.equal(espBlocked.data.vmd_tcl, '');

    // 9. Keywords, Basis Sets (offline-first), and Audit Ledger
    const kw = await postJson('/api/keywords/search', { query: 'l502' });
    assert.equal(kw.data.ok, true);
    assert.ok(kw.data.count >= 1);

    const bse = await postJson('/api/basis/search', { query: 'def2' });
    assert.equal(bse.data.ok, true);
    assert.ok(bse.data.count >= 1);

    const aud = await postJson('/api/audit/list', { limit: 10 });
    assert.equal(aud.data.ok, true);
    assert.ok(Array.isArray(aud.data.entries));
  } finally {
    await started.app.close();
    started.service.shutdown();
  }
});
