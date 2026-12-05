import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export const SUITE_VERSION = '0.6.0';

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

function runBridgeOnce(pyCand, bridgePath, repoRoot, env, reqObj, timeoutMs = 45000) {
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

    child.stdout.on('data', chunk => {
      stdout += String(chunk);
    });
    child.stderr.on('data', chunk => {
      stderr += String(chunk);
    });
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
        if (code === 0) {
          resolvePromise({ ok: true, method: cmd });
        } else {
          tryIndex(idx + 1);
        }
      });
      try {
        child.stdin.end(str);
      } catch {
        if (!done) {
          done = true;
          tryIndex(idx + 1);
        }
      }
    };
    tryIndex(0);
  });
}

function safeSaveFile(rawPath, content, allowedExts) {
  const str = String(content || '');
  const trimmed = String(rawPath || '').trim();
  if (!str.trim()) {
    return { ok: false, error: 'Cannot save empty content.' };
  }
  if (!trimmed) {
    return { ok: false, error: `Please specify an output path ending in ${allowedExts.join(' or ')}.` };
  }
  const expanded = trimmed.startsWith('~')
    ? resolve(homedir(), trimmed.slice(1).replace(/^[/\\]/, ''))
    : resolve(trimmed);
  const ext = extname(expanded).toLowerCase();
  if (!allowedExts.includes(ext)) {
    return { ok: false, error: `Output path must end with ${allowedExts.join(' or ')}.` };
  }
  mkdirSync(dirname(expanded), { recursive: true });
  writeFileSync(expanded, str, 'utf8');
  return { ok: true, savedPath: expanded, bytes: Buffer.byteLength(str, 'utf8') };
}

export function createQuantChemService({ env = process.env } = {}) {
  const bridgePath = resolve(__dirname, 'qc_bridge.py');
  const repoRoot = detectRepoRoot(env);
  let activePython = null;

  async function invokeBridge(action, payload = {}, timeoutMs = 45000) {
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
        if (err?.code !== 'ENOENT') {
          break;
        }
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

    scanCampaign(data = {}) {
      return invokeBridge('campaign_scan', data, 60000);
    },

    inspectMolecule(data = {}) {
      return invokeBridge('molecule_inspect', data, 45000);
    },

    readImage(data = {}) {
      return invokeBridge('read_image', data, 15000);
    },

    saveCsv(data = {}) {
      return safeSaveFile(data?.outputPath, data?.content, ['.csv', '.md']);
    },

    doctor(data = {}) {
      return invokeBridge('doctor', data, 30000);
    },

    generateGjf(data = {}) {
      return invokeBridge('gjf_generate', data, 30000);
    },

    saveGjf(data = {}) {
      return safeSaveFile(data?.outputPath, data?.content, ['.gjf', '.com']);
    },

    parseLog(data = {}) {
      return invokeBridge('log_parse', data, 25000);
    },

    diagnoseError(data = {}) {
      return invokeBridge('diagnose', data, 15000);
    },

    postprocessRecipe(data = {}) {
      return invokeBridge('postprocess_recipe', data, 20000);
    },

    runFormchk(data = {}) {
      return invokeBridge('run_formchk', data, 95000);
    },

    runPostprocessLive(data = {}) {
      return invokeBridge('postprocess_run', data, 240000);
    },

    searchKeywords(data = {}) {
      return invokeBridge('keywords_search', data, 15000);
    },

    searchBasis(data = {}) {
      return invokeBridge('basis_search', data, 15000);
    },

    listAudit(data = {}) {
      return invokeBridge('audit_list', data, 15000);
    },

    clipboardCopy(data = {}) {
      return copyTextToOsClipboard(data?.text ?? '');
    },

    shutdown() {
      // Stateless bridge spawns short-lived workers; nothing persistent to tear down.
    },
  };
}
