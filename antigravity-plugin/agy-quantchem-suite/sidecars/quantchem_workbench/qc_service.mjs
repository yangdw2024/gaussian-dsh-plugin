import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export const SUITE_VERSION = '0.8.0';

function detectRepoRoot(env = process.env) {
  const candidates = [
    env.QUANTCHEM_REPO_ROOT?.trim(),
    resolve(__dirname, '../../../..'),
    resolve(__dirname, '../..'),
    process.cwd(),
  ].filter(Boolean);
  for (const cand of candidates) {
    if (existsSync(resolve(cand, 'backend', '__init__.py'))) {
      return resolve(cand);
    }
  }
  return resolve(__dirname, '../../../..');
}

function resolvePythonCandidates(env = process.env) {
  const list = [];
  if (env.QUANTCHEM_PYTHON?.trim()) {
    list.push({ cmd: env.QUANTCHEM_PYTHON.trim(), prefixArgs: [] });
  }
  if (process.platform === 'win32') {
    list.push({ cmd: 'python', prefixArgs: [] });
    list.push({ cmd: 'py', prefixArgs: ['-3'] });
    list.push({ cmd: 'python3', prefixArgs: [] });
  } else {
    list.push({ cmd: 'python3', prefixArgs: [] });
    list.push({ cmd: 'python', prefixArgs: [] });
  }
  return list;
}

