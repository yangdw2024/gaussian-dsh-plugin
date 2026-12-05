import { SUITE_VERSION } from './qc_service.mjs';

export function createSidecarHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>QuantChem Suite</title>
<style>
  :root {
    --qc-bg: #0f172a;
    --qc-surface: #1e293b;
    --qc-surface-2: #162033;
    --qc-border: #334155;
    --qc-text: #f1f5f9;
    --qc-subtext: #94a3b8;
    --qc-accent: #38bdf8;
    --qc-accent-2: #818cf8;
    --qc-ok: #34d399;
    --qc-warn: #fbbf24;
    --qc-err: #f87171;
    --qc-code-bg: #0b1220;
  }
  @media (prefers-color-scheme: light) {
    :root {
      --qc-bg: #f8fafc;
      --qc-surface: #ffffff;
      --qc-surface-2: #f1f5f9;
      --qc-border: #cbd5e1;
      --qc-text: #0f172a;
      --qc-subtext: #475569;
      --qc-accent: #0284c7;
      --qc-accent-2: #4f46e5;
      --qc-ok: #059669;
      --qc-warn: #d97706;
      --qc-err: #dc2626;
      --qc-code-bg: #0f172a;
    }
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0;
    background: var(--qc-bg);
    color: var(--qc-text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
    font-size: 13px;
    line-height: 1.5;
  }
  .app { padding: 14px 16px 28px; max-width: 980px; margin: 0 auto; }
  .header {
    display: flex; align-items: center; justify-content: space-between;
    gap: 10px; margin-bottom: 12px; flex-wrap: wrap;
  }
  .brand { display: flex; align-items: center; gap: 8px; }
  .brand h1 { margin: 0; font-size: 16px; font-weight: 700; letter-spacing: 0.2px; }
  .pill {
    display: inline-flex; align-items: center; padding: 2px 8px;
    border-radius: 999px; font-size: 11px; font-weight: 600;
    border: 1px solid var(--qc-border); background: var(--qc-surface); color: var(--qc-accent);
  }
  .pill.ok { color: var(--qc-ok); border-color: rgba(52,211,153,0.45); background: rgba(16,185,129,0.12); }
  .pill.warn { color: var(--qc-warn); border-color: rgba(251,191,36,0.45); background: rgba(245,158,11,0.12); }
  .pill.err { color: var(--qc-err); border-color: rgba(248,113,113,0.45); background: rgba(239,68,68,0.12); }
  .header-actions { display: flex; gap: 6px; }
  .tabs {
    display: flex; gap: 4px; border-bottom: 1px solid var(--qc-border);
    margin-bottom: 14px; overflow-x: auto; padding-bottom: 2px;
  }
  .tab {
    background: transparent; color: var(--qc-subtext); border: none;
    padding: 8px 12px; cursor: pointer; font-size: 12.5px; font-weight: 600;
    border-bottom: 2px solid transparent; white-space: nowrap;
  }
  .tab:hover { color: var(--qc-text); }
  .tab.active { color: var(--qc-accent); border-bottom-color: var(--qc-accent); }
  .panel { display: none; }
  .panel.active { display: block; }
  .card {
    background: var(--qc-surface); border: 1px solid var(--qc-border);
    border-radius: 10px; padding: 12px 14px; margin-bottom: 12px;
  }
  .card h2 { margin: 0 0 8px; font-size: 13.5px; font-weight: 700; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .muted { color: var(--qc-subtext); font-size: 12px; }
  .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 10px; }
  .grid-3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
  .kpi {
    background: var(--qc-surface-2); border: 1px solid var(--qc-border);
    border-radius: 8px; padding: 9px 10px;
  }
  .kpi-label { font-size: 11px; color: var(--qc-subtext); margin-bottom: 3px; }
  .kpi-val { font-size: 14px; font-weight: 700; word-break: break-word; }
  label { display: block; font-size: 11.5px; color: var(--qc-subtext); margin-bottom: 4px; font-weight: 600; }
  input[type="text"], input[type="number"], select, textarea {
    width: 100%; background: var(--qc-surface-2); color: var(--qc-text);
    border: 1px solid var(--qc-border); border-radius: 7px; padding: 7px 9px;
    font-size: 12.5px; font-family: inherit;
  }
  textarea { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; min-height: 84px; resize: vertical; }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    background: var(--qc-surface-2); color: var(--qc-text);
    border: 1px solid var(--qc-border); border-radius: 7px; padding: 6px 11px;
    font-size: 12px; font-weight: 600; cursor: pointer;
  }
  .btn:hover { border-color: var(--qc-accent); color: var(--qc-accent); }
  .btn.primary {
    background: linear-gradient(135deg, #0284c7, #4f46e5);
    color: #ffffff; border-color: transparent;
  }
  .btn.primary:hover { filter: brightness(1.08); color: #ffffff; }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .row-between { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
  pre {
    background: var(--qc-code-bg); color: #e2e8f0; border: 1px solid var(--qc-border);
    border-radius: 8px; padding: 10px 12px; overflow-x: auto; margin: 8px 0 0;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11.5px; line-height: 1.45; max-height: 300px;
  }
  .tool-row {
    display: flex; justify-content: space-between; align-items: center;
    padding: 7px 10px; border-radius: 7px; background: var(--qc-surface-2);
    border: 1px solid var(--qc-border); margin-bottom: 6px; gap: 8px;
  }
  .toast {
    position: fixed; bottom: 14px; right: 14px; z-index: 99;
    background: #0f172a; color: #f8fafc; border: 1px solid var(--qc-accent);
    border-radius: 8px; padding: 8px 12px; font-size: 12px; display: none;
    box-shadow: 0 8px 24px rgba(0,0,0,0.35);
  }
  .diag-box {
    border-left: 3px solid var(--qc-warn); background: rgba(245,158,11,0.08);
    padding: 8px 10px; border-radius: 6px; margin-top: 8px;
  }
  .diag-box.err { border-left-color: var(--qc-err); background: rgba(239,68,68,0.08); }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
  th, td { border-bottom: 1px solid var(--qc-border); padding: 6px 8px; text-align: left; }
  th { color: var(--qc-subtext); font-weight: 600; }
</style>
</head>
<body>
<div class="app">
  <div class="header">
    <div class="brand">
      <h1>QuantChem Suite</h1>
      <span class="pill">v${SUITE_VERSION}</span>
      <span id="execGatePill" class="pill ok">SAFE READ-ONLY</span>
    </div>
    <div class="header-actions">
      <button class="btn" id="btnLang">EN / 中文</button>
      <button class="btn" id="btnRefresh" data-i18n="refresh">刷新体检</button>
    </div>
  </div>

  <div class="tabs">
    <button class="tab active" data-tab="doctor" data-i18n="tabDoctor">环境体检</button>
    <button class="tab" data-tab="gjf" data-i18n="tabGjf">输入构建 (GJF)</button>
    <button class="tab" data-tab="log" data-i18n="tabLog">日志解析与诊断</button>
    <button class="tab" data-tab="pp" data-i18n="tabPp">Multiwfn / VMD 工坊</button>
    <button class="tab" data-tab="ref" data-i18n="tabRef">关键词 / 基组 / 审计</button>
  </div>

  <!-- TAB 1: DOCTOR -->
  <div class="panel active" id="panel-doctor">
    <div class="card">
      <h2>
        <span data-i18n="docTitle">计算化学工具链与安全闸门雷达</span>
        <button class="btn primary" id="btnRunDoctor" data-i18n="runDoctor">重新体检</button>
      </h2>
      <p class="muted" id="doctorSummary">正在探测 Gaussian 16、Multiwfn、VMD、RDKit、Open Babel 及伴生引擎...</p>
      <div id="doctorTools"></div>
      <div id="doctorCompanions" style="margin-top:10px;"></div>
      <div id="doctorFixes" style="margin-top:10px;"></div>
    </div>
  </div>

  <!-- TAB 2: GJF BUILDER -->
  <div class="panel" id="panel-gjf">
    <div class="card">
      <h2>
        <span data-i18n="gjfTitle">SMILES / XYZ → Gaussian 16 输入构建与校验</span>
        <div class="row">
          <button class="btn" id="btnSampleH2O">示例: H2O (XYZ)</button>
          <button class="btn" id="btnSampleAnth">示例: 蒽 (SMILES)</button>
        </div>
      </h2>
      <div class="grid-3">
        <div>
          <label data-i18n="jobName">任务名</label>
          <input type="text" id="gjfJobName" value="molecule_opt" />
        </div>
        <div>
          <label data-i18n="jobType">任务类型</label>
          <select id="gjfJobType">
            <option value="opt+freq">Opt + Freq (几何优化+频率)</option>
            <option value="sp">SP (单点能)</option>
            <option value="td">TD-DFT (激发态 + IOp 9/40=4)</option>
            <option value="ts">TS (过渡态 Berny + Freq)</option>
            <option value="s1_opt">S1 Opt (激发态优化)</option>
            <option value="irc">IRC (反应坐标)</option>
            <option value="nmr">NMR (GIAO 核磁)</option>
          </select>
        </div>
        <div>
          <label data-i18n="method">泛函 / 方法</label>
          <select id="gjfMethod">
            <option value="B3LYP">B3LYP</option>
            <option value="wB97XD">wB97XD (OPV/CT推荐)</option>
            <option value="CAM-B3LYP">CAM-B3LYP</option>
            <option value="M062X">M062X</option>
            <option value="PBE0">PBE0</option>
            <option value="MP2">MP2</option>
          </select>
        </div>
        <div>
          <label data-i18n="basis">基组</label>
          <select id="gjfBasis">
            <option value="6-31G(d,p)">6-31G(d,p)</option>
            <option value="def2-SVP">def2-SVP</option>
            <option value="def2-TZVP">def2-TZVP</option>
            <option value="6-311+G(d,p)">6-311+G(d,p)</option>
            <option value="cc-pVTZ">cc-pVTZ</option>
            <option value="lanl2dz">LANL2DZ</option>
          </select>
        </div>
        <div>
          <label data-i18n="dispersion">色散校正</label>
          <select id="gjfDisp">
            <option value="gd3bj">GD3BJ (推荐)</option>
            <option value="gd3">GD3</option>
            <option value="none">None</option>
          </select>
        </div>
        <div>
          <label data-i18n="solvent">隐式溶剂</label>
          <select id="gjfSolvent">
            <option value="none:">Gas (气相)</option>
            <option value="smd:chloroform">SMD Chloroform (氯仿)</option>
            <option value="smd:chlorobenzene">SMD Chlorobenzene (氯苯)</option>
            <option value="smd:dichloromethane">SMD DCM (二氯甲烷)</option>
            <option value="pcm:water">PCM Water (水)</option>
            <option value="smd:acetonitrile">SMD Acetonitrile (乙腈)</option>
          </select>
        </div>
        <div>
          <label>Charge / Mult</label>
          <div class="row" style="flex-wrap:nowrap;">
            <input type="number" id="gjfCharge" value="0" style="width:50%" />
            <input type="number" id="gjfMult" value="1" min="1" style="width:50%" />
          </div>
        </div>
        <div>
          <label>%nproc / %mem</label>
          <div class="row" style="flex-wrap:nowrap;">
            <input type="number" id="gjfNproc" value="8" min="1" style="width:45%" />
            <input type="text" id="gjfMem" value="8GB" style="width:55%" />
          </div>
        </div>
        <div>
          <label>额外关键词</label>
          <input type="text" id="gjfExtra" placeholder="如 scf=xqc int=ultrafine" />
        </div>
      </div>

      <div style="margin-top:10px;">
        <label>SMILES（填写则走 RDKit ETKDGv3 + MMFF94s 构象寻优，留空则使用下方 XYZ）</label>
        <input type="text" id="gjfSmiles" placeholder="例如: c1ccccc1 或 c1ccc2cc3ccccc3cc2c1" />
      </div>
      <div style="margin-top:8px;">
        <label>XYZ 坐标（支持标准 XYZ 或纯 Element X Y Z 行）</label>
        <textarea id="gjfXyz" placeholder="O  0.0000  0.0000  0.1173&#10;H  0.0000  0.7572 -0.4692&#10;H  0.0000 -0.7572 -0.4692"></textarea>
      </div>
      <div class="row" style="margin-top:10px;">
        <button class="btn primary" id="btnGenGjf" data-i18n="genGjf">生成并校验 .gjf</button>
        <button class="btn" id="btnCopyGjf" data-i18n="copy">复制 .gjf</button>
      </div>
      <div id="gjfStatus" style="margin-top:8px;"></div>
      <pre id="gjfPreview" style="display:none;"></pre>
      <div class="row" id="gjfSaveRow" style="margin-top:8px; display:none;">
        <input type="text" id="gjfSavePath" placeholder="保存路径（如 ./molecule_opt.gjf）" style="flex:1; min-width:220px;" />
        <button class="btn" id="btnSaveGjf">写入文件</button>
      </div>
    </div>
  </div>

  <!-- TAB 3: LOG PARSER & ERROR DOCTOR -->
  <div class="panel" id="panel-log">
    <div class="card">
      <h2><span data-i18n="logTitle">Gaussian .log / .out 智能解析与报错诊断</span></h2>
      <div class="row">
        <input type="text" id="logPath" placeholder="本地 .log / .out 文件路径（支持中英文路径）" style="flex:1; min-width:220px;" />
        <button class="btn primary" id="btnParseLog">解析日志</button>
      </div>
      <div style="margin-top:8px;">
        <label>或直接粘贴日志 / 报错片段（如 l502 / l9999 / FormBX / 虚频）</label>
        <textarea id="logSnippet" placeholder="粘贴 Gaussian 输出片段，或输入报错关键词如 Error termination in l502.exe"></textarea>
      </div>
      <div class="row" style="margin-top:8px;">
        <button class="btn" id="btnDiagnoseOnly">仅诊断报错文本</button>
      </div>
      <div id="logResult" style="margin-top:10px;"></div>
    </div>
  </div>

  <!-- TAB 4: MULTIWFN / VMD POSTPROCESS STUDIO -->
  <div class="panel" id="panel-pp">
    <div class="card">
      <h2>
        <span data-i18n="ppTitle">Multiwfn 3.8 + VMD 后处理配方工坊（16M 格点护栏）</span>
        <span id="ppGuardBadge" class="pill ok">16M GUARD ACTIVE</span>
      </h2>
      <div class="grid-3">
        <div>
          <label>分析类型</label>
          <select id="ppKind">
            <option value="esp">ESP 分子表面静电势 (BWR + 极值)</option>
            <option value="orbitals">HOMO / LUMO 前线轨道</option>
            <option value="rdg">RDG / NCI 弱相互作用</option>
            <option value="mpp">MPP / SDP 分子平面性</option>
            <option value="mo_levels">MO 轨道能级总览</option>
          </select>
        </div>
        <div>
          <label>网格质量预设</label>
          <select id="ppGrid">
            <option value="coarse">Coarse (~0.5M pts, 快速预览)</option>
            <option value="medium" selected>Medium (~3.4M pts, 推荐)</option>
            <option value="fine">Fine (~13.8M pts, 论文级 &lt;16M)</option>
          </select>
        </div>
        <div>
          <label>分子文件前缀 (stem)</label>
          <input type="text" id="ppStem" value="molecule" />
        </div>
        <div>
          <label>轨道序号 (orbitals)</label>
          <input type="text" id="ppMo" value="h" placeholder="h / l / h-1 / 42" />
        </div>
        <div>
          <label>ESP 色标范围 (a.u.)</label>
          <div class="row" style="flex-wrap:nowrap;">
            <input type="number" step="0.005" id="ppEspMin" value="-0.045" style="width:50%" />
            <input type="number" step="0.005" id="ppEspMax" value="0.045" style="width:50%" />
          </div>
        </div>
        <div>
          <label>自定义格点检测 (可选 nx,ny,nz)</label>
          <input type="text" id="ppCustomGrid" placeholder="留空用预设，如 300,300,300 测拦截" />
        </div>
      </div>
      <div class="row" style="margin-top:10px;">
        <button class="btn primary" id="btnGenPp">生成安全配方 &amp; VMD 脚本</button>
      </div>
      <div id="ppOutput" style="margin-top:10px;"></div>
    </div>
  </div>

  <!-- TAB 5: KEYWORDS, BASIS SETS & AUDIT -->
  <div class="panel" id="panel-ref">
    <div class="card">
      <h2><span>Gaussian 关键词与报错速查</span></h2>
      <div class="row">
        <input type="text" id="kwQuery" placeholder="搜索如 l502 / scf / gd3bj / td / smd / 虚频" style="flex:1;" />
        <button class="btn primary" id="btnKwSearch">查询关键词</button>
      </div>
      <div id="kwList" style="margin-top:8px;"></div>
    </div>

    <div class="card">
      <h2><span>Basis Set Exchange (BSE) 基组库</span></h2>
      <div class="row">
        <input type="text" id="bseQuery" placeholder="搜索如 def2 / 6-311 / lanl2dz / sdd" style="flex:1;" />
        <button class="btn primary" id="btnBseSearch">检索基组</button>
      </div>
      <div id="bseList" style="margin-top:8px;"></div>
    </div>

    <div class="card">
      <h2>
        <span>安全审计账本 (Audit Ledger)</span>
        <button class="btn" id="btnLoadAudit">刷新审计</button>
      </h2>
      <div id="auditList" class="muted">点击“刷新审计”查看近期计算操作与审批记录。</div>
    </div>
  </div>
</div>

<div class="toast" id="toast"></div>

<script>
const I18N = {
  zh: {
    refresh: '刷新体检', tabDoctor: '环境体检', tabGjf: '输入构建 (GJF)',
    tabLog: '日志解析与诊断', tabPp: 'Multiwfn / VMD 工坊', tabRef: '关键词 / 基组 / 审计',
    docTitle: '计算化学工具链与安全闸门雷达', runDoctor: '重新体检',
    gjfTitle: 'SMILES / XYZ → Gaussian 16 输入构建与校验', genGjf: '生成并校验 .gjf',
    logTitle: 'Gaussian .log / .out 智能解析与报错诊断',
    ppTitle: 'Multiwfn 3.8 + VMD 后处理配方工坊（16M 格点护栏）', copy: '复制 .gjf'
  },
  en: {
    refresh: 'Refresh', tabDoctor: 'Env Doctor', tabGjf: 'GJF Builder',
    tabLog: 'Log & Error', tabPp: 'Multiwfn / VMD', tabRef: 'Ref & Audit',
    docTitle: 'QuantChem Toolchain & Safety Gate Radar', runDoctor: 'Run Doctor',
    gjfTitle: 'SMILES / XYZ -> Gaussian 16 Input Builder & Validator', genGjf: 'Generate & Validate .gjf',
    logTitle: 'Gaussian .log / .out Parser & Link-Error Doctor',
    ppTitle: 'Multiwfn 3.8 + VMD Recipe Studio (16M Grid Guard)', copy: 'Copy .gjf'
  }
};
let lang = 'zh';
let lastGjfText = '';

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => { t.style.display = 'none'; }, 2400);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function apiPost(path, payload = {}) {
  const token = window.__ANTIGRAVITY_SIDECAR_UI_TOKEN__ || '';
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['X-Antigravity-Sidecar-Token'] = token;
  const res = await fetch(path, { method: 'POST', headers, body: JSON.stringify(payload) });
  return res.json();
}

async function copyText(text) {
  const str = String(text ?? '');
  if (!str) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(str);
      showToast(lang === 'zh' ? '已复制到剪贴板' : 'Copied to clipboard');
      return;
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus(); ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (ok) {
      showToast(lang === 'zh' ? '已复制到剪贴板' : 'Copied to clipboard');
      return;
    }
  } catch {}
  const res = await apiPost('/api/clipboard/copy', { text: str });
  if (res.ok) {
    showToast(lang === 'zh' ? '已通过系统剪贴板复制' : 'Copied via OS clipboard');
  } else {
    showToast(lang === 'zh' ? '复制失败，请手动选中' : 'Copy failed — please select manually');
  }
}

