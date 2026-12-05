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

test('real Sidecar HTTP security + Campaign Scanner + 3D Inspector + live backend round-trip', async () => {
  const token = 'test-quantchem-token-060';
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
    // 1. HTML page serves isolated --qc-* UI with ZERO broken inline onclick copyText
    const pageRes = await fetch(`${baseUrl}/`);
    assert.equal(pageRes.status, 200);
    const html = await pageRes.text();
    assert.match(html, /QuantChem Suite/);
    assert.match(html, /--qc-bg/);
    assert.match(html, /data-copy-id/);
    assert.equal(html.includes('onclick="copyText('), false, 'Must never use broken inline onclick copyText');
    assert.ok(html.includes(`v${SUITE_VERSION}`));

    // 2. GET on POST-only API routes returns 405 Method Not Allowed
    for (const ep of [
      '/api/health', '/api/campaign/scan', '/api/molecule/inspect',
      '/api/doctor', '/api/gjf/generate', '/api/log/parse',
      '/api/postprocess/recipe', '/api/postprocess/run', '/api/image/read',
    ]) {
      const getRes = await fetch(`${baseUrl}${ep}`);
      assert.equal(getRes.status, 405, `GET ${ep} must return 405`);
      assert.equal(getRes.headers.get('allow'), 'POST');
    }

    // 3. Unauthenticated POST returns 401
    const unauth = await postJson('/api/campaign/scan', { folderPath: FIXTURES_DIR }, false);
    assert.equal(unauth.status, 401);

    // 4. Authenticated /api/health
    const health = await postJson('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.version, SUITE_VERSION);
    assert.equal(health.data.realExecutionEnabled, false);

    // 5. Real /api/campaign/scan on tests/fixtures + CSV save guard
    const camp = await postJson('/api/campaign/scan', { folderPath: FIXTURES_DIR, recursive: false });
    assert.equal(camp.status, 200);
    assert.equal(camp.data.ok, true, camp.data.error || 'campaign scan failed');
    assert.ok(camp.data.summary.total >= 3);
    assert.match(camp.data.markdown_table, /h2o_freq_reference/);
    assert.match(camp.data.csv_text, /scf_failed_reference/);

    const badCsv = await postJson('/api/campaign/save-csv', { outputPath: 'bad.ps1', content: camp.data.csv_text });
    assert.equal(badCsv.data.ok, false);

    // 6. Real /api/molecule/inspect on reference log + image read extension guard
    const insp = await postJson('/api/molecule/inspect', {
      filePath: join(FIXTURES_DIR, 'h2o_freq_reference.log'),
    });
    assert.equal(insp.data.ok, true, insp.data.error || 'molecule inspect failed');
    assert.equal(insp.data.detail.parsed.normal_termination, true);
    assert.ok(Array.isArray(insp.data.detail.opt_curve) && insp.data.detail.opt_curve.length >= 1);

    const badImg = await postJson('/api/image/read', { filePath: join(FIXTURES_DIR, 'h2o_freq_reference.log') });
    assert.equal(badImg.data.ok, false, 'image/read must reject non-image extensions');

    // 7. Real /api/doctor
    const doc = await postJson('/api/doctor');
    assert.equal(doc.status, 200);
    assert.equal(doc.data.ok, true, doc.data.error || 'doctor failed');
    assert.ok(doc.data.report?.executables);
    assert.ok(Array.isArray(doc.data.report?.checks));

    // 8. Real /api/gjf/generate + safe save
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
    assert.equal(gjf.data.ok, true);
    assert.equal(gjf.data.atom_count, 3);
    assert.equal(gjf.data.validation?.valid, true);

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

    // 9. Real /api/postprocess/recipe + 16M cube grid OOM guard
    const espSafe = await postJson('/api/postprocess/recipe', { kind: 'esp', grid: 'medium', stem: 'opv_donor' });
    assert.equal(espSafe.data.ok, true);
    assert.equal(espSafe.data.grid_guard.within_limit, true);
    assert.match(espSafe.data.vmd_tcl, /color scale method BWR/);

    const espBlocked = await postJson('/api/postprocess/recipe', { kind: 'esp', nx: 300, ny: 300, nz: 300, stem: 'huge' });
    assert.equal(espBlocked.data.ok, true);
    assert.equal(espBlocked.data.grid_guard.within_limit, false);
    assert.equal(espBlocked.data.multiwfn_input, '');

    // 10. Keywords, Basis Sets, and Audit Ledger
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
