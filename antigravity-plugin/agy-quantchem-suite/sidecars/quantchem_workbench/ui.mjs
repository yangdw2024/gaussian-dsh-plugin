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
    --qc-bg: #0b1120;
    --qc-surface: #131c31;
    --qc-surface-2: #1a2540;
    --qc-border: #2a3a5c;
    --qc-text: #f1f5f9;
    --qc-subtext: #94a3b8;
    --qc-accent: #38bdf8;
    --qc-accent-2: #818cf8;
    --qc-ok: #34d399;
    --qc-warn: #fbbf24;
    --qc-err: #f87171;
    --qc-code-bg: #070c18;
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
    overflow-x: hidden;
  }
  .app { padding: 14px 16px 32px; max-width: 1120px; margin: 0 auto; width: 100%; }
  .header {
    display: flex; align-items: center; justify-content: space-between;
    gap: 8px; margin-bottom: 10px; flex-wrap: wrap;
  }
  .brand { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; min-width: 0; }
  .brand h1 { margin: 0; font-size: 15.5px; font-weight: 700; letter-spacing: 0.2px; }
  .pill {
    display: inline-flex; align-items: center; padding: 2px 8px;
    border-radius: 999px; font-size: 11px; font-weight: 600;
    border: 1px solid var(--qc-border); background: var(--qc-surface); color: var(--qc-accent);
    user-select: none; white-space: nowrap; flex-shrink: 0;
  }
  .pill.ok { color: var(--qc-ok); border-color: rgba(52,211,153,0.45); background: rgba(16,185,129,0.12); }
  .pill.warn { color: var(--qc-warn); border-color: rgba(251,191,36,0.45); background: rgba(245,158,11,0.12); }
  .pill.err { color: var(--qc-err); border-color: rgba(248,113,113,0.45); background: rgba(239,68,68,0.12); }
  .pill.info { color: var(--qc-accent); border-color: rgba(56,189,248,0.45); background: rgba(56,189,248,0.10); }
  .pill.muted-pill { color: var(--qc-subtext); border-color: var(--qc-border); background: transparent; }

  .project-bar {
    background: var(--qc-surface); border: 1px solid var(--qc-border);
    border-radius: 10px; padding: 10px 12px; margin-bottom: 12px;
    display: flex; flex-direction: column; gap: 8px;
  }
  .project-row-main { display: flex; gap: 8px; align-items: center; width: 100%; }
  .project-row-sub { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; justify-content: space-between; }
  .bookmarks { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; min-width: 0; }
  .chip {
    display: inline-flex; align-items: center; gap: 5px;
    padding: 3px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 600;
    background: var(--qc-surface-2); border: 1px solid var(--qc-border); color: var(--qc-text);
    cursor: pointer; user-select: none; max-width: 100%;
  }
  .chip:hover { border-color: var(--qc-accent); color: var(--qc-accent); }
  .chip .del { color: var(--qc-subtext); font-weight: 700; padding-left: 2px; }
  .chip .del:hover { color: var(--qc-err); }

  .tabs {
    display: flex; gap: 2px; border-bottom: 1px solid var(--qc-border);
    margin-bottom: 12px; overflow-x: auto; scrollbar-width: thin;
  }
  .tab {
    background: transparent; color: var(--qc-subtext); border: none;
    padding: 8px 12px; cursor: pointer; font-size: 12.5px; font-weight: 600;
    border-bottom: 2px solid transparent; white-space: nowrap; user-select: none;
    transition: color 0.15s, border-color 0.15s;
  }
  .tab:hover { color: var(--qc-text); }
  .tab.active { color: var(--qc-accent); border-bottom-color: var(--qc-accent); }
  .tab:focus-visible { outline: 2px solid var(--qc-accent); outline-offset: -2px; border-radius: 4px; }

  .panel { display: none; }
  .panel.active { display: block; }
  .card {
    background: var(--qc-surface); border: 1px solid var(--qc-border);
    border-radius: 10px; padding: 12px 14px; margin-bottom: 12px;
    overflow: hidden;
  }
  .card h2 {
    margin: 0 0 8px; font-size: 13.5px; font-weight: 700;
    display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
  }
  .muted { color: var(--qc-subtext); font-size: 12px; overflow-wrap: anywhere; }
  .grid-5 { display: grid; grid-template-columns: repeat(auto-fit, minmax(115px, 1fr)); gap: 8px; }
  .kpi {
    background: var(--qc-surface-2); border: 1px solid var(--qc-border);
    border-radius: 8px; padding: 8px 10px; min-width: 0;
  }
  .kpi-label { font-size: 11px; color: var(--qc-subtext); margin-bottom: 2px; }
  .kpi-val { font-size: 15px; font-weight: 700; overflow-wrap: anywhere; }

  input[type="text"], select {
    background: var(--qc-surface-2); color: var(--qc-text);
    border: 1px solid var(--qc-border); border-radius: 7px; padding: 6px 10px;
    font-size: 12.5px; font-family: inherit; min-width: 0;
  }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    background: var(--qc-surface-2); color: var(--qc-text);
    border: 1px solid var(--qc-border); border-radius: 7px; padding: 6px 10px;
    font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap;
    user-select: none; flex-shrink: 0;
  }
  .btn.sm { padding: 3px 8px; font-size: 11px; }
  .btn:hover { border-color: var(--qc-accent); color: var(--qc-accent); }
  .btn.primary {
    background: linear-gradient(135deg, #0284c7, #4f46e5);
    color: #ffffff; border-color: transparent;
  }
  .btn.primary:hover { filter: brightness(1.08); color: #ffffff; }
  .btn.warn {
    background: rgba(245,158,11,0.18); color: var(--qc-warn); border-color: rgba(251,191,36,0.45);
  }
  .btn.active-filter { border-color: var(--qc-accent); color: var(--qc-accent); background: rgba(56,189,248,0.12); }

  .row { display: flex; gap: 7px; align-items: center; flex-wrap: wrap; }
  .row-between { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }

  pre {
    background: var(--qc-code-bg); color: #e2e8f0; border: 1px solid var(--qc-border);
    border-radius: 8px; padding: 10px 12px; overflow-x: auto; margin: 8px 0 0;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11.5px; line-height: 1.45; max-height: 280px;
  }

  /* Bulletproof zero-overflow software card row */
  .eco-row {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;
    padding: 9px 11px; border-radius: 8px; background: var(--qc-surface-2);
    border: 1px solid var(--qc-border); margin-bottom: 7px; width: 100%;
  }
  .eco-info { flex: 1 1 auto; min-width: 0; }
  .eco-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 2px; }
  .eco-path {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px; color: var(--qc-subtext);
    overflow-wrap: anywhere; word-break: break-word; margin-top: 3px;
  }
  .eco-actions {
    flex: 0 0 auto; display: flex; flex-direction: column; align-items: flex-end; gap: 5px;
  }
  .eco-btn-row { display: flex; gap: 5px; flex-wrap: wrap; justify-content: flex-end; }

  .finding {
    border-left: 3px solid var(--qc-accent); background: var(--qc-surface-2);
    border-radius: 7px; padding: 10px 12px; margin-bottom: 8px; overflow-wrap: anywhere;
  }
  .finding.critical { border-left-color: var(--qc-err); background: rgba(239,68,68,0.08); }
  .finding.warning { border-left-color: var(--qc-warn); background: rgba(245,158,11,0.08); }

  .table-wrap { overflow-x: auto; margin-top: 8px; width: 100%; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border-bottom: 1px solid var(--qc-border); padding: 7px; text-align: left; white-space: nowrap; }
  th { color: var(--qc-subtext); font-weight: 600; background: var(--qc-surface-2); }
  tr:hover td { background: rgba(56,189,248,0.06); }
  .chart-wrap {
    width: 100%; overflow-x: auto; background: var(--qc-surface-2);
    border: 1px solid var(--qc-border); border-radius: 8px; padding: 8px; margin-top: 8px;
  }
  .empty-guide {
    border: 1px dashed var(--qc-border); border-radius: 10px; padding: 18px;
    text-align: center; background: var(--qc-surface-2);
  }
  .toast {
    position: fixed; bottom: 14px; right: 14px; z-index: 99;
    background: #0f172a; color: #f8fafc; border: 1px solid var(--qc-accent);
    border-radius: 8px; padding: 8px 12px; font-size: 12px; display: none;
    box-shadow: 0 8px 24px rgba(0,0,0,0.45);
  }
</style>
</head>
<body>
<div class="app">
  <div class="header">
    <div class="brand">
      <h1>QuantChem Suite</h1>
      <span class="pill">v${SUITE_VERSION}</span>
      <span id="execGatePill" class="pill ok">SAFE GATE</span>
      <span id="auditGradePill" class="pill info" style="display:none;"></span>
    </div>
    <div class="row">
      <button class="btn sm" id="btnLang" type="button">EN / 中文</button>
      <button class="btn sm" id="btnRefreshAll" type="button">同步环境与刷新</button>
    </div>
  </div>

  <!-- CLEAN 2-ROW PROJECT BAR -->
  <div class="project-bar">
    <div class="project-row-main">
      <button class="btn primary" id="btnPickFolder" type="button" data-i18n="pickFolder">选择目录...</button>
      <input type="text" id="campFolder" placeholder="选择或粘贴 Gaussian 计算目录" style="flex:1;" />
      <button class="btn" id="btnScanCampaign" type="button" data-i18n="scanBtn">扫描</button>
    </div>
    <div class="project-row-sub">
      <div id="bookmarksWrap" class="bookmarks"></div>
      <div class="row">
        <label style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;color:var(--qc-subtext);cursor:pointer;user-select:none;">
          <input type="checkbox" id="campRecursive" checked /> 含子目录
        </label>
        <button class="btn sm" id="btnBookmark" type="button">收藏目录</button>
        <button class="btn sm" id="btnLoadDemo" type="button">内置示例</button>
      </div>
    </div>
  </div>

  <div class="tabs" role="tablist" aria-label="QuantChem Suite Tabs">
    <button class="tab active" role="tab" aria-selected="true" data-tab="pipeline" data-i18n="tabPipeline">课题流水线</button>
    <button class="tab" role="tab" aria-selected="false" data-tab="audit" data-i18n="tabAudit">审稿审计与自愈</button>
    <button class="tab" role="tab" aria-selected="false" data-tab="si" data-i18n="tabSi">SI 打包与后处理</button>
    <button class="tab" role="tab" aria-selected="false" data-tab="hub" data-i18n="tabHub">科研软件聚合中心</button>
  </div>

  <!-- TAB 1: PIPELINE MATRIX -->
  <div class="panel active" role="tabpanel" id="panel-pipeline">
    <div id="pipelineEmpty" class="empty-guide">
      <strong style="font-size:14px;">科研计算总控台 · 专注桌面软件做不到的 4 件硬核工作</strong>
      <p class="muted" style="max-width:620px;margin:8px auto 12px;">
        ① 批量扫描全目录构建「分子 × 阶段」状态矩阵与 HOMO/LUMO 对齐图；② 审稿人级理论水平/虚频/ECP 红线审计；
        ③ 失败任务（L301/L502/L9999）一键自愈生成修复 .gjf；④ 1 秒打包期刊 SI 坐标附录与方法学草稿，并一键拉起已安装的专业 GUI 软件。
      </p>
      <div class="row" style="justify-content:center;">
        <button class="btn primary" id="btnEmptyPick" type="button">打开系统文件夹选择目录</button>
        <button class="btn" id="btnEmptyDemo" type="button">加载内置示例</button>
      </div>
    </div>

    <div id="pipelineContent" style="display:none;">
      <div class="card">
        <div class="row-between">
          <div id="campStatus" class="muted"></div>
          <div class="row">
            <input type="text" id="campFilter" placeholder="筛选分子 / 基组..." style="width:150px;" />
            <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:var(--qc-subtext);cursor:pointer;user-select:none;">
              <input type="checkbox" id="campOnlyIssues" /> 仅看问题分子
            </label>
          </div>
        </div>
        <div id="campKpis" class="grid-5" style="margin-top:10px;"></div>
      </div>

      <div class="card" id="campEnergyCard" style="display:none;">
        <h2>
          <span>HOMO / LUMO 能级对齐图 (eV)</span>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:500;color:var(--qc-subtext);cursor:pointer;user-select:none;">
            <input type="checkbox" id="campOpvWindow" checked /> 聚焦有机光电区间 (-7.5 ~ -1.5 eV)
          </label>
        </h2>
        <div class="chart-wrap" id="campEnergySvg"></div>
      </div>

      <div class="card">
        <h2>
          <span>分子 × 计算阶段流水线矩阵</span>
          <span id="campTableCount" class="muted"></span>
        </h2>
        <div class="table-wrap" id="campTableWrap"></div>
      </div>
    </div>
  </div>

  <!-- TAB 2: PEER-REVIEWER AUDIT & AUTO-HEAL -->
  <div class="panel" role="tabpanel" id="panel-audit">
    <div class="card">
      <h2>
        <span>审稿人红线自动审计（理论水平 · 溶剂 · 虚频 · 重原子 ECP · TD-DFT）</span>
        <button class="btn sm primary" id="btnCopyAuditForAgent" type="button">复制审计报告发给 Agent</button>
      </h2>
      <div id="auditSummaryBar" class="muted">请先在顶部选择一个计算目录执行扫描。</div>
      <div id="auditFindings" style="margin-top:10px;"></div>
    </div>

    <div class="card" id="healCard" style="display:none;">
      <h2>
        <span id="healTitle">失败任务自愈修复预览</span>
        <div class="row">
          <select id="healHeavyBasis" style="padding:4px 8px;font-size:11.5px;">
            <option value="SDD">重原子 ECP: SDD</option>
            <option value="def2TZVP">重原子基组: def2-TZVP</option>
            <option value="LANL2DZ">重原子 ECP: LANL2DZ</option>
          </select>
          <button class="btn sm primary" id="btnSaveHealed" type="button">写入 *_healed.gjf</button>
          <button class="btn sm" id="btnCopyHealed" type="button">复制 .gjf</button>
        </div>
      </h2>
      <div id="healMeta"></div>
      <pre id="healPreview"></pre>
    </div>
  </div>

  <!-- TAB 3: SI BUNDLE & BATCH POST-PROCESSING -->
  <div class="panel" role="tabpanel" id="panel-si">
    <div class="card">
      <h2>
        <span>期刊 Supporting Information (SI) 一键打包</span>
        <div class="row">
          <button class="btn primary" id="btnWriteSiBundle" type="button">写入 SI_Bundle/ 文件夹</button>
          <button class="btn" id="btnPreviewSi" type="button">刷新预览</button>
        </div>
      </h2>
      <p class="muted">一键生成收敛分子的期刊规范 Cartesian 坐标附录、Excel/Origin 安全汇总表及英文 Computational Details 草稿。</p>
      <div id="siActions" class="row" style="margin-top:8px; display:none;"></div>
      <div id="siStatus" style="margin-top:8px;"></div>
      <pre id="siPreview" style="display:none;"></pre>
    </div>

    <div class="card">
      <h2>
        <span>批量安全后处理（formchk + Multiwfn 定量提取 · 16M 护栏）</span>
        <button class="btn primary" id="btnBatchFormchk" type="button">一键批量 formchk (.chk → .fchk)</button>
      </h2>
      <div id="batchFormchkStatus" class="muted" style="margin-bottom:10px;">仅执行安全的波函数转换与定量指标提取；3D 渲染与交互请直接唤起本机专业 GUI 软件。</div>
      <div class="row">
        <select id="ppMolSelect" style="flex:1; min-width:180px;">
          <option value="">请先扫描含 .fchk 的计算目录...</option>
        </select>
        <select id="ppKind" style="width:190px;">
          <option value="mo_levels">MO 轨道能级总览 (秒出)</option>
          <option value="mpp">MPP / SDP 分子平面性</option>
          <option value="esp">ESP 表面极值 &amp; MPI</option>
          <option value="orbitals">导出 HOMO/LUMO Cube</option>
          <option value="rdg">导出 RDG / NCI Cube</option>
        </select>
        <button class="btn primary" id="btnRunPpLive" type="button">执行 Multiwfn</button>
      </div>
      <div id="ppOutput" style="margin-top:10px;"></div>
    </div>
  </div>

  <!-- TAB 4: OPEN-SOURCE & PRO SCIENTIFIC ECOSYSTEM HUB -->
  <div class="panel" role="tabpanel" id="panel-hub">
    <div class="card">
      <h2>
        <span>计算化学与分子模拟软件聚合中心（实时同步环境变量 + 跨更新持久化）</span>
        <button class="btn sm primary" id="btnRunDoctor" type="button">重新扫描环境</button>
      </h2>
      <p class="muted" id="doctorSummary">正在实时读取系统/用户环境变量与自定义路径...</p>
      <div class="row" id="ecoFilters" style="margin:8px 0 10px;">
        <button class="btn sm active-filter" type="button" data-eco-filter="all">全部 (19)</button>
        <button class="btn sm" type="button" data-eco-filter="installed">本机已装</button>
        <button class="btn sm" type="button" data-eco-filter="missing">开源发现 / 待装</button>
        <button class="btn sm" type="button" data-eco-filter="visualizer">可视化 GUI</button>
        <button class="btn sm" type="button" data-eco-filter="qc_engine">量化引擎</button>
        <button class="btn sm" type="button" data-eco-filter="md_prep">MD / 建模</button>
        <button class="btn sm" type="button" data-eco-filter="plotting">科研绘图</button>
      </div>
      <div id="ecoList"></div>
      <div id="doctorPkgs" style="margin-top:10px;"></div>
      <div id="doctorFixes" style="margin-top:10px;"></div>
    </div>

    <div class="card">
      <h2>
        <span>安全执行审计账本 (Audit Ledger)</span>
        <button class="btn sm" id="btnLoadAudit" type="button">刷新审计</button>
      </h2>
      <div id="auditLogBox" class="muted">点击“刷新审计”查看计算审批与执行审计链。</div>
    </div>
  </div>
</div>

<div class="toast" id="toast"></div>

<script>
const copyRegistry = [];
function registerCopy(text) {
  const idx = copyRegistry.length;
  copyRegistry.push(String(text ?? ''));
  return idx;
}
function copyBtnHtml(text, label = '复制') {
  return '<button class="btn sm" type="button" data-copy-id="' + registerCopy(text) + '">' + esc(label) + '</button>';
}

let lang = 'zh';
let demoFolder = null;
let lastCampaign = null;
let lastHealed = null;
let ecoItems = [];
let ecoFilter = 'all';
let detectedGuiApps = {};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => { t.style.display = 'none'; }, 2600);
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
      showToast(lang === 'zh' ? '已复制到剪贴板' : 'Copied');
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
    if (ok) { showToast(lang === 'zh' ? '已复制到剪贴板' : 'Copied'); return; }
  } catch {}
  const res = await apiPost('/api/clipboard/copy', { text: str });
  showToast(res.ok ? (lang === 'zh' ? '已通过系统剪贴板复制' : 'Copied via OS clipboard') : ('复制失败: ' + (res.error || 'unknown')));
}