function applyLang() {
  const dict = I18N[lang];
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const k = el.getAttribute('data-i18n');
    if (dict[k]) el.textContent = dict[k];
  });
}

document.getElementById('btnLang').addEventListener('click', () => {
  lang = lang === 'zh' ? 'en' : 'zh';
  applyLang();
});

document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('panel-' + btn.dataset.tab).classList.add('active');
  });
});

async function loadDoctor() {
  const sumEl = document.getElementById('doctorSummary');
  const toolsEl = document.getElementById('doctorTools');
  const compEl = document.getElementById('doctorCompanions');
  const fixEl = document.getElementById('doctorFixes');
  sumEl.textContent = lang === 'zh' ? '正在执行跨平台工具链体检...' : 'Running cross-platform toolchain doctor...';

  const res = await apiPost('/api/doctor', {});
  if (!res.ok) {
    sumEl.textContent = 'Doctor Error: ' + (res.error || 'unknown');
    return;
  }
  const rep = res.report || {};
  const gate2 = rep.security_gates?.layer_2_host_execution_gate || {};
  const gatePill = document.getElementById('execGatePill');
  if (gate2.GAUSSIAN_ALLOW_REAL_EXECUTION) {
    gatePill.textContent = 'REAL EXEC ARMED';
    gatePill.className = 'pill warn';
  } else {
    gatePill.textContent = 'SAFE READ-ONLY';
    gatePill.className = 'pill ok';
  }

  const plat = rep.platform || {};
  const sum = rep.summary || {};
  sumEl.textContent = (plat.system || '') + ' ' + (plat.machine || '') + ' · Python ' + (plat.python_version || '') +
    ' · Service v' + (rep.server_version || '${SUITE_VERSION}') +
    ' · Checks: ' + (sum.pass ?? 0) + ' pass / ' + (sum.warn ?? 0) + ' warn / ' + (sum.fail ?? 0) + ' fail';

  const execs = rep.executables || {};
  const pkgs = rep.python_packages || {};
  const execRows = Object.entries(execs).map(([k, v]) => {
    const ok = Boolean(v?.found && v?.executable !== false);
    const detail = [v?.version || v?.version_hint || v?.hint || '', v?.path || ''].filter(Boolean).join(' · ') || (ok ? 'ready' : 'not detected');
    return '<div class="tool-row"><div><strong>' + esc(k) + '</strong><div class="muted">' + esc(detail) + '</div></div><span class="pill ' + (ok ? 'ok' : 'warn') + '">' + (ok ? 'READY' : 'MISSING') + '</span></div>';
  }).join('');
  const pkgPills = '<div class="muted" style="margin:8px 0 4px;">Python 科研依赖:</div><div class="row">' +
    Object.entries(pkgs).map(([k, v]) => '<span class="pill ' + (v?.installed ? 'ok' : 'warn') + '">' + esc(k) + (v?.version && v.version !== 'installed' ? ' ' + esc(v.version) : '') + '</span>').join('') + '</div>';
  toolsEl.innerHTML = execRows + pkgPills;

  const comps = rep.companions || {};
  compEl.innerHTML = '<div class="muted" style="margin-bottom:6px;">伴生计算引擎探测 (PATH 自动发现):</div><div class="row">' +
    Object.entries(comps).map(([k, v]) => '<span class="pill ' + (v.found ? 'ok' : '') + '">' + esc(k.toUpperCase()) + ': ' + (v.found ? 'FOUND' : 'N/A') + '</span>').join('') + '</div>';

  const checks = (rep.checks || []).filter(c => c.status !== 'pass' || c.remediation_cmd);
  if (checks.length) {
    fixEl.innerHTML = '<div class="diag-box"><strong>检查提示与修复命令:</strong>' + checks.map(c => {
      const cmd = c.remediation_cmd || '';
      return '<div style="margin-top:6px;"><div><span class="pill ' + (c.status === 'fail' ? 'err' : 'warn') + '">' + esc(String(c.status || '').toUpperCase()) + '</span> ' + esc(c.summary || '') + '</div>' +
        (cmd ? '<div class="row-between" style="margin-top:4px;"><code style="font-size:11.5px;word-break:break-all;">' + esc(cmd) + '</code><button class="btn" onclick="copyText(' + JSON.stringify(cmd) + ')">复制</button></div>' : '') + '</div>';
    }).join('') + '</div>';
  } else {
    fixEl.innerHTML = '';
  }
}