function readJsonFileBomSafe(filePath) {
  const raw = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

function runBridgeOnce(pyCand, bridgePath, repoRoot, env, reqObj, timeoutMs = 60000) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(pyCand.cmd, [...pyCand.prefixArgs, bridgePath], {
      cwd: repoRoot,
      env: {
        ...env,
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
        QUANTCHEM_REPO_ROOT: repoRoot,
        GAUSSIAN_ALLOW_REAL_EXECUTION: env.GAUSSIAN_ALLOW_REAL_EXECUTION || 'false',
      },
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch {}
      rejectPromise(new Error(`QuantChem Python bridge timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on('data', chunk => { stdout += String(chunk); });
    child.stderr.on('data', chunk => { stderr += String(chunk); });
    child.on('error', err => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rejectPromise(err);
    });
    child.on('close', code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0 && !stdout.trim()) {
        rejectPromise(new Error(`Python exited with code ${code}: ${stderr.trim() || 'no output'}`));
        return;
      }
      try {
        resolvePromise(JSON.parse(stdout.trim()));
      } catch (err) {
        rejectPromise(new Error(`Invalid JSON from qc_bridge.py: ${err.message} (stderr: ${stderr.trim().slice(0, 300)})`));
      }
    });

    child.stdin.end(JSON.stringify(reqObj));
  });
}

function copyTextToOsClipboard(text) {
  return new Promise(resolvePromise => {
    const str = String(text ?? '');
    if (!str) {
      resolvePromise({ ok: false, error: 'empty_text' });
      return;
    }
    const candidates = process.platform === 'win32'
      ? [{ cmd: 'clip', args: [] }]
      : process.platform === 'darwin'
        ? [{ cmd: 'pbcopy', args: [] }]
        : [
            { cmd: 'xclip', args: ['-selection', 'clipboard'] },
            { cmd: 'xsel', args: ['--clipboard', '--input'] },
            { cmd: 'wl-copy', args: [] },
          ];

    const tryIndex = idx => {
      if (idx >= candidates.length) {
        resolvePromise({ ok: false, error: 'clipboard_command_unavailable' });
        return;
      }
      const { cmd, args } = candidates[idx];
      let done = false;
      const child = spawn(cmd, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
      child.on('error', () => {
        if (done) return;
        done = true;
        tryIndex(idx + 1);
      });
      child.on('close', code => {
        if (done) return;
        done = true;
        if (code === 0) resolvePromise({ ok: true, method: cmd });
        else tryIndex(idx + 1);
      });
      try { child.stdin.end(str); } catch {
        if (!done) { done = true; tryIndex(idx + 1); }
      }
    };
    tryIndex(0);
  });
}

function pickFolderNative() {
  return new Promise(resolvePromise => {
    if (process.platform === 'win32') {
      const psScript = [
        'Add-Type -AssemblyName System.Windows.Forms;',
        '$d = New-Object System.Windows.Forms.FolderBrowserDialog;',
        '$d.Description = "Select Gaussian / QuantChem Calculation Folder";',
        '$d.ShowNewFolderButton = $false;',
        'if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }',
      ].join(' ');
      const child = spawn('powershell', ['-NoProfile', '-STA', '-Command', psScript], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let out = '';
      child.stdout.on('data', c => { out += String(c); });
      child.on('error', err => resolvePromise({ ok: false, error: err.message }));
      child.on('close', () => {
        const picked = out.trim();
        if (picked) resolvePromise({ ok: true, folderPath: picked });
        else resolvePromise({ ok: false, cancelled: true, error: 'cancelled' });
      });
      return;
    }
    if (process.platform === 'darwin') {
      const child = spawn('osascript', ['-e', 'POSIX path of (choose folder with prompt "Select QuantChem Folder")']);
      let out = '';
      child.stdout.on('data', c => { out += String(c); });
      child.on('error', err => resolvePromise({ ok: false, error: err.message }));
      child.on('close', code => {
        const picked = out.trim();
        if (code === 0 && picked) resolvePromise({ ok: true, folderPath: picked });
        else resolvePromise({ ok: false, cancelled: true, error: 'cancelled' });
      });
      return;
    }
    const child = spawn('zenity', ['--file-selection', '--directory', '--title=Select QuantChem Folder']);
    let out = '';
    child.stdout.on('data', c => { out += String(c); });
    child.on('error', () => resolvePromise({ ok: false, error: 'native_picker_unavailable' }));
    child.on('close', code => {
      const picked = out.trim();
      if (code === 0 && picked) resolvePromise({ ok: true, folderPath: picked });
      else resolvePromise({ ok: false, cancelled: true, error: 'cancelled' });
    });
  });
}

function pickExecutableNative() {
  return new Promise(resolvePromise => {
    if (process.platform === 'win32') {
      const psScript = [
        'Add-Type -AssemblyName System.Windows.Forms;',
        '$d = New-Object System.Windows.Forms.OpenFileDialog;',
        '$d.Title = "Select Scientific Software Executable";',
        '$d.Filter = "Executables (*.exe;*.bat;*.cmd)|*.exe;*.bat;*.cmd|All files (*.*)|*.*";',
        'if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.FileName }',
      ].join(' ');
      const child = spawn('powershell', ['-NoProfile', '-STA', '-Command', psScript], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let out = '';
      child.stdout.on('data', c => { out += String(c); });
      child.on('error', err => resolvePromise({ ok: false, error: err.message }));
      child.on('close', () => {
        const picked = out.trim();
        if (picked) resolvePromise({ ok: true, filePath: picked });
        else resolvePromise({ ok: false, cancelled: true, error: 'cancelled' });
      });
      return;
    }
    if (process.platform === 'darwin') {
      const child = spawn('osascript', ['-e', 'POSIX path of (choose file with prompt "Select Executable")']);
      let out = '';
      child.stdout.on('data', c => { out += String(c); });
      child.on('error', err => resolvePromise({ ok: false, error: err.message }));
      child.on('close', code => {
        const picked = out.trim();
        if (code === 0 && picked) resolvePromise({ ok: true, filePath: picked });
        else resolvePromise({ ok: false, cancelled: true, error: 'cancelled' });
      });
      return;
    }
    const child = spawn('zenity', ['--file-selection', '--title=Select Executable']);
    let out = '';
    child.stdout.on('data', c => { out += String(c); });
    child.on('error', () => resolvePromise({ ok: false, error: 'native_picker_unavailable' }));
    child.on('close', code => {
      const picked = out.trim();
      if (code === 0 && picked) resolvePromise({ ok: true, filePath: picked });
      else resolvePromise({ ok: false, cancelled: true, error: 'cancelled' });
    });
  });
}

function getProjectsStorePath() {
  return join(homedir(), '.gaussian-dsh', 'quantchem_projects.json');
}

function readProjects(repoRoot) {
  const storePath = getProjectsStorePath();
  let items = [];
  if (existsSync(storePath)) {
    try {
      const parsed = readJsonFileBomSafe(storePath);
      if (Array.isArray(parsed)) items = parsed.filter(x => x && typeof x.path === 'string');
    } catch {}
  }
  const demoDir = join(repoRoot, 'tests', 'fixtures');
  return {
    items,
    demoFolder: existsSync(demoDir) ? demoDir : null,
  };
}

function saveProjectBookmark(folderPath, label = '') {
  const cleaned = resolve(String(folderPath || '').trim());
  if (!cleaned || !existsSync(cleaned) || !statSync(cleaned).isDirectory()) {
    return { ok: false, error: 'Folder does not exist.' };
  }
  const storePath = getProjectsStorePath();
  mkdirSync(dirname(storePath), { recursive: true });
  let items = [];
  if (existsSync(storePath)) {
    try {
      const parsed = readJsonFileBomSafe(storePath);
      if (Array.isArray(parsed)) items = parsed;
    } catch {}
  }
  const name = String(label || '').trim() || basename(cleaned) || cleaned;
  items = [
    { name, path: cleaned, updatedAt: new Date().toISOString() },
    ...items.filter(x => String(x.path || '').toLowerCase() !== cleaned.toLowerCase()),
  ].slice(0, 12);
  writeFileSync(storePath, JSON.stringify(items, null, 2) + '\n', 'utf8');
  return { ok: true, items };
}

function removeProjectBookmark(folderPath) {
  const cleaned = resolve(String(folderPath || '').trim()).toLowerCase();
  const storePath = getProjectsStorePath();
  let items = [];
  if (existsSync(storePath)) {
    try {
      const parsed = readJsonFileBomSafe(storePath);
      if (Array.isArray(parsed)) {
        items = parsed.filter(x => String(x.path || '').toLowerCase() !== cleaned);
      }
    } catch {}
    writeFileSync(storePath, JSON.stringify(items, null, 2) + '\n', 'utf8');
  }
  return { ok: true, items };
}

function launchDetached(cmd, args, cwd) {
  return new Promise(resolvePromise => {
    try {
      const child = spawn(cmd, args, {
        cwd: cwd || undefined,
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.on('error', err => resolvePromise({ ok: false, error: err.message }));
      child.unref();
      resolvePromise({ ok: true, launched: cmd, args });
    } catch (err) {
      resolvePromise({ ok: false, error: err.message });
    }
  });
}

function openExternalUrlSafe(rawUrl) {
  const u = String(rawUrl || '').trim();
  if (!/^https?:\/\/[a-zA-Z0-9.-]+/i.test(u)) {
    return { ok: false, error: 'Only http/https URLs are allowed.' };
  }
  if (process.platform === 'win32') {
    return launchDetached('rundll32.exe', ['url.dll,FileProtocolHandler', u]);
  }
  if (process.platform === 'darwin') {
    return launchDetached('open', [u]);
  }
  return launchDetached('xdg-open', [u]);
}

export function createQuantChemService({ env = process.env } = {}) {
  const bridgePath = resolve(__dirname, 'qc_bridge.py');
  const repoRoot = detectRepoRoot(env);
  let activePython = null;

  async function invokeBridge(action, payload = {}, timeoutMs = 60000) {
    const candidates = activePython
      ? [activePython, ...resolvePythonCandidates(env)]
      : resolvePythonCandidates(env);

    let lastErr = null;
    for (const cand of candidates) {
      try {
        const res = await runBridgeOnce(cand, bridgePath, repoRoot, env, { action, payload }, timeoutMs);
        activePython = cand;
        return res;
      } catch (err) {
        lastErr = err;
        if (err?.code !== 'ENOENT') break;
      }
    }
    return { ok: false, error: lastErr?.message || 'Python runtime not found (set QUANTCHEM_PYTHON)' };
  }

  return {
    async health() {
      return {
        ok: true,
        plugin: 'agy-quantchem-suite',
        version: SUITE_VERSION,
        repoRoot,
        pythonCmd: activePython?.cmd || env.QUANTCHEM_PYTHON || 'auto',
        realExecutionEnabled: String(env.GAUSSIAN_ALLOW_REAL_EXECUTION || 'false').toLowerCase() === 'true',
      };
    },

    listProjects() { return { ok: true, ...readProjects(repoRoot) }; },
    saveProject(data = {}) { return saveProjectBookmark(data?.folderPath, data?.label); },
    removeProject(data = {}) { return removeProjectBookmark(data?.folderPath); },
    pickFolder() { return pickFolderNative(); },
    pickExecutable() { return pickExecutableNative(); },
    scanCampaign(data = {}) { return invokeBridge('campaign_scan', data, 60000); },
    autoHeal(data = {}) { return invokeBridge('auto_heal', data, 45000); },
    exportSi(data = {}) { return invokeBridge('export_si', data, 60000); },
    doctor(data = {}) { return invokeBridge('doctor', data, 30000); },
    setAppPath(data = {}) { return invokeBridge('set_app_path', data, 15000); },
    runFormchk(data = {}) { return invokeBridge('run_formchk', data, 95000); },
    batchFormchk(data = {}) { return invokeBridge('batch_formchk', data, 180000); },
    runPostprocessLive(data = {}) { return invokeBridge('postprocess_run', data, 240000); },
    listAudit(data = {}) { return invokeBridge('audit_list', data, 15000); },
    openUrl(data = {}) { return openExternalUrlSafe(data?.url); },

    async openInApp(data = {}) {
      const app = String(data?.app || 'explorer').trim().toLowerCase();
      const rawTarget = String(data?.targetPath || '').trim();
      const target = rawTarget ? resolve(rawTarget) : '';
      if (target && !existsSync(target)) {
        return { ok: false, error: `Target path does not exist: ${target}` };
      }

      if (app === 'explorer') {
        if (!target) return { ok: false, error: 'Missing targetPath to reveal.' };
        if (process.platform === 'win32') {
          const isDir = statSync(target).isDirectory();
          return launchDetached('explorer.exe', isDir ? [target] : [`/select,${target}`]);
        }
        if (process.platform === 'darwin') return launchDetached('open', ['-R', target]);
        return launchDetached('xdg-open', [statSync(target).isDirectory() ? target : dirname(target)]);
      }

      const resolved = await invokeBridge('resolve_app', { app }, 10000);
      if (!resolved.ok || !resolved.exe) {
        return { ok: false, error: resolved.error || `App '${app}' not found on this machine.` };
      }
      const cwd = target ? (statSync(target).isDirectory() ? target : dirname(target)) : undefined;
      return launchDetached(resolved.exe, target ? [target] : [], cwd);
    },

    clipboardCopy(data = {}) { return copyTextToOsClipboard(data?.text ?? ''); },
    shutdown() {},
  };
}