function switchTab(tabId) {
  document.querySelectorAll('.tab').forEach(b => {
    const active = b.dataset.tab === tabId;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + tabId));
}
document.querySelectorAll('.tab').forEach(btn => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

document.addEventListener('click', async ev => {
  const copyEl = ev.target.closest('[data-copy-id]');
  if (copyEl) {
    const idx = Number(copyEl.dataset.copyId);
    if (Number.isInteger(idx) && copyRegistry[idx] !== undefined) copyText(copyRegistry[idx]);
    return;
  }
  const filterEl = ev.target.closest('[data-eco-filter]');
  if (filterEl) {
    ecoFilter = filterEl.dataset.ecoFilter;
    document.querySelectorAll('[data-eco-filter]').forEach(b => b.classList.toggle('active-filter', b === filterEl));
    renderEcoHub();
    return;
  }
  const bmDel = ev.target.closest('[data-bm-del]');
  if (bmDel) {
    ev.stopPropagation();
    const r = await apiPost('/api/projects/remove', { folderPath: bmDel.dataset.bmDel });
    if (r.ok) renderBookmarks(r.items || []);
    return;
  }
  const bmEl = ev.target.closest('[data-bm-path]');
  if (bmEl) {
    document.getElementById('campFolder').value = bmEl.dataset.bmPath;
    scanCampaign();
    return;
  }
  const healEl = ev.target.closest('[data-heal-log]');
  if (healEl) {
    runAutoHeal(healEl.dataset.healLog, false);
    return;
  }
  const fchkEl = ev.target.closest('[data-formchk-path]');
  if (fchkEl) {
    showToast('正在转换 .chk → .fchk ...');
    const r = await apiPost('/api/postprocess/formchk', { chkPath: fchkEl.dataset.formchkPath });
    showToast(r.ok ? ('转换成功: ' + r.fchkPath) : ('失败: ' + r.error));
    if (r.ok && lastCampaign) scanCampaign();
    return;
  }
  const setPathEl = ev.target.closest('[data-bind-app]');
  if (setPathEl) {
    const appId = setPathEl.dataset.bindApp;
    showToast('请在系统弹窗中选择该软件可执行文件...');
    const pick = await apiPost('/api/dialog/pick-file', {});
    if (pick.ok && pick.filePath) {
      const saved = await apiPost('/api/apps/set-path', { appId, exePath: pick.filePath });
      if (saved.ok) {
        ecoItems = saved.ecosystem || [];
        syncDetectedGuiApps();
        renderEcoHub();
        if (lastCampaign) renderPipelineTable();
        showToast('已持久化保存至 ~/.gaussian-dsh/apps.json（更新插件不丢失）');
      } else {
        showToast('保存失败: ' + saved.error);
      }
    }
    return;
  }
  const urlEl = ev.target.closest('[data-open-url]');
  if (urlEl) {
    const r = await apiPost('/api/app/open-url', { url: urlEl.dataset.openUrl });
    if (!r.ok) showToast('打开链接失败: ' + r.error);
    return;
  }
  const appEl = ev.target.closest('[data-open-app]');
  if (appEl) {
    const app = appEl.dataset.openApp;
    const targetPath = appEl.dataset.targetPath || '';
    const r = await apiPost('/api/app/open', { app, targetPath });
    showToast(r.ok ? ('已唤起 ' + app.toUpperCase()) : ('无法唤起: ' + r.error));
  }
});

// ================= PROJECTS & NATIVE PICKER =================
function renderBookmarks(items) {
  const wrap = document.getElementById('bookmarksWrap');
  if (!items.length) {
    wrap.innerHTML = '<span class="muted">暂无收藏课题</span>';
    return;
  }
  wrap.innerHTML = items.map(it =>
    '<span class="chip" data-bm-path="' + esc(it.path) + '" title="' + esc(it.path) + '">' +
    esc(it.name) + '<span class="del" data-bm-del="' + esc(it.path) + '">×</span></span>'
  ).join('');
}

async function initProjects() {
  const res = await apiPost('/api/projects/list', {});
  if (!res.ok) return;
  demoFolder = res.demoFolder || null;
  renderBookmarks(res.items || []);
  const saved = res.items?.[0]?.path || (() => { try { return localStorage.getItem('qc_last_folder') || ''; } catch { return ''; } })();
  if (saved) {
    document.getElementById('campFolder').value = saved;
    scanCampaign();
  }
}

async function pickNativeFolder() {
  showToast('正在打开系统文件夹选择器...');
  const res = await apiPost('/api/dialog/pick-folder', {});
  if (res.ok && res.folderPath) {
    document.getElementById('campFolder').value = res.folderPath;
    await apiPost('/api/projects/save', { folderPath: res.folderPath });
    const list = await apiPost('/api/projects/list', {});
    if (list.ok) renderBookmarks(list.items || []);
    scanCampaign();
  } else if (!res.cancelled) {
    showToast('系统弹窗不可用，请直接粘贴路径: ' + (res.error || ''));
  }
}

document.getElementById('btnPickFolder').addEventListener('click', pickNativeFolder);
document.getElementById('btnEmptyPick').addEventListener('click', pickNativeFolder);
document.getElementById('btnBookmark').addEventListener('click', async () => {
  const p = document.getElementById('campFolder').value.trim();
  if (!p) return;
  const r = await apiPost('/api/projects/save', { folderPath: p });
  if (r.ok) { renderBookmarks(r.items || []); showToast('已收藏该课题目录'); }
  else showToast('收藏失败: ' + r.error);
});
function loadDemo() {
  if (!demoFolder) { showToast('未检测到内置示例目录'); return; }
  document.getElementById('campFolder').value = demoFolder;
  scanCampaign();
}
document.getElementById('btnLoadDemo').addEventListener('click', loadDemo);
document.getElementById('btnEmptyDemo').addEventListener('click', loadDemo);

// ================= TAB 1: PIPELINE MATRIX =================
async function scanCampaign() {
  const folder = document.getElementById('campFolder').value.trim();
  if (!folder) return;
  try { localStorage.setItem('qc_last_folder', folder); } catch {}
  document.getElementById('pipelineEmpty').style.display = 'none';
  document.getElementById('pipelineContent').style.display = 'block';
  document.getElementById('campStatus').textContent = '正在扫描并执行审稿人级科学审计...';

  const res = await apiPost('/api/campaign/scan', {
    folderPath: folder,
    recursive: document.getElementById('campRecursive').checked,
    maxFiles: 120,
  });
  if (!res.ok) {
    document.getElementById('campStatus').innerHTML = '<span style="color:var(--qc-err)">' + esc(res.error) + '</span>';
    return;
  }
  lastCampaign = res;
  const s = res.summary || {};
  const aud = res.audit || { score: 100, grade: 'A', counts: { critical: 0, warning: 0, info: 0 }, findings: [], per_molecule: {} };

  const gPill = document.getElementById('auditGradePill');
  gPill.style.display = 'inline-flex';
  gPill.textContent = 'AUDIT ' + aud.grade + ' (' + aud.score + ')';
  gPill.className = 'pill ' + (aud.counts.critical > 0 ? 'err' : (aud.counts.warning > 0 ? 'warn' : 'ok'));

  document.getElementById('campStatus').textContent = res.folder + ' · ' + s.total + ' 个分子 · 主流水平: ' + (aud.dominant_level || 'N/A');
  document.getElementById('campKpis').innerHTML = [
    ['总分子数', s.total, ''],
    ['正常收敛', s.normal, 'color:var(--qc-ok)'],
    ['异常待修', s.failed, s.failed ? 'color:var(--qc-err)' : ''],
    ['审稿审计评分', aud.score + ' (' + aud.grade + ')', aud.counts.critical ? 'color:var(--qc-err)' : (aud.counts.warning ? 'color:var(--qc-warn)' : 'color:var(--qc-ok)')],
    ['波函数 .fchk', s.has_fchk + ' / ' + s.total, 'color:var(--qc-accent)'],
  ].map(([k, v, st]) => '<div class="kpi"><div class="kpi-label">' + k + '</div><div class="kpi-val" style="' + st + '">' + esc(v) + '</div></div>').join('');

  renderEnergyChart();
  renderPipelineTable();
  renderAuditPanel();
  populateFchkSelector();
}

document.getElementById('btnScanCampaign').addEventListener('click', scanCampaign);
document.getElementById('btnRefreshAll').addEventListener('click', () => { loadDoctor(); if (document.getElementById('campFolder').value.trim()) scanCampaign(); });
document.getElementById('campFilter').addEventListener('input', renderPipelineTable);
document.getElementById('campOnlyIssues').addEventListener('change', renderPipelineTable);
document.getElementById('campOpvWindow').addEventListener('change', renderEnergyChart);

function renderEnergyChart() {
  const card = document.getElementById('campEnergyCard');
  const wrap = document.getElementById('campEnergySvg');
  if (!lastCampaign?.molecules) { card.style.display = 'none'; return; }
  const opvOnly = document.getElementById('campOpvWindow').checked;
  let items = lastCampaign.molecules.filter(m => m.homo_ev != null && m.lumo_ev != null);
  if (opvOnly) {
    const f = items.filter(m => m.homo_ev >= -8.0 && m.lumo_ev <= -1.0);
    if (f.length) items = f;
  }
  if (!items.length) { card.style.display = 'none'; return; }
  card.style.display = 'block';

  const colW = 74, padL = 42, padR = 14, padT = 20, padB = 42, h = 210, plotH = h - padT - padB;
  const w = Math.max(500, padL + padR + items.length * colW);
  let yMax = Math.ceil(Math.max(...items.map(m => m.lumo_ev)) + 0.5);
  let yMin = Math.floor(Math.min(...items.map(m => m.homo_ev)) - 0.5);
  if (yMax <= yMin) { yMax = -1; yMin = -7; }
  const mapY = v => padT + ((yMax - v) / (yMax - yMin)) * plotH;

  let svg = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" xmlns="http://www.w3.org/2000/svg" style="display:block;">';
  for (let i = 0; i <= 4; i++) {
    const v = yMin + (i / 4) * (yMax - yMin);
    const y = mapY(v).toFixed(1);
    svg += '<line x1="' + padL + '" y1="' + y + '" x2="' + (w - padR) + '" y2="' + y + '" stroke="rgba(148,163,184,0.2)" stroke-dasharray="3,3"/>';
    svg += '<text x="' + (padL - 5) + '" y="' + (Number(y) + 4) + '" fill="#94a3b8" font-size="10" text-anchor="end">' + v.toFixed(1) + '</text>';
  }
  items.forEach((m, idx) => {
    const cx = padL + idx * colW + colW / 2, x0 = cx - 20;
    const yH = mapY(m.homo_ev), yL = mapY(m.lumo_ev), yMid = (yH + yL) / 2;
    svg += '<g>';
    svg += '<rect x="' + x0 + '" y="' + yL.toFixed(1) + '" width="40" height="' + Math.max(2, yH - yL).toFixed(1) + '" fill="rgba(56,189,248,0.14)" rx="3"/>';
    svg += '<line x1="' + x0 + '" y1="' + yL.toFixed(1) + '" x2="' + (x0 + 40) + '" y2="' + yL.toFixed(1) + '" stroke="#38bdf8" stroke-width="3" stroke-linecap="round"/>';
    svg += '<line x1="' + x0 + '" y1="' + yH.toFixed(1) + '" x2="' + (x0 + 40) + '" y2="' + yH.toFixed(1) + '" stroke="#34d399" stroke-width="3" stroke-linecap="round"/>';
    svg += '<text x="' + cx + '" y="' + (yL - 4).toFixed(1) + '" fill="#7dd3fc" font-size="9.5" text-anchor="middle">' + m.lumo_ev.toFixed(2) + '</text>';
    svg += '<text x="' + cx + '" y="' + (yH + 11).toFixed(1) + '" fill="#6ee7b7" font-size="9.5" text-anchor="middle">' + m.homo_ev.toFixed(2) + '</text>';
    svg += '<text x="' + cx + '" y="' + (yMid + 3).toFixed(1) + '" fill="#e2e8f0" font-size="9" text-anchor="middle">' + m.gap_ev.toFixed(2) + '</text>';
    const lb = m.stem.length > 10 ? m.stem.slice(0, 9) + '…' : m.stem;
    svg += '<text x="' + cx + '" y="' + (h - 12) + '" fill="#cbd5e1" font-size="10" text-anchor="middle">' + esc(lb) + '</text>';
    svg += '</g>';
  });
  svg += '</svg>';
  wrap.innerHTML = svg;
}

function renderPipelineTable() {
  const wrap = document.getElementById('campTableWrap');
  if (!lastCampaign?.molecules) return;
  const perMol = lastCampaign.audit?.per_molecule || {};
  const q = document.getElementById('campFilter').value.trim().toLowerCase();
  const onlyIssues = document.getElementById('campOnlyIssues').checked;

  const rows = lastCampaign.molecules.filter(m => {
    const ma = perMol[m.stem] || { status: 'pass', issues: [] };
    if (onlyIssues && ma.status === 'pass' && m.normal_termination) return false;
    if (q && !(m.stem.toLowerCase().includes(q) || String(m.basis || '').toLowerCase().includes(q) || String(m.method || '').toLowerCase().includes(q))) return false;
    return true;
  });
  document.getElementById('campTableCount').textContent = '显示 ' + rows.length + ' / ' + lastCampaign.molecules.length;

  wrap.innerHTML = '<table><thead><tr>' +
    '<th>分子</th><th>① Opt/Freq</th><th>② 理论水平</th><th>③ HOMO / LUMO / Gap (eV)</th><th>④ 偶极</th><th>⑤ .fchk</th><th>⑥ 审稿审计</th><th>专业 GUI 与动作</th>' +
    '</tr></thead><tbody>' +
    rows.map(m => {
      const ma = perMol[m.stem] || { status: 'pass', issues: [], healable: false, has_freq: false };
      const stOpt = !m.normal_termination
        ? '<span class="pill err">ERR</span>'
        : (m.imag_count > 0 ? '<span class="pill warn">IMAG ' + m.imag_count + '</span>' : (ma.has_freq || m.gibbs_energy != null ? '<span class="pill ok">0 虚频</span>' : '<span class="pill warn">缺 Freq</span>'));
      const mb = [m.method, m.basis].filter(Boolean).join('/') || '-';
      const orb = m.homo_ev != null ? (m.homo_ev.toFixed(2) + ' / ' + m.lumo_ev.toFixed(2) + ' (' + m.gap_ev.toFixed(2) + ')') : '-';
      const fchkCell = m.has_fchk ? '<span class="pill ok">READY</span>' : (m.has_chk ? '<button class="btn sm" type="button" data-formchk-path="' + esc(m.chk_path) + '">转 fchk</button>' : '<span class="muted">缺</span>');
      const audCell = ma.status === 'critical'
        ? '<span class="pill err" title="' + esc(ma.issues.join(' | ')) + '">红牌 (' + ma.issues.length + ')</span>'
        : (ma.status === 'warning' ? '<span class="pill warn" title="' + esc(ma.issues.join(' | ')) + '">提醒</span>' : '<span class="pill ok">通过</span>');

      const btns = [];
      if (ma.healable) btns.push('<button class="btn sm warn" type="button" data-heal-log="' + esc(m.log_path) + '">一键自愈</button>');
      if (detectedGuiApps.gaussview) btns.push('<button class="btn sm" type="button" data-open-app="gaussview" data-target-path="' + esc(m.log_path) + '">GaussView</button>');
      if (detectedGuiApps.molnova) btns.push('<button class="btn sm" type="button" data-open-app="molnova" data-target-path="' + esc(m.log_path) + '">MolNova</button>');
      if (m.has_fchk && detectedGuiApps.vmd) btns.push('<button class="btn sm" type="button" data-open-app="vmd" data-target-path="' + esc(m.fchk_path) + '">VMD</button>');
      if (m.has_fchk && detectedGuiApps.wavecraft) btns.push('<button class="btn sm" type="button" data-open-app="wavecraft" data-target-path="' + esc(m.fchk_path) + '">WaveCraft</button>');
      btns.push('<button class="btn sm" type="button" data-open-app="explorer" data-target-path="' + esc(m.log_path) + '">定位</button>');

      return '<tr><td><strong>' + esc(m.stem) + '</strong></td><td>' + stOpt + '</td><td class="muted">' + esc(mb) + '</td><td>' + esc(orb) + '</td><td>' + (m.dipole_debye != null ? m.dipole_debye.toFixed(2) + ' D' : '-') + '</td><td>' + fchkCell + '</td><td>' + audCell + '</td><td>' + btns.join(' ') + '</td></tr>';
    }).join('') + '</tbody></table>';
}

// ================= TAB 2: AUDIT & AUTO-HEAL =================
function renderAuditPanel() {
  const aud = lastCampaign?.audit;
  const bar = document.getElementById('auditSummaryBar');
  const box = document.getElementById('auditFindings');
  if (!aud) return;
  bar.innerHTML = '审稿就绪度评分：<strong>' + aud.score + ' / 100 (Grade ' + aud.grade + ')</strong> · ' +
    '<span class="pill err">严重 ' + aud.counts.critical + '</span> ' +
    '<span class="pill warn">警告 ' + aud.counts.warning + '</span> ' +
    '<span class="pill info">提示 ' + aud.counts.info + '</span>';

  if (!aud.findings?.length) {
    box.innerHTML = '<div class="pill ok">全项目通过审稿人红线一致性检查！</div>';
    return;
  }
  box.innerHTML = aud.findings.map(f => {
    const act = f.healable && f.log_path
      ? '<button class="btn sm primary" type="button" data-heal-log="' + esc(f.log_path) + '">一键自愈生成修复 .gjf</button>'
      : copyBtnHtml(f.title + '\\n' + f.detail + '\\n建议: ' + f.recommendation, '复制发给 Agent');
    return '<div class="finding ' + esc(f.severity) + '"><div class="row-between"><strong>' + esc(f.title) + '</strong>' + act + '</div>' +
      '<div style="margin-top:4px;font-size:12.5px;">' + esc(f.detail) + '</div>' +
      '<div class="muted" style="margin-top:4px;">建议：' + esc(f.recommendation || '') + '</div></div>';
  }).join('');
}

document.getElementById('btnCopyAuditForAgent').addEventListener('click', () => {
  if (!lastCampaign?.audit) return;
  const a = lastCampaign.audit;
  const txt = '请基于 QuantChem Suite 对 ' + lastCampaign.folder + ' 的审稿审计结果（评分 ' + a.score + '/100，主流水平 ' + (a.dominant_level || 'N/A') + '）帮我制定批量修复计划：\\n' +
    (a.findings || []).map((f, i) => (i + 1) + '. [' + f.severity.toUpperCase() + '] ' + f.title + ' — ' + f.detail).join('\\n');
  copyText(txt);
});

async function runAutoHeal(logPath, saveToDisk) {
  switchTab('audit');
  const card = document.getElementById('healCard');
  card.style.display = 'block';
  document.getElementById('healMeta').innerHTML = '<span class="muted">正在提取末步坐标并生成自愈修复 .gjf...</span>';
  const res = await apiPost('/api/campaign/auto-heal', {
    logPath,
    heavyBasis: document.getElementById('healHeavyBasis').value,
    saveToDisk,
  });
  if (!res.ok) {
    document.getElementById('healMeta').innerHTML = '<div class="finding critical">' + esc(res.error) + '</div>';
    return;
  }
  lastHealed = res;
  document.getElementById('healTitle').textContent = '自愈修复输入：' + res.filename + ' (' + res.strategyUsed.toUpperCase() + ')';
  document.getElementById('healMeta').innerHTML = '<div class="row" style="margin-bottom:6px;">' +
    '<span class="pill ' + (res.validation?.valid ? 'ok' : 'err') + '">' + (res.validation?.valid ? 'VALIDATED GJF' : 'CHECK ERRORS') + '</span>' +
    '<span class="pill">' + res.atomCount + ' atoms</span>' +
    (res.heavyElements?.length ? '<span class="pill warn">Heavy: ' + esc(res.heavyElements.join(',')) + '</span>' : '') +
    (res.savedPath ? '<span class="pill ok">已写入: ' + esc(res.savedPath) + '</span>' : '') +
    '</div><div class="muted">' + esc(res.explanation) + '</div>';
  document.getElementById('healPreview').textContent = res.content;
  if (saveToDisk && res.savedPath) showToast('已写入修复文件: ' + res.savedPath);
}

document.getElementById('btnSaveHealed').addEventListener('click', () => { if (lastHealed?.sourceLog) runAutoHeal(lastHealed.sourceLog, true); });
document.getElementById('btnCopyHealed').addEventListener('click', () => { if (lastHealed?.content) copyText(lastHealed.content); });
document.getElementById('healHeavyBasis').addEventListener('change', () => { if (lastHealed?.sourceLog) runAutoHeal(lastHealed.sourceLog, false); });

// ================= TAB 3: SI BUNDLE & BATCH POSTPROCESS =================
async function generateSi(writeToDisk) {
  const folder = document.getElementById('campFolder').value.trim();
  if (!folder) { showToast('请先在顶部选择计算目录'); return; }
  document.getElementById('siStatus').textContent = writeToDisk ? '正在打包写入 SI_Bundle/ ...' : '正在生成 SI 支撑材料预览...';
  const res = await apiPost('/api/campaign/export-si', {
    folderPath: folder,
    recursive: document.getElementById('campRecursive').checked,
    writeToDisk,
  });
  if (!res.ok) {
    document.getElementById('siStatus').innerHTML = '<div class="finding critical">' + esc(res.error) + '</div>';
    return;
  }
  const act = document.getElementById('siActions');
  act.style.display = 'flex';
  act.innerHTML = [
    copyBtnHtml(res.csvText, '复制 Origin/Excel CSV'),
    copyBtnHtml(res.markdownTable, '复制 Markdown 论文表'),
    copyBtnHtml(res.coordsFull, '复制全分子 SI 坐标附录'),
    copyBtnHtml(res.methodsDraft, '复制英文 Methods 草稿'),
    res.outDir ? '<button class="btn sm" type="button" data-open-app="explorer" data-target-path="' + esc(res.outDir) + '">打开 SI_Bundle</button>' : '',
  ].join('');
  document.getElementById('siStatus').innerHTML = '<span class="pill ok">已汇总 ' + res.includedMolecules + ' 个收敛分子</span>' +
    (res.outDir ? ' <span class="muted">已写入 ' + esc(res.outDir) + '（含 4 份投稿支撑文件）</span>' : ' <span class="muted">预览就绪，点击「写入 SI_Bundle/ 文件夹」即可落盘</span>');
  const pre = document.getElementById('siPreview');
  pre.style.display = 'block';
  pre.textContent = res.methodsDraft + '\\n\\n--- Coordinates Preview ---\\n' + res.coordsPreview;
  if (writeToDisk) showToast('SI_Bundle 已写入 ' + res.outDir);
}

document.getElementById('btnWriteSiBundle').addEventListener('click', () => generateSi(true));
document.getElementById('btnPreviewSi').addEventListener('click', () => generateSi(false));

function populateFchkSelector() {
  const sel = document.getElementById('ppMolSelect');
  const fchks = (lastCampaign?.molecules || []).filter(m => m.has_fchk && m.fchk_path);
  if (!fchks.length) {
    sel.innerHTML = '<option value="">当前目录暂无 .fchk（可先点击上方「一键批量 formchk」）</option>';
    return;
  }
  sel.innerHTML = fchks.map(m => '<option value="' + esc(m.fchk_path) + '">' + esc(m.stem) + '</option>').join('');
}

document.getElementById('btnBatchFormchk').addEventListener('click', async () => {
  const folder = document.getElementById('campFolder').value.trim();
  if (!folder) { showToast('请先选择计算目录'); return; }
  const st = document.getElementById('batchFormchkStatus');
  st.textContent = '正在扫描并批量转换 .chk → .fchk ...';
  const r = await apiPost('/api/postprocess/batch-formchk', { folderPath: folder, recursive: document.getElementById('campRecursive').checked });
  if (!r.ok) { st.innerHTML = '<span style="color:var(--qc-err)">' + esc(r.error) + '</span>'; return; }
  st.innerHTML = '<span class="pill ok">扫描 ' + r.totalChk + ' 个 .chk · 新转 ' + r.convertedCount + ' · 跳过 ' + r.skippedCount + ' · 失败 ' + r.failedCount + '</span>';
  if (r.convertedCount > 0) scanCampaign();
});

document.getElementById('btnRunPpLive').addEventListener('click', async () => {
  const fp = document.getElementById('ppMolSelect').value;
  if (!fp) { showToast('当前目录没有可用的 .fchk 文件'); return; }
  const out = document.getElementById('ppOutput');
  out.innerHTML = '<span class="muted">正在安全执行 Multiwfn 定量提取...</span>';
  const r = await apiPost('/api/postprocess/run', { filePath: fp, kind: document.getElementById('ppKind').value, grid: 'medium' });
  if (!r.ok) { out.innerHTML = '<div class="finding critical">' + esc(r.error) + '</div>'; return; }
  const cards = Object.entries(r.metrics || {}).map(([k, v]) => '<div class="kpi"><div class="kpi-label">' + esc(k) + '</div><div class="kpi-val">' + esc(v) + '</div></div>').join('');
  out.innerHTML = '<div class="row" style="margin-bottom:8px;"><span class="pill ok">完成 (' + r.elapsedSec + 's)</span>' +
    '<button class="btn sm" type="button" data-open-app="explorer" data-target-path="' + esc(r.outDir) + '">打开产物目录</button>' +
    copyBtnHtml(r.stdoutTail || '', '复制日志') + '</div>' +
    (cards ? '<div class="grid-5" style="margin-bottom:8px;">' + cards + '</div>' : '') +
    '<pre>' + esc(r.stdoutTail || '') + '</pre>';
});

// ================= TAB 4: OPEN-SOURCE & PRO SCIENTIFIC ECOSYSTEM HUB =================
function syncDetectedGuiApps() {
  detectedGuiApps = {};
  for (const it of ecoItems) {
    if (it.found && it.kind === 'gui') detectedGuiApps[it.id] = it.path;
  }
}

function renderEcoHub() {
  const listEl = document.getElementById('ecoList');
  const items = ecoItems.filter(it => {
    if (ecoFilter === 'installed') return it.found;
    if (ecoFilter === 'missing') return !it.found;
    if (['visualizer', 'qc_engine', 'md_prep', 'plotting'].includes(ecoFilter)) return it.category === ecoFilter;
    return true;
  });
  if (!items.length) {
    listEl.innerHTML = '<div class="muted">该分类下暂无条目。</div>';
    return;
  }
  listEl.innerHTML = items.map(it => {
    const kindBadge = '<span class="pill ' + (it.kind === 'gui' ? 'info' : 'muted-pill') + '">' + it.kind.toUpperCase() + '</span>';
    const licBadge = '<span class="pill muted-pill">' + esc(it.license) + '</span>';
    const statusBadge = '<span class="pill ' + (it.found ? 'ok' : 'warn') + '">' + (it.found ? ('READY · ' + esc(it.source)) : '未安装') + '</span>';

    const btns = [];
    if (it.found) {
      if (it.kind === 'gui') {
        btns.push('<button class="btn sm primary" type="button" data-open-app="' + esc(it.id) + '">启动 GUI</button>');
      }
      if (it.path) {
        btns.push('<button class="btn sm" type="button" data-open-app="explorer" data-target-path="' + esc(it.path) + '">定位</button>');
      }
      btns.push('<button class="btn sm" type="button" data-bind-app="' + esc(it.id) + '">改路径</button>');
    } else {
      if (it.installCmd) btns.push(copyBtnHtml(it.installCmd, '复制安装命令'));
      if (it.homepage) btns.push('<button class="btn sm" type="button" data-open-url="' + esc(it.homepage) + '">官网/GitHub</button>');
      btns.push('<button class="btn sm" type="button" data-bind-app="' + esc(it.id) + '">指定路径</button>');
    }

    const subPath = it.found
      ? '<div class="eco-path">' + esc(it.path) + '</div>'
      : (it.installCmd ? '<div class="eco-path">安装参考: ' + esc(it.installCmd) + '</div>' : '');

    return '<div class="eco-row">' +
      '<div class="eco-info">' +
        '<div class="eco-title"><strong>' + esc(it.name) + '</strong>' + kindBadge + licBadge + '</div>' +
        '<div class="muted">' + esc(it.desc) + '</div>' +
        subPath +
      '</div>' +
      '<div class="eco-actions">' + statusBadge + '<div class="eco-btn-row">' + btns.join('') + '</div></div>' +
    '</div>';
  }).join('');
}

async function loadDoctor() {
  const sumEl = document.getElementById('doctorSummary');
  const res = await apiPost('/api/doctor', {});
  if (!res.ok) { sumEl.textContent = 'Doctor Error: ' + res.error; return; }
  const rep = res.report || {};
  const gate2 = rep.security_gates?.layer_2_host_execution_gate || {};
  const pill = document.getElementById('execGatePill');
  pill.textContent = gate2.GAUSSIAN_ALLOW_REAL_EXECUTION ? 'G16 EXEC ARMED' : 'SAFE GATE';
  pill.className = 'pill ' + (gate2.GAUSSIAN_ALLOW_REAL_EXECUTION ? 'warn' : 'ok');

  ecoItems = rep.ecosystem || [];
  syncDetectedGuiApps();
  const foundCnt = ecoItems.filter(x => x.found).length;
  const plat = rep.platform || {};
  sumEl.textContent = (plat.system || '') + ' ' + (plat.machine || '') + ' · Python ' + (plat.python_version || '') +
    ' · 已就绪 ' + foundCnt + ' / ' + ecoItems.length + ' 款科研软件 · 持久化配置: ' + (rep.overrideFile || '~/.gaussian-dsh/apps.json');

  renderEcoHub();

  const pkgs = rep.python_packages || {};
  document.getElementById('doctorPkgs').innerHTML = '<div class="muted" style="margin-bottom:5px;">Python 科研依赖:</div><div class="row">' +
    Object.entries(pkgs).map(([k, v]) => '<span class="pill ' + (v?.installed ? 'ok' : 'warn') + '">' + esc(k) + (v?.version && v.version !== 'installed' ? ' ' + esc(v.version) : '') + '</span>').join('') + '</div>';

  const checks = (rep.checks || []).filter(c => c.status !== 'pass' || c.remediation_cmd);
  document.getElementById('doctorFixes').innerHTML = checks.length ? checks.map(c =>
    '<div class="finding warning"><div class="row-between"><strong>' + esc(c.summary) + '</strong>' +
    (c.remediation_cmd ? copyBtnHtml(c.remediation_cmd, '复制修复命令') : '') + '</div>' +
    (c.remediation_cmd ? '<div class="eco-path">' + esc(c.remediation_cmd) + '</div>' : '') + '</div>'
  ).join('') : '';

  if (lastCampaign) renderPipelineTable();
}

document.getElementById('btnRunDoctor').addEventListener('click', loadDoctor);
document.getElementById('btnLoadAudit').addEventListener('click', async () => {
  const res = await apiPost('/api/audit/list', { limit: 20 });
  document.getElementById('auditLogBox').innerHTML = res.entries?.length
    ? '<pre>' + esc(JSON.stringify(res.entries, null, 2)) + '</pre>'
    : '<span class="muted">暂无审计记录 (' + esc(res.path || '') + ') · 审计链校验: ' + (res.chain_valid ? 'VALID' : 'CHECK') + '</span>';
});

const I18N = {
  zh: { pickFolder: '选择目录...', scanBtn: '扫描', tabPipeline: '课题流水线', tabAudit: '审稿审计与自愈', tabSi: 'SI 打包与后处理', tabHub: '科研软件聚合中心' },
  en: { pickFolder: 'Select Folder...', scanBtn: 'Scan', tabPipeline: 'Pipeline Matrix', tabAudit: 'Audit & Heal', tabSi: 'SI & Batch', tabHub: 'Software Hub' }
};
document.getElementById('btnLang').addEventListener('click', () => {
  lang = lang === 'zh' ? 'en' : 'zh';
  const d = I18N[lang];
  document.querySelectorAll('[data-i18n]').forEach(el => { if (d[el.dataset.i18n]) el.textContent = d[el.dataset.i18n]; });
});

loadDoctor().then(initProjects);
</script>
</body>
</html>`;
}