document.getElementById('btnRunDoctor').addEventListener('click', loadDoctor);
document.getElementById('btnRefresh').addEventListener('click', loadDoctor);

document.getElementById('btnSampleH2O').addEventListener('click', () => {
  document.getElementById('gjfJobName').value = 'h2o_opt_freq';
  document.getElementById('gjfSmiles').value = '';
  document.getElementById('gjfXyz').value = 'O  0.000000  0.000000  0.117300\\nH  0.000000  0.757200 -0.469200\\nH  0.000000 -0.757200 -0.469200';
});
document.getElementById('btnSampleAnth').addEventListener('click', () => {
  document.getElementById('gjfJobName').value = 'anthracene_tddft';
  document.getElementById('gjfJobType').value = 'td';
  document.getElementById('gjfMethod').value = 'wB97XD';
  document.getElementById('gjfBasis').value = 'def2-SVP';
  document.getElementById('gjfSmiles').value = 'c1ccc2cc3ccccc3cc2c1';
  document.getElementById('gjfXyz').value = '';
});

document.getElementById('btnGenGjf').addEventListener('click', async () => {
  const [solventModel, solventName] = document.getElementById('gjfSolvent').value.split(':');
  const statusEl = document.getElementById('gjfStatus');
  const preEl = document.getElementById('gjfPreview');
  const saveRow = document.getElementById('gjfSaveRow');
  statusEl.innerHTML = '<span class="muted">正在生成并校验 .gjf...</span>';

  const res = await apiPost('/api/gjf/generate', {
    jobName: document.getElementById('gjfJobName').value,
    jobType: document.getElementById('gjfJobType').value,
    method: document.getElementById('gjfMethod').value,
    basis: document.getElementById('gjfBasis').value,
    dispersion: document.getElementById('gjfDisp').value,
    solventModel, solventName,
    charge: Number(document.getElementById('gjfCharge').value || 0),
    multiplicity: Number(document.getElementById('gjfMult').value || 1),
    nproc: Number(document.getElementById('gjfNproc').value || 8),
    mem: document.getElementById('gjfMem').value || '8GB',
    extraKeywords: document.getElementById('gjfExtra').value,
    smiles: document.getElementById('gjfSmiles').value,
    xyzText: document.getElementById('gjfXyz').value,
  });

  if (!res.ok) {
    statusEl.innerHTML = '<div class="diag-box err">' + esc(res.error) + '</div>';
    preEl.style.display = 'none';
    saveRow.style.display = 'none';
    return;
  }

  lastGjfText = res.content || '';
  const valid = res.validation?.valid !== false;
  const sm = res.smiles_meta ? ' · MMFF94s=' + res.smiles_meta.mmff_energy + ' (' + res.smiles_meta.converged_conformers + '/' + res.smiles_meta.generated_conformers + ' confs)' : '';
  statusEl.innerHTML = '<div class="row"><span class="pill ' + (valid ? 'ok' : 'warn') + '">' + (valid ? 'VALID GJF' : 'CHECK WARNINGS') + '</span><span class="muted">' + esc(res.filename) + ' · ' + res.atom_count + ' atoms · Charge=' + res.charge + ' Mult=' + res.multiplicity + esc(sm) + '</span></div>' +
    ((res.warnings?.length || res.validation?.warnings?.length) ? '<div class="diag-box">' + esc([...(res.warnings || []), ...(res.validation?.warnings || [])].join(' | ')) + '</div>' : '');
  preEl.textContent = lastGjfText;
  preEl.style.display = 'block';
  saveRow.style.display = 'flex';
  if (!document.getElementById('gjfSavePath').value.trim()) {
    document.getElementById('gjfSavePath').value = res.filename || 'molecule.gjf';
  }
});

