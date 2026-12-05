import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createQuantChemService } from './qc_service.mjs';
import { createSidecarHtml } from './ui.mjs';

function installEpipeGuard(proc = process) {
  const isEpipe = err => err?.code === 'EPIPE';
  for (const stream of [proc.stdout, proc.stderr]) {
    stream?.on?.('error', err => {
      if (!isEpipe(err)) throw err;
    });
  }
}

function startSelfReloadWatcher(directory, onChanged) {
  const pluginDirectory = resolve(directory, '../..');
  const snapshot = () => {
    try {
      const files = readdirSync(directory).filter(n => /\.(mjs|js|py|json)$/.test(n)).sort();
      return JSON.stringify([
        ...files.map(n => join(directory, n)),
        join(pluginDirectory, 'plugin.json'),
        join(pluginDirectory, 'mcp_config.json'),
      ].filter(f => existsSync(f)).map(f => {
        const st = statSync(f);
        return [f, st.mtimeMs, st.size];
      }));
    } catch {
      return null;
    }
  };
  let baseline = snapshot();
  let pendingSig = null;
  let pendingSince = 0;
  const timer = setInterval(() => {
    const current = snapshot();
    if (!current) return;
    if (!baseline) { baseline = current; return; }
    if (current !== baseline) {
      if (current !== pendingSig) {
        pendingSig = current;
        pendingSince = Date.now();
      } else if (Date.now() - pendingSince >= 1500) {
        clearInterval(timer);
        onChanged();
      }
    } else {
      pendingSig = null;
      pendingSince = 0;
    }
  }, 800);
  timer.unref?.();
  return () => clearInterval(timer);
}

export async function startServer({
  loadSdk = () => import('sidecar_sdk'),
  env = process.env,
  service = null,
} = {}) {
  if (!env.ANTIGRAVITY_SIDECAR_UI_TOKEN?.trim()) {
    console.error('[agy-quantchem-suite] sidecar UI disabled: missing ANTIGRAVITY_SIDECAR_UI_TOKEN');
    return null;
  }

  const { SidecarApp, Response } = await loadSdk();
  const app = new SidecarApp();
  const activeService = service || createQuantChemService({ env });

  const registerPostOnly = (path, handler) => {
    app.api(path, () => new Response(JSON.stringify({ ok: false, error: 'method_not_allowed' }), {
      status: 405,
      contentType: 'application/json',
      headers: { Allow: 'POST' },
    }), 'GET');
    app.api(path, async data => {
      try {
        return await handler(data || {});
      } catch (err) {
        return { ok: false, error: err?.message || 'request_failed' };
      }
    }, 'POST');
  };

  app.page('/', () => createSidecarHtml());

  registerPostOnly('/api/health', () => activeService.health());
  registerPostOnly('/api/projects/list', () => activeService.listProjects());
  registerPostOnly('/api/projects/save', data => activeService.saveProject(data));
  registerPostOnly('/api/projects/remove', data => activeService.removeProject(data));
  registerPostOnly('/api/dialog/pick-folder', () => activeService.pickFolder());
  registerPostOnly('/api/dialog/pick-file', () => activeService.pickExecutable());
  registerPostOnly('/api/campaign/scan', data => activeService.scanCampaign(data));
  registerPostOnly('/api/campaign/auto-heal', data => activeService.autoHeal(data));
  registerPostOnly('/api/campaign/export-si', data => activeService.exportSi(data));
  registerPostOnly('/api/doctor', data => activeService.doctor(data));
  registerPostOnly('/api/apps/set-path', data => activeService.setAppPath(data));
  registerPostOnly('/api/postprocess/formchk', data => activeService.runFormchk(data));
  registerPostOnly('/api/postprocess/batch-formchk', data => activeService.batchFormchk(data));
  registerPostOnly('/api/postprocess/run', data => activeService.runPostprocessLive(data));
  registerPostOnly('/api/app/open', data => activeService.openInApp(data));
  registerPostOnly('/api/app/open-url', data => activeService.openUrl(data));
  registerPostOnly('/api/audit/list', data => activeService.listAudit(data));
  registerPostOnly('/api/clipboard/copy', data => activeService.clipboardCopy(data));

  await app.run();
  return { app, service: activeService };
}

const isMain = Boolean(process.argv[1]) && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
  installEpipeGuard();
  const started = await startServer();
  if (started) {
    const { app, service } = started;
    const stopWatching = startSelfReloadWatcher(dirname(fileURLToPath(import.meta.url)), async () => {
      service.shutdown();
      try { await app.close(); } catch {}
      process.exit(0);
    });
    const shutdown = () => {
      stopWatching();
      service.shutdown();
    };
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  }
}
