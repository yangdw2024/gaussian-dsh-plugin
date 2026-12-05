import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

    page(path, handler) { this.pages.set(path, handler); }
    api(path, handler, method = 'POST') { this.apis.set(`${method.toUpperCase()} ${path}`, handler); }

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
      if (this.server) await new Promise(r => this.server.close(r));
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

test('real Sidecar Mission Control HTTP security + Auditor + Auto-Healer + SI Bundler round-trip', async () => {
  const token = 'test-quantchem-token-070';
  const started = await startServer({
    loadSdk: async () => createHarnessSdk(token),
    env: {
      ...process.env,
      ANTIGRAVITY_SIDECAR_UI_TOKEN: token,
      QUANTCHEM_REPO_ROOT: REPO_ROOT,
      GAUSSIAN_ALLOW_REAL_EXECUTION: 'false',
    },
  });
  assert.ok(started);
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
    // 1. HTML serves clean Mission Control UI with ZERO inline onclick copyText & ZERO toy 3D canvas
    const pageRes = await fetch(`${baseUrl}/`);
    assert.equal(pageRes.status, 200);
    const html = await pageRes.text();
    assert.match(html, /QuantChem Suite/);
    assert.match(html, /--qc-bg/);
    assert.match(html, /data-copy-id/);
    assert.equal(html.includes('onclick="copyText('), false, 'Must never use broken inline onclick copyText');
    assert.equal(html.includes('id="molCanvas"'), false, 'Toy 3D canvas should be removed in favor of native desktop launchers');
    assert.ok(html.includes(`v${SUITE_VERSION}`));

    // 2. GET on POST-only API routes returns 405 Method Not Allowed
    for (const ep of [
      '/api/health', '/api/projects/list', '/api/campaign/scan',
      '/api/campaign/auto-heal', '/api/campaign/export-si',
      '/api/doctor', '/api/postprocess/recipe', '/api/app/open',
    ]) {
      const getRes = await fetch(`${baseUrl}${ep}`);
      assert.equal(getRes.status, 405, `GET ${ep} must return 405`);
      assert.equal(getRes.headers.get('allow'), 'POST');
    }

    // 3. Unauthenticated POST returns 401
    const unauth = await postJson('/api/campaign/scan', { folderPath: FIXTURES_DIR }, false);
    assert.equal(unauth.status, 401);

    // 4. Health & Projects list (includes built-in demo folder)
    const health = await postJson('/api/health');
    assert.equal(health.data.ok, true);
    assert.equal(health.data.version, SUITE_VERSION);
    assert.equal(health.data.realExecutionEnabled, false);

    const projs = await postJson('/api/projects/list');
    assert.equal(projs.data.ok, true);
    assert.ok(projs.data.demoFolder, 'demoFolder should point to tests/fixtures');

    // 5. Real /api/campaign/scan returns molecules + peer-reviewer audit
    const camp = await postJson('/api/campaign/scan', { folderPath: FIXTURES_DIR, recursive: false });
    assert.equal(camp.data.ok, true, camp.data.error || 'campaign scan failed');
    assert.ok(camp.data.summary.total >= 3);
    assert.ok(camp.data.audit && typeof camp.data.audit.score === 'number');
    assert.ok(camp.data.audit.findings.length >= 1);

    // 6. Real /api/campaign/auto-heal on synthetic l301 iodine failure + /api/campaign/export-si
    const tmpDir = mkdtempSync(join(tmpdir(), 'qc-mission-'));
    try {
      const l301Log = join(tmpDir, 'iodo_fail.log');
      writeFileSync(l301Log, [
        ' Entering Gaussian System',
        ' #p b3lyp/6-311g(d,p) opt',
        ' Symbolic Z-matrix:',
        ' Charge =  0 Multiplicity = 1',
        ' C 0.0 0.0 0.0',
        ' I 2.1 0.0 0.0',
        '',
        ' Error termination via Lnk1e in /opt/g16/l301.exe',
      ].join('\n'), 'utf8');

      const healed = await postJson('/api/campaign/auto-heal', { logPath: l301Log, saveToDisk: true });
      assert.equal(healed.data.ok, true, healed.data.error || 'auto-heal failed');
      assert.equal(healed.data.strategyUsed, 'l301');
      assert.equal(healed.data.validation.valid, true);
      assert.ok(healed.data.savedPath && existsSync(healed.data.savedPath));
      assert.match(readFileSync(healed.data.savedPath, 'utf8'), /genecp/i);

      const si = await postJson('/api/campaign/export-si', { folderPath: FIXTURES_DIR, writeToDisk: false });
      assert.equal(si.data.ok, true, si.data.error || 'export-si failed');
      assert.match(si.data.methodsDraft, /Computational Details/);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }

    // 7. Real /api/doctor includes core executables & companion desktop app radar
    const doc = await postJson('/api/doctor');
    assert.equal(doc.data.ok, true);
    assert.ok(doc.data.report?.executables);
    assert.ok(doc.data.report?.companions && 'gaussview' in doc.data.report.companions);

    // 8. 16M cube grid guard
    const blocked = await postJson('/api/postprocess/recipe', { kind: 'orbitals', nx: 300, ny: 300, nz: 300 });
    assert.equal(blocked.data.ok, true);
    assert.equal(blocked.data.grid_guard.within_limit, false);
    assert.equal(blocked.data.multiwfn_input, '');

    // 9. Audit log endpoint
    const aud = await postJson('/api/audit/list', { limit: 10 });
    assert.equal(aud.data.ok, true);
    assert.ok(Array.isArray(aud.data.entries));
  } finally {
    await started.app.close();
    started.service.shutdown();
  }
});