document.getElementById('btnCopyGjf').addEventListener('click', () => copyText(lastGjfText));
document.getElementById('btnSaveGjf').addEventListener('click', async () => {
  const res = await apiPost('/api/gjf/save', {
    outputPath: document.getElementById('gjfSavePath').value,
    content: lastGjfText,
  });
  showToast(res.ok ? ('已写入: ' + res.savedPath) : ('保存失败: ' + res.error));
});

function renderDiagnoses(diags) {
  if (!diags || !diags.length) return '';
  return diags.map(d => '<div class="diag-box err"><div class="row-between"><strong>' + esc(d.error) + ' — ' + esc(d.description) + '</strong>' +
    (d.solution ? '<button class="btn" onclick="copyText(' + JSON.stringify(d.solution) + ')">复制修复路线</button>' : '') +
    '</div><div style="margin-top:4px;"><code>' + esc(d.solution || '') + '</code></div><div class="muted" style="margin-top:4px;">' + esc(d.notes || '') + '</div></div>').join('');
}

document.getElementById('btnParseLog').addEventListener('click', async () => {
  const box = document.getElementById('logResult');
  box.innerHTML = '<span class="muted">正在解析日志...</span>';
  const res = await apiPost('/api/log/parse', {
    filePath: document.getElementById('logPath').value,
    content: document.getElementById('logSnippet').value,
  });
  if (!res.ok) {
    box.innerHTML = '<div class="diag-box err">' + esc(res.error) + '</div>';
    return;
  }
  const p = res.parsed || {};
  const imagCount = (p.imaginary_frequencies || []).length;
  const statusPill = p.normal_termination
    ? '<span class="pill ok">Normal Termination</span>'
    : '<span class="pill err">Abnormal / Error</span>';
  const simBanner = p.is_simulated ? '<div class="diag-box err">WARNING: 检测到模拟输出标记 (is_simulated=true)，不可作为真实 DFT 数据使用！</div>' : '';
  const kpis = [
    ['方法 / 基组', (p.method || '-') + ' / ' + (p.basis || '-')],
    ['最终能量 (a.u.)', p.final_energy != null ? Number(p.final_energy).toFixed(6) : '-'],
    ['HOMO / LUMO (eV)', (p.homo_energy_ev != null ? p.homo_energy_ev.toFixed(3) : '-') + ' / ' + (p.lumo_energy_ev != null ? p.lumo_energy_ev.toFixed(3) : '-')],
    ['能隙 Gap (eV)', p.homo_lumo_gap_ev != null ? p.homo_lumo_gap_ev.toFixed(3) + ' eV' : '-'],
    ['虚频 / 驻点', imagCount + ' 个' + (p.stationary_point_character ? ' (' + p.stationary_point_character + ')' : '')],
    ['偶极矩 (Debye)', p.dipole_moment != null ? Number(p.dipole_moment).toFixed(3) + ' D' : '-'],
    ['ZPE / Gibbs (a.u.)', (p.total_zpe_energy != null ? p.total_zpe_energy.toFixed(5) : '-') + ' / ' + (p.total_free_energy != null ? p.total_free_energy.toFixed(5) : '-')],
    ['优化步数 / 原子数', (p.opt_steps ?? '-') + ' 步 · ' + (p.atom_count ?? '-') + ' atoms'],
  ];
  let tdHtml = '';
  if (Array.isArray(p.excited_states) && p.excited_states.length) {
    tdHtml = '<table><thead><tr><th>State</th><th>Energy (eV)</th><th>Wavelength (nm)</th><th>f</th></tr></thead><tbody>' +
      p.excited_states.slice(0, 8).map(s => '<tr><td>S' + esc(s.state ?? '') + '</td><td>' + esc(s.energy_ev ?? '') + '</td><td>' + esc(s.wavelength_nm ?? '') + '</td><td>' + esc(s.oscillator_strength ?? '') + '</td></tr>').join('') +
      '</tbody></table>';
  }
  box.innerHTML = '<div class="row" style="margin-bottom:8px;">' + statusPill + '<span class="muted">' + esc(p.filename || '') + (p.error_message ? ' · ' + esc(p.error_message) : '') + '</span></div>' +
    simBanner +
    '<div class="grid-3">' + kpis.map(([k, v]) => '<div class="kpi"><div class="kpi-label">' + esc(k) + '</div><div class="kpi-val">' + esc(v) + '</div></div>').join('') + '</div>' +
    tdHtml + renderDiagnoses(res.diagnoses);
});

document.getElementById('btnDiagnoseOnly').addEventListener('click', async () => {
  const box = document.getElementById('logResult');
  const txt = document.getElementById('logSnippet').value;
  const res = await apiPost('/api/diagnose', { errorText: txt, logTail: txt });
  if (!res.ok) {
    box.innerHTML = '<div class="diag-box err">' + esc(res.error) + '</div>';
    return;
  }
  box.innerHTML = res.count ? renderDiagnoses(res.diagnoses) : '<div class="muted">未匹配到内置 Link 报错条目，可尝试输入 l502 / l9999 / l301 / FormBX / 虚频。</div>';
});

document.getElementById('btnGenPp').addEventListener('click', async () => {
  const outEl = document.getElementById('ppOutput');
  const payload = {
    kind: document.getElementById('ppKind').value,
    grid: document.getElementById('ppGrid').value,
    stem: document.getElementById('ppStem').value,
    moIndex: document.getElementById('ppMo').value,
    espMin: Number(document.getElementById('ppEspMin').value),
    espMax: Number(document.getElementById('ppEspMax').value),
  };
  const customRaw = document.getElementById('ppCustomGrid').value.trim();
  if (customRaw) {
    const parts = customRaw.split(/[,\sx×]+/).map(Number).filter(n => Number.isFinite(n));
    if (parts.length === 3) {
      payload.nx = parts[0]; payload.ny = parts[1]; payload.nz = parts[2];
    }
  }
  const res = await apiPost('/api/postprocess/recipe', payload);
  if (!res.ok) {
    outEl.innerHTML = '<div class="diag-box err">' + esc(res.error) + '</div>';
    return;
  }
  const gg = res.grid_guard || {};
  const badge = document.getElementById('ppGuardBadge');
  badge.textContent = gg.within_limit ? ('SAFE: ' + (gg.total_points / 1e6).toFixed(2) + 'M pts') : ('BLOCKED: ' + (gg.total_points / 1e6).toFixed(1) + 'M > 16M');
  badge.className = 'pill ' + (gg.within_limit ? 'ok' : 'err');

  let html = '<div class="grid-3">' +
    '<div class="kpi"><div class="kpi-label">格点尺寸</div><div class="kpi-val">' + esc(gg.dimensions) + '</div></div>' +
    '<div class="kpi"><div class="kpi-label">总点数 / 上限</div><div class="kpi-val">' + Number(gg.total_points).toLocaleString() + ' / 16M</div></div>' +
    '<div class="kpi"><div class="kpi-label">预估 Cube 体积</div><div class="kpi-val">~' + esc(gg.estimated_ascii_cube_mb) + ' MB</div></div>' +
    '</div>';
  if (!gg.within_limit) {
    html += '<div class="diag-box err">' + esc(gg.recommendation) + '</div>';
  } else {
    html += '<div class="row-between" style="margin-top:10px;"><strong>Multiwfn 批处理输入 (' + esc(res.stem) + '_' + esc(res.kind) + '.txt)</strong><button class="btn" onclick="copyText(' + JSON.stringify(res.multiwfn_input) + ')">复制</button></div><pre>' + esc(res.multiwfn_input) + '</pre>' +
      '<div class="row-between" style="margin-top:10px;"><strong>VMD 无头渲染脚本 (' + esc(res.stem) + '_' + esc(res.kind) + '.tcl)</strong><button class="btn" onclick="copyText(' + JSON.stringify(res.vmd_tcl) + ')">复制</button></div><pre>' + esc(res.vmd_tcl) + '</pre>' +
      '<div class="row-between" style="margin-top:10px;"><strong>命令行一键运行</strong><button class="btn" onclick="copyText(' + JSON.stringify(res.cli_preview) + ')">复制</button></div><pre>' + esc(res.cli_preview) + '</pre>';
  }
  outEl.innerHTML = html;
});

async function searchKeywords() {
  const res = await apiPost('/api/keywords/search', { query: document.getElementById('kwQuery').value, limit: 20 });
  const el = document.getElementById('kwList');
  if (!res.ok) { el.textContent = res.error; return; }
  el.innerHTML = (res.items || []).map(it => '<div class="tool-row" style="flex-direction:column;align-items:stretch;"><div class="row-between"><strong>' + esc(it.keyword) + '</strong><span class="pill">' + esc(it.category || '') + '</span></div><div class="muted">' + esc(it.description || '') + '</div><div class="row-between" style="margin-top:4px;"><code style="font-size:11.5px;">' + esc(it.usage || '') + '</code><button class="btn" onclick="copyText(' + JSON.stringify(it.usage || it.keyword) + ')">复制</button></div></div>').join('') || '<span class="muted">无匹配结果</span>';
}
document.getElementById('btnKwSearch').addEventListener('click', searchKeywords);

async function searchBasis() {
  const res = await apiPost('/api/basis/search', { query: document.getElementById('bseQuery').value, limit: 20 });
  const el = document.getElementById('bseList');
  if (!res.ok) { el.textContent = res.error; return; }
  el.innerHTML = (res.items || []).map(it => '<div class="tool-row"><div><strong>' + esc(it.display_name || it.name) + '</strong> <span class="muted">(' + esc(it.family || '') + ')</span><div class="muted">' + esc(it.description || '') + '</div></div><button class="btn" onclick="copyText(' + JSON.stringify(it.display_name || it.name) + ')">复制</button></div>').join('') || '<span class="muted">无匹配基组</span>';
}
document.getElementById('btnBseSearch').addEventListener('click', searchBasis);

async function loadAudit() {
  const res = await apiPost('/api/audit/list', { limit: 20 });
  const el = document.getElementById('auditList');
  if (!res.ok) { el.textContent = res.error; return; }
  if (!res.entries?.length) {
    el.innerHTML = '<span class="muted">暂无审计记录（路径: ' + esc(res.path || '') + '）</span>';
    return;
  }
  el.innerHTML = '<pre>' + esc(JSON.stringify(res.entries, null, 2)) + '</pre>';
}
document.getElementById('btnLoadAudit').addEventListener('click', loadAudit);

loadDoctor();
</script>
</body>
</html>`;
}
