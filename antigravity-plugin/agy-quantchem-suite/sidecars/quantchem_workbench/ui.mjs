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
    --qc-surface: #151e32;
    --qc-surface-2: #1c2840;
    --qc-border: #2b3b59;
    --qc-text: #f1f5f9;
    --qc-subtext: #94a3b8;
    --qc-accent: #38bdf8;
    --qc-accent-2: #818cf8;
    --qc-ok: #34d399;
    --qc-warn: #fbbf24;
    --qc-err: #f87171;
    --qc-code-bg: #070d19;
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
  .app { padding: 14px 16px 30px; max-width: 1080px; margin: 0 auto; }
  .header {
    display: flex; align-items: center; justify-content: space-between;
    gap: 10px; margin-bottom: 10px; flex-wrap: wrap;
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
  .tabs {
    display: flex; gap: 4px; border-bottom: 1px solid var(--qc-border);
    margin-bottom: 12px; overflow-x: auto; padding-bottom: 2px;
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
  .card h2 {
    margin: 0 0 8px; font-size: 13.5px; font-weight: 700;
    display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
  }
  .muted { color: var(--qc-subtext); font-size: 12px; }
  .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; }
  .grid-3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
  .grid-6 { display: grid; grid-template-columns: repeat(auto-fit, minmax(105px, 1fr)); gap: 8px; }
  .kpi {
    background: var(--qc-surface-2); border: 1px solid var(--qc-border);
    border-radius: 8px; padding: 8px 10px;
  }
  .kpi-label { font-size: 11px; color: var(--qc-subtext); margin-bottom: 2px; }
  .kpi-val { font-size: 14px; font-weight: 700; word-break: break-word; }
  label { display: block; font-size: 11.5px; color: var(--qc-subtext); margin-bottom: 4px; font-weight: 600; }
  input[type="text"], input[type="number"], select, textarea {
    width: 100%; background: var(--qc-surface-2); color: var(--qc-text);
    border: 1px solid var(--qc-border); border-radius: 7px; padding: 7px 9px;
    font-size: 12.5px; font-family: inherit;
  }
  textarea { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; min-height: 76px; resize: vertical; }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    background: var(--qc-surface-2); color: var(--qc-text);
    border: 1px solid var(--qc-border); border-radius: 7px; padding: 6px 10px;
    font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap;
  }
  .btn.sm { padding: 3px 7px; font-size: 11px; }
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
    font-size: 11.5px; line-height: 1.45; max-height: 280px;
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
    box-shadow: 0 8px 24px rgba(0,0,0,0.45);
  }
  .diag-box {
    border-left: 3px solid var(--qc-warn); background: rgba(245,158,11,0.09);
    padding: 8px 10px; border-radius: 6px; margin-top: 8px;
  }
  .diag-box.err { border-left-color: var(--qc-err); background: rgba(239,68,68,0.10); }
  .table-wrap { overflow-x: auto; margin-top: 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border-bottom: 1px solid var(--qc-border); padding: 6px 7px; text-align: left; white-space: nowrap; }
  th { color: var(--qc-subtext); font-weight: 600; background: var(--qc-surface-2); position: sticky; top: 0; }
  tr:hover td { background: rgba(56,189,248,0.06); }
  .chart-wrap {
    width: 100%; overflow-x: auto; background: var(--qc-surface-2);
    border: 1px solid var(--qc-border); border-radius: 8px; padding: 8px; margin-top: 8px;
  }
  canvas#molCanvas {
    width: 100%; height: 280px; display: block;
    background: radial-gradient(circle at 50% 45%, #162238 0%, #090f1d 100%);
    border-radius: 8px; border: 1px solid var(--qc-border); cursor: grab;
  }
  canvas#molCanvas:active { cursor: grabbing; }
  .gallery { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-top: 8px; }
  .gallery-item {
    background: var(--qc-surface-2); border: 1px solid var(--qc-border);
    border-radius: 8px; padding: 6px; text-align: center;
  }
  .gallery-item img { max-width: 100%; max-height: 200px; border-radius: 5px; display: block; margin: 0 auto 4px; }
  details { border: 1px solid var(--qc-border); border-radius: 8px; padding: 8px 10px; background: var(--qc-surface-2); margin-bottom: 8px; }
  summary { cursor: pointer; font-weight: 600; font-size: 12.5px; }
</style>
</head>
<body>
<div class="app">
  <div class="header">
    <div class="brand">
      <h1>QuantChem Suite</h1>
      <span class="pill">v${SUITE_VERSION}</span>
      <span id="execGatePill" class="pill ok">SAFE COMPUTE GATE</span>
    </div>
    <div class="row">
      <button class="btn" id="btnLang">EN / 中文</button>
    </div>
  </div>

  <div class="tabs">
    <button class="tab active" data-tab="campaign" data-i18n="tabCampaign">分子批量看板</button>
    <button class="tab" data-tab="inspect" data-i18n="tabInspect">3D 结构与收敛曲线</button>
    <button class="tab" data-tab="pp" data-i18n="tabPp">一键实跑 Multiwfn/VMD</button>
    <button class="tab" data-tab="tools" data-i18n="tabTools">GJF 构建 · 体检 · 审计</button>
  </div>

  <!-- TAB 1: CAMPAIGN BATCH DASHBOARD (NEW HOME!) -->
  <div class="panel active" id="panel-campaign">
    <div class="card">
      <h2>
        <span data-i18n="campTitle">计算目录批量扫描 &amp; 多分子对比总表</span>
        <span class="muted">支持 .log / .out / .chk / .fchk / .png 自动关联</span>
      </h2>
      <div class="row">
        <input type="text" id="campFolder" placeholder="输入计算结果目录路径（如你的 Gaussian Log 目录）" style="flex:1; min-width:220px;" />
        <label style="display:inline-flex;align-items:center;gap:4px;margin:0;cursor:pointer;">
          <input type="checkbox" id="campRecursive" checked /> 含子目录
        </label>
        <button class="btn primary" id="btnScanCampaign" data-i18n="scanBtn">扫描目录</button>
      </div>
      <div id="campStatus" class="muted" style="margin-top:8px;">输入任意包含 Gaussian .log / .out 的目录并点击「扫描目录」，1 秒汇总所有分子的 HOMO/LUMO/能隙/偶极/虚频并绘制能级对齐图。</div>

      <div id="campKpis" class="grid-6" style="margin-top:10px; display:none;"></div>

      <div id="campExportBar" class="row" style="margin-top:10px; display:none;">
        <button class="btn primary" id="btnCopyCsv">复制 CSV (Excel/Origin)</button>
        <button class="btn" id="btnCopyMd">复制 Markdown 论文表</button>
        <button class="btn" id="btnSaveCsv">保存 campaign_summary.csv</button>
        <button class="btn" id="btnCopyFailed">复制报错分子清单</button>
        <input type="text" id="campFilter" placeholder="筛选分子名 / 方法..." style="width:160px;margin-left:auto;" />
        <label style="display:inline-flex;align-items:center;gap:4px;margin:0;cursor:pointer;">
          <input type="checkbox" id="campOnlyIssues" /> 仅看异常
        </label>
      </div>
    </div>

    <div class="card" id="campEnergyCard" style="display:none;">
      <h2>
        <span>HOMO / LUMO 能级对齐对比图 (eV)</span>
        <label style="display:inline-flex;align-items:center;gap:4px;margin:0;cursor:pointer;font-weight:500;">
          <input type="checkbox" id="campOpvWindow" checked /> 聚焦有机光电区间 (-7.5 ~ -1.5 eV)
        </label>
      </h2>
      <div class="muted">点击任意分子柱条可直接打开该分子的 3D 结构与收敛曲线。</div>
      <div class="chart-wrap" id="campEnergySvg"></div>
    </div>

    <div class="card" id="campTableCard" style="display:none;">
      <h2>
        <span>多分子性质对比明细表</span>
        <span id="campTableCount" class="muted"></span>
      </h2>
      <div class="table-wrap" id="campTableWrap"></div>
    </div>
  </div>

  <!-- TAB 2: 3D STRUCTURE + CONVERGENCE CURVE + GALLERY -->
  <div class="panel" id="panel-inspect">
    <div class="card">
      <h2><span>单分子深度检视：交互式 3D 结构 · Opt 收敛曲线 · 渲染图廊</span></h2>
      <div class="row">
        <input type="text" id="inspPath" placeholder="本地 .log / .out / .gjf / .xyz 路径（也可从 Tab 1 表格一键跳转）" style="flex:1; min-width:220px;" />
        <button class="btn primary" id="btnInspectMol">解析并渲染 3D</button>
      </div>
      <div id="inspMeta" class="muted" style="margin-top:6px;"></div>

      <div class="grid-2" style="margin-top:10px;">
        <div>
          <div class="row-between" style="margin-bottom:6px;">
            <strong id="mol3dTitle">3D 分子结构 (鼠标拖拽旋转 / 滚轮缩放)</strong>
            <div class="row">
              <label style="display:inline-flex;align-items:center;gap:3px;margin:0;cursor:pointer;">
                <input type="checkbox" id="chkShowH" /> 显示 H
              </label>
              <label style="display:inline-flex;align-items:center;gap:3px;margin:0;cursor:pointer;">
                <input type="checkbox" id="chkShowDipole" checked /> 偶极箭头
              </label>
              <button class="btn sm" id="btnReset3d">复位</button>
            </div>
          </div>
          <canvas id="molCanvas" width="480" height="280"></canvas>
        </div>
        <div>
          <div class="row-between" style="margin-bottom:6px;">
            <strong>几何优化收敛轨迹 (ΔE kcal/mol vs Step)</strong>
            <span id="optStepsBadge" class="pill">-</span>
          </div>
          <div class="chart-wrap" id="optCurveSvg" style="min-height:280px;display:flex;align-items:center;justify-content:center;margin-top:0;">
            <span class="muted">加载 .log / .out 后自动绘制优化收敛曲线</span>
          </div>
        </div>
      </div>

      <div id="inspKpis" class="grid-6" style="margin-top:10px;"></div>
      <div id="inspDiagnoses"></div>
      <div id="inspGalleryWrap" style="margin-top:10px; display:none;">
        <strong>同目录已渲染图廊</strong>
        <div class="gallery" id="inspGallery"></div>
      </div>
    </div>
  </div>

  <!-- TAB 3: LIVE MULTIWFN / VMD POST-PROCESSING -->
  <div class="panel" id="panel-pp">
    <div class="card">
      <h2>
        <span>一键真机后处理（formchk + Multiwfn 3.8 + VMD 无头渲染）</span>
        <span id="ppGuardBadge" class="pill ok">16M GUARD ACTIVE</span>
      </h2>
      <div class="row" style="margin-bottom:8px;">
        <input type="text" id="ppChkPath" placeholder="如需先把 .chk 转 .fchk，在此输入 .chk 路径" style="flex:1; min-width:200px;" />
        <button class="btn" id="btnRunFormchk">一键 formchk (.chk → .fchk)</button>
      </div>
      <div class="row" style="margin-bottom:10px;">
        <input type="text" id="ppWfPath" placeholder="输入波函数文件路径 (.fchk / .fch / .wfn / .molden)" style="flex:1; min-width:220px;" />
      </div>

      <div class="grid-3">
        <div>
          <label>后处理分析类型</label>
          <select id="ppKind">
            <option value="mo_levels">MO 轨道能级总览 (秒出)</option>
            <option value="mpp">MPP / SDP 分子平面性 (秒出)</option>
            <option value="esp">ESP 静电势表面 (BWR + 极值)</option>
            <option value="orbitals">HOMO / LUMO 前线轨道</option>
            <option value="rdg">RDG / NCI 弱相互作用</option>
          </select>
        </div>
        <div>
          <label>网格质量预设</label>
          <select id="ppGrid">
            <option value="coarse">Coarse (~0.5M pts, 极速)</option>
            <option value="medium" selected>Medium (~3.4M pts, 推荐)</option>
            <option value="fine">Fine (~13.8M pts, 论文级 &lt;16M)</option>
          </select>
        </div>
        <div>
          <label>轨道序号 / 自定义格点 (可选)</label>
          <div class="row" style="flex-wrap:nowrap;">
            <input type="text" id="ppMo" value="h" placeholder="h / l" style="width:40%" />
            <input type="text" id="ppCustomGrid" placeholder="如 300,300,300" style="width:60%" />
          </div>
        </div>
      </div>

      <div class="row" style="margin-top:10px;">
        <button class="btn primary" id="btnRunPpLive">真机一键执行 Multiwfn (+ VMD)</button>
        <button class="btn" id="btnGenPp">仅生成脚本预览 (Dry-Run)</button>
        <label style="display:inline-flex;align-items:center;gap:4px;margin:0;cursor:pointer;">
          <input type="checkbox" id="ppRenderVmd" checked /> 自动调用 VMD 无头出图
        </label>
      </div>
      <div id="ppOutput" style="margin-top:10px;"></div>
    </div>
  </div>

  <!-- TAB 4: GJF BUILDER, DOCTOR & AUDIT (COMPACT UTILITIES) -->
  <div class="panel" id="panel-tools">
    <div class="card">
      <h2>
        <span>SMILES / XYZ → Gaussian 16 输入构建与校验</span>
        <div class="row">
          <button class="btn sm" id="btnSampleH2O">示例: H2O</button>
          <button class="btn sm" id="btnSampleAnth">示例: 蒽 TD-DFT</button>
        </div>
      </h2>
      <div class="grid-3">
        <div><label>任务名</label><input type="text" id="gjfJobName" value="molecule_opt" /></div>
        <div>
          <label>任务类型</label>
          <select id="gjfJobType">
            <option value="opt+freq">Opt + Freq</option>
            <option value="sp">SP (单点能)</option>
            <option value="td">TD-DFT (+ IOp 9/40=4)</option>
            <option value="ts">TS (过渡态 Berny)</option>
            <option value="s1_opt">S1 Opt</option>
            <option value="irc">IRC</option>
            <option value="nmr">NMR (GIAO)</option>
          </select>
        </div>
        <div>
          <label>泛函 / 基组</label>
          <div class="row" style="flex-wrap:nowrap;">
            <select id="gjfMethod" style="width:50%"><option>B3LYP</option><option>wB97XD</option><option>CAM-B3LYP</option><option>M062X</option><option>PBE0</option></select>
            <select id="gjfBasis" style="width:50%"><option>6-31G(d,p)</option><option>def2-SVP</option><option>def2-TZVP</option><option>6-311+G(d,p)</option><option>lanl2dz</option></select>
          </div>
        </div>
        <div>
          <label>色散 / 溶剂</label>
          <div class="row" style="flex-wrap:nowrap;">
            <select id="gjfDisp" style="width:45%"><option value="gd3bj">GD3BJ</option><option value="gd3">GD3</option><option value="none">None</option></select>
            <select id="gjfSolvent" style="width:55%"><option value="none:">Gas</option><option value="smd:chloroform">SMD CHCl3</option><option value="smd:chlorobenzene">SMD CB</option><option value="pcm:water">PCM H2O</option></select>
          </div>
        </div>
        <div>
          <label>Charge / Mult / %nproc / %mem</label>
          <div class="row" style="flex-wrap:nowrap;">
            <input type="number" id="gjfCharge" value="0" style="width:22%" />
            <input type="number" id="gjfMult" value="1" min="1" style="width:22%" />
            <input type="number" id="gjfNproc" value="8" min="1" style="width:24%" />
            <input type="text" id="gjfMem" value="8GB" style="width:32%" />
          </div>
        </div>
        <div><label>SMILES (留空用下方 XYZ)</label><input type="text" id="gjfSmiles" placeholder="如 c1ccc2cc3ccccc3cc2c1" /></div>
      </div>
      <div style="margin-top:8px;"><textarea id="gjfXyz" placeholder="可选 XYZ 坐标 (Element X Y Z)"></textarea></div>
      <div class="row" style="margin-top:8px;">
        <button class="btn primary" id="btnGenGjf">生成并校验 .gjf</button>
        <button class="btn" id="btnCopyGjf">复制 .gjf</button>
        <input type="text" id="gjfSavePath" placeholder="保存路径 (.gjf)" style="flex:1;min-width:180px;" />
        <button class="btn" id="btnSaveGjf">写入文件</button>
      </div>
      <div id="gjfStatus" style="margin-top:8px;"></div>
      <pre id="gjfPreview" style="display:none;"></pre>
    </div>

    <details id="doctorDetails">
      <summary>环境体检雷达 (Gaussian / Multiwfn / VMD / RDKit / 伴生引擎)</summary>
      <div class="row-between" style="margin:8px 0;">
        <span class="muted" id="doctorSummary">展开查看或点击重新体检</span>
        <button class="btn sm primary" id="btnRunDoctor">重新体检</button>
      </div>
      <div id="doctorTools"></div>
      <div id="doctorCompanions" style="margin-top:8px;"></div>
      <div id="doctorFixes" style="margin-top:8px;"></div>
    </details>

    <details>
      <summary>关键词速查 · BSE 基组库 · 安全审计账本</summary>
      <div class="row" style="margin-top:8px;">
        <input type="text" id="kwQuery" placeholder="搜关键词/报错 如 l502 / l301 / gd3bj" style="flex:1;" />
        <button class="btn sm primary" id="btnKwSearch">查关键词</button>
        <input type="text" id="bseQuery" placeholder="搜基组 如 def2 / sdd" style="flex:1;" />
        <button class="btn sm" id="btnBseSearch">查基组</button>
        <button class="btn sm" id="btnLoadAudit">看审计</button>
      </div>
      <div id="refResults" style="margin-top:8px;"></div>
    </details>
  </div>
</div>

<div class="toast" id="toast"></div>

<script>
// === Safe Copy Registry (Zero inline onclick string-escaping bugs!) ===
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
let lastCampaign = null;
let lastGjfText = '';
let molState = { atoms: [], bonds: [], dipole: null, rx: 0.35, ry: 0.55, zoom: 1.0, dragging: false, lx: 0, ly: 0 };

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => { t.style.display = 'none'; }, 2400);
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
    showToast(lang === 'zh' ? '复制失败: ' + (res.error || 'unknown') : 'Copy failed');
  }
}

// Single delegated click handler for all dynamic copy & action buttons
document.addEventListener('click', ev => {
  const copyEl = ev.target.closest('[data-copy-id]');
  if (copyEl) {
    const idx = Number(copyEl.dataset.copyId);
    if (Number.isInteger(idx) && idx >= 0 && idx < copyRegistry.length) {
      copyText(copyRegistry[idx]);
    }
    return;
  }
  const inspectEl = ev.target.closest('[data-inspect-path]');
  if (inspectEl) {
    openMoleculeInspector(inspectEl.dataset.inspectPath);
    return;
  }
  const formchkEl = ev.target.closest('[data-formchk-path]');
  if (formchkEl) {
    runFormchkQuick(formchkEl.dataset.formchkPath);
    return;
  }
  const ppEl = ev.target.closest('[data-pp-path]');
  if (ppEl) {
    document.getElementById('ppWfPath').value = ppEl.dataset.ppPath;
    switchTab('pp');
  }
});

function switchTab(tabId) {
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + tabId));
}

document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

const I18N = {
  zh: { tabCampaign: '分子批量看板', tabInspect: '3D 结构与收敛曲线', tabPp: '一键实跑 Multiwfn/VMD', tabTools: 'GJF 构建 · 体检 · 审计', campTitle: '计算目录批量扫描 & 多分子对比总表', scanBtn: '扫描目录' },
  en: { tabCampaign: 'Campaign Board', tabInspect: '3D & Convergence', tabPp: 'Run Multiwfn/VMD', tabTools: 'GJF · Doctor · Audit', campTitle: 'Batch Folder Scanner & Multi-Molecule Comparison', scanBtn: 'Scan Folder' }
};
document.getElementById('btnLang').addEventListener('click', () => {
  lang = lang === 'zh' ? 'en' : 'zh';
  const d = I18N[lang];
  document.querySelectorAll('[data-i18n]').forEach(el => { if (d[el.dataset.i18n]) el.textContent = d[el.dataset.i18n]; });
});

// ================= TAB 1: CAMPAIGN DASHBOARD =================
try {
  const saved = localStorage.getItem('qc_last_folder');
  if (saved) document.getElementById('campFolder').value = saved;
} catch {}

async function scanCampaign() {
  const folder = document.getElementById('campFolder').value.trim();
  const statusEl = document.getElementById('campStatus');
  if (!folder) {
    statusEl.textContent = '请先输入包含 Gaussian .log / .out 的文件夹路径。';
    return;
  }
  try { localStorage.setItem('qc_last_folder', folder); } catch {}
  statusEl.textContent = '正在扫描并解析全部 Gaussian 输出文件...';
  const res = await apiPost('/api/campaign/scan', {
    folderPath: folder,
    recursive: document.getElementById('campRecursive').checked,
    maxFiles: 120,
  });
  if (!res.ok) {
    statusEl.innerHTML = '<div class="diag-box err">' + esc(res.error) + '</div>';
    return;
  }
  lastCampaign = res;
  const s = res.summary || {};
  statusEl.textContent = '已扫描 ' + esc(res.folder) + ' · 识别到 ' + s.total + ' 个 Gaussian 分子' +
    (res.skipped_non_gaussian ? ('（已自动跳过 ' + res.skipped_non_gaussian + ' 个非 Gaussian 日志）') : '');

  const kpis = document.getElementById('campKpis');
  kpis.style.display = 'grid';
  kpis.innerHTML = [
    ['总分子数', s.total, ''],
    ['正常收敛', s.normal, 'color:var(--qc-ok)'],
    ['报错待修', s.failed, s.failed ? 'color:var(--qc-err)' : ''],
    ['含虚频', s.imag_warning, s.imag_warning ? 'color:var(--qc-warn)' : ''],
    ['已有 .fchk', s.has_fchk, 'color:var(--qc-accent)'],
    ['缺 .fchk', s.missing_fchk, ''],
  ].map(([k, v, st]) => '<div class="kpi"><div class="kpi-label">' + k + '</div><div class="kpi-val" style="' + st + '">' + v + '</div></div>').join('');

  document.getElementById('campExportBar').style.display = 'flex';
  renderEnergyChart();
  renderCampaignTable();
}

document.getElementById('btnScanCampaign').addEventListener('click', scanCampaign);
document.getElementById('campFilter').addEventListener('input', renderCampaignTable);
document.getElementById('campOnlyIssues').addEventListener('change', renderCampaignTable);
document.getElementById('campOpvWindow').addEventListener('change', renderEnergyChart);

document.getElementById('btnCopyCsv').addEventListener('click', () => {
  if (lastCampaign?.csv_text) copyText(lastCampaign.csv_text);
});
document.getElementById('btnCopyMd').addEventListener('click', () => {
  if (lastCampaign?.markdown_table) copyText(lastCampaign.markdown_table);
});
document.getElementById('btnSaveCsv').addEventListener('click', async () => {
  if (!lastCampaign?.csv_text) return;
  const sep = lastCampaign.folder.includes('\\\\') ? '\\\\' : '/';
  const outPath = lastCampaign.folder.replace(/[/\\\\]+$/, '') + sep + 'campaign_summary.csv';
  const r = await apiPost('/api/campaign/save-csv', { outputPath: outPath, content: lastCampaign.csv_text });
  showToast(r.ok ? ('已导出: ' + r.savedPath) : ('导出失败: ' + r.error));
});
document.getElementById('btnCopyFailed').addEventListener('click', () => {
  if (!lastCampaign?.molecules) return;
  const bad = lastCampaign.molecules.filter(m => !m.normal_termination || m.imag_count > 0);
  if (!bad.length) { showToast('当前目录没有报错或虚频分子！'); return; }
  const text = '请帮我批量分析并修复以下 Gaussian 异常任务：\\n' + bad.map(m =>
    '- ' + m.stem + ' (' + m.log_path + '): ' + (m.normal_termination ? ('含 ' + m.imag_count + ' 个虚频') : (m.error_message || 'Abnormal termination'))
  ).join('\\n');
  copyText(text);
});

function renderEnergyChart() {
  const card = document.getElementById('campEnergyCard');
  const wrap = document.getElementById('campEnergySvg');
  if (!lastCampaign?.molecules) { card.style.display = 'none'; return; }
  const opvOnly = document.getElementById('campOpvWindow').checked;
  let items = lastCampaign.molecules.filter(m => m.homo_ev != null && m.lumo_ev != null);
  if (opvOnly) {
    const filtered = items.filter(m => m.homo_ev >= -8.0 && m.lumo_ev <= -1.0);
    if (filtered.length) items = filtered;
  }
  if (!items.length) { card.style.display = 'none'; return; }
  card.style.display = 'block';

  const colW = 76;
  const padL = 44, padR = 16, padT = 22, padB = 46;
  const h = 230;
  const plotH = h - padT - padB;
  const w = Math.max(520, padL + padR + items.length * colW);

  let yMax = Math.ceil(Math.max(...items.map(m => m.lumo_ev)) + 0.5);
  let yMin = Math.floor(Math.min(...items.map(m => m.homo_ev)) - 0.5);
  if (yMax <= yMin) { yMax = -1; yMin = -7; }
  const mapY = v => padT + ((yMax - v) / (yMax - yMin)) * plotH;

  let svg = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" xmlns="http://www.w3.org/2000/svg" style="display:block;">';
  const steps = 5;
  for (let i = 0; i <= steps; i++) {
    const v = yMin + (i / steps) * (yMax - yMin);
    const y = mapY(v).toFixed(1);
    svg += '<line x1="' + padL + '" y1="' + y + '" x2="' + (w - padR) + '" y2="' + y + '" stroke="rgba(148,163,184,0.22)" stroke-dasharray="3,3"/>';
    svg += '<text x="' + (padL - 6) + '" y="' + (Number(y) + 4) + '" fill="#94a3b8" font-size="10" text-anchor="end">' + v.toFixed(1) + '</text>';
  }

  items.forEach((m, idx) => {
    const cx = padL + idx * colW + colW / 2;
    const x0 = cx - 22;
    const yH = mapY(m.homo_ev);
    const yL = mapY(m.lumo_ev);
    const yMid = (yH + yL) / 2;
    svg += '<g style="cursor:pointer;" data-inspect-path="' + esc(m.log_path) + '">';
    svg += '<rect x="' + x0 + '" y="' + yL.toFixed(1) + '" width="44" height="' + Math.max(2, yH - yL).toFixed(1) + '" fill="rgba(56,189,248,0.13)" rx="3"/>';
    svg += '<line x1="' + x0 + '" y1="' + yL.toFixed(1) + '" x2="' + (x0 + 44) + '" y2="' + yL.toFixed(1) + '" stroke="#38bdf8" stroke-width="3.2" stroke-linecap="round"/>';
    svg += '<line x1="' + x0 + '" y1="' + yH.toFixed(1) + '" x2="' + (x0 + 44) + '" y2="' + yH.toFixed(1) + '" stroke="#34d399" stroke-width="3.2" stroke-linecap="round"/>';
    svg += '<text x="' + cx + '" y="' + (yL - 5).toFixed(1) + '" fill="#7dd3fc" font-size="9.5" text-anchor="middle">' + m.lumo_ev.toFixed(2) + '</text>';
    svg += '<text x="' + cx + '" y="' + (yH + 12).toFixed(1) + '" fill="#6ee7b7" font-size="9.5" text-anchor="middle">' + m.homo_ev.toFixed(2) + '</text>';
    svg += '<text x="' + cx + '" y="' + (yMid + 3).toFixed(1) + '" fill="#e2e8f0" font-size="9" text-anchor="middle">' + m.gap_ev.toFixed(2) + 'eV</text>';
    const label = m.stem.length > 10 ? m.stem.slice(0, 9) + '…' : m.stem;
    svg += '<text x="' + cx + '" y="' + (h - 14) + '" fill="#cbd5e1" font-size="10" text-anchor="middle">' + esc(label) + '</text>';
    svg += '</g>';
  });
  svg += '</svg>';
  wrap.innerHTML = svg;
}

function renderCampaignTable() {
  const card = document.getElementById('campTableCard');
  const wrap = document.getElementById('campTableWrap');
  if (!lastCampaign?.molecules) { card.style.display = 'none'; return; }
  card.style.display = 'block';
  const q = document.getElementById('campFilter').value.trim().toLowerCase();
  const onlyIssues = document.getElementById('campOnlyIssues').checked;

  const rows = lastCampaign.molecules.filter(m => {
    if (onlyIssues && m.normal_termination && m.imag_count === 0) return false;
    if (q && !(m.stem.toLowerCase().includes(q) || String(m.method || '').toLowerCase().includes(q) || String(m.basis || '').toLowerCase().includes(q))) return false;
    return true;
  });
  document.getElementById('campTableCount').textContent = '显示 ' + rows.length + ' / ' + lastCampaign.molecules.length;

  wrap.innerHTML = '<table><thead><tr>' +
    '<th>分子</th><th>状态</th><th>方法/基组</th><th>HOMO (eV)</th><th>LUMO (eV)</th><th>Gap</th><th>偶极 (D)</th><th>虚频</th><th>产物</th><th>操作</th>' +
    '</tr></thead><tbody>' +
    rows.map(m => {
      const st = !m.normal_termination
        ? '<span class="pill err">ERR</span>'
        : (m.imag_count > 0 ? '<span class="pill warn">IMAG ' + m.imag_count + '</span>' : '<span class="pill ok">OK</span>');
      const mb = [m.method, m.basis].filter(Boolean).join('/') || '-';
      const assets = [
        m.has_fchk ? '<span class="pill ok">fchk</span>' : '',
        m.has_chk && !m.has_fchk ? '<span class="pill warn">chk</span>' : '',
        m.images?.length ? '<span class="pill">' + m.images.length + ' 图</span>' : '',
      ].filter(Boolean).join(' ') || '<span class="muted">仅 log</span>';
      const actions = '<button class="btn sm primary" data-inspect-path="' + esc(m.log_path) + '">3D/曲线</button> ' +
        (m.has_chk && !m.has_fchk ? '<button class="btn sm" data-formchk-path="' + esc(m.chk_path) + '">转fchk</button> ' : '') +
        (m.has_fchk ? '<button class="btn sm" data-pp-path="' + esc(m.fchk_path) + '">后处理</button>' : '');
      return '<tr>' +
        '<td><strong>' + esc(m.stem) + '</strong></td>' +
        '<td>' + st + '</td>' +
        '<td class="muted">' + esc(mb) + '</td>' +
        '<td>' + (m.homo_ev != null ? m.homo_ev.toFixed(3) : '-') + '</td>' +
        '<td>' + (m.lumo_ev != null ? m.lumo_ev.toFixed(3) : '-') + '</td>' +
        '<td>' + (m.gap_ev != null ? m.gap_ev.toFixed(3) : '-') + '</td>' +
        '<td>' + (m.dipole_debye != null ? m.dipole_debye.toFixed(3) : '-') + '</td>' +
        '<td>' + m.imag_count + '</td>' +
        '<td>' + assets + '</td>' +
        '<td>' + actions + '</td></tr>';
    }).join('') + '</tbody></table>';
}

// ================= TAB 2: 3D VIEWER + OPT CONVERGENCE + GALLERY =================
const CPK = {
  C: ['#64748b', 6.5], H: ['#f8fafc', 3.6], N: ['#3b82f6', 6.2], O: ['#ef4444', 6.0],
  S: ['#eab308', 7.4], F: ['#22d3ee', 5.8], Cl: ['#22c55e', 7.2], Br: ['#b91c1c', 7.8],
  I: ['#a855f7', 8.4], P: ['#f97316', 7.2], B: ['#f472b6', 6.4], Si: ['#94a3b8', 7.6],
};

function draw3DMolecule() {
  const canvas = document.getElementById('molCanvas');
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const atoms = molState.atoms || [];
  if (!atoms.length) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('无三维坐标（请选择 .log / .out / .gjf / .xyz 文件）', W / 2, H / 2);
    return;
  }
  const showH = document.getElementById('chkShowH').checked;
  const showDip = document.getElementById('chkShowDipole').checked;

  // Center coordinates
  let cx = 0, cy = 0, cz = 0;
  for (const a of atoms) { cx += a.x; cy += a.y; cz += a.z; }
  cx /= atoms.length; cy /= atoms.length; cz /= atoms.length;

  let maxR = 1;
  const centered = atoms.map(a => {
    const x = a.x - cx, y = a.y - cy, z = a.z - cz;
    const r = Math.hypot(x, y, z);
    if (r > maxR) maxR = r;
    return { element: a.element, x, y, z };
  });

  const cosX = Math.cos(molState.rx), sinX = Math.sin(molState.rx);
  const cosY = Math.cos(molState.ry), sinY = Math.sin(molState.ry);
  const scale = (Math.min(W, H) * 0.41 / maxR) * molState.zoom;

  const proj = centered.map((a, idx) => {
    const x1 = a.x * cosY + a.z * sinY;
    const z1 = -a.x * sinY + a.z * cosY;
    const y2 = a.y * cosX - z1 * sinX;
    const z2 = a.y * sinX + z1 * cosX;
    const persp = 1 + z2 / (maxR * 4.5);
    return {
      idx, element: a.element,
      sx: W / 2 + x1 * scale * persp,
      sy: H / 2 - y2 * scale * persp,
      z: z2,
      persp,
    };
  });

  // Draw bonds first (sorted back-to-front)
  const bonds = (molState.bonds || []).filter(([i, j]) => showH || (atoms[i].element !== 'H' && atoms[j].element !== 'H'));
  bonds.sort((b1, b2) => (proj[b1[0]].z + proj[b1[1]].z) - (proj[b2[0]].z + proj[b2[1]].z));
  ctx.lineWidth = 2.0;
  for (const [i, j] of bonds) {
    const p1 = proj[i], p2 = proj[j];
    const alpha = Math.max(0.28, Math.min(0.92, 0.62 + ((p1.z + p2.z) / (4 * maxR))));
    ctx.strokeStyle = 'rgba(148,163,184,' + alpha.toFixed(2) + ')';
    ctx.beginPath();
    ctx.moveTo(p1.sx, p1.sy);
    ctx.lineTo(p2.sx, p2.sy);
    ctx.stroke();
  }

  // Draw atoms sorted back-to-front
  const drawAtoms = proj.filter(p => showH || p.element !== 'H').sort((a, b) => a.z - b.z);
  for (const p of drawAtoms) {
    const [col, baseR] = CPK[p.element] || ['#38bdf8', 6.0];
    const r = Math.max(2.2, baseR * Math.min(1.3, molState.zoom * 0.85) * p.persp);
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = 'rgba(15,23,42,0.75)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  // Optional dipole arrow
  if (showDip && molState.dipole && molState.dipole.tot > 0.05) {
    const d = molState.dipole;
    const norm = Math.hypot(d.x, d.y, d.z) || 1;
    const len = maxR * 0.65;
    const dx = (d.x / norm) * len, dy = (d.y / norm) * len, dz = (d.z / norm) * len;
    const x1 = dx * cosY + dz * sinY;
    const z1 = -dx * sinY + dz * cosY;
    const y2 = dy * cosX - z1 * sinX;
    const ex = W / 2 + x1 * scale, ey = H / 2 - y2 * scale;
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W / 2, H / 2);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(ex, ey, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('μ=' + d.tot.toFixed(2) + 'D', ex + 8, ey - 4);
  }
}

const molCanvas = document.getElementById('molCanvas');
molCanvas.addEventListener('mousedown', e => { molState.dragging = true; molState.lx = e.clientX; molState.ly = e.clientY; });
window.addEventListener('mouseup', () => { molState.dragging = false; });
window.addEventListener('mousemove', e => {
  if (!molState.dragging) return;
  molState.ry += (e.clientX - molState.lx) * 0.012;
  molState.rx += (e.clientY - molState.ly) * 0.012;
  molState.lx = e.clientX; molState.ly = e.clientY;
  draw3DMolecule();
});
molCanvas.addEventListener('wheel', e => {
  e.preventDefault();
  molState.zoom = Math.max(0.35, Math.min(3.5, molState.zoom * (e.deltaY < 0 ? 1.12 : 0.9)));
  draw3DMolecule();
}, { passive: false });
document.getElementById('chkShowH').addEventListener('change', draw3DMolecule);
document.getElementById('chkShowDipole').addEventListener('change', draw3DMolecule);
document.getElementById('btnReset3d').addEventListener('click', () => { molState.rx = 0.35; molState.ry = 0.55; molState.zoom = 1.0; draw3DMolecule(); });

function renderOptCurve(steps) {
  const wrap = document.getElementById('optCurveSvg');
  const badge = document.getElementById('optStepsBadge');
  if (!steps || !steps.length) {
    badge.textContent = '0 steps';
    wrap.innerHTML = '<span class="muted">该文件不含多步 SCF/优化能量轨迹</span>';
    return;
  }
  badge.textContent = steps.length + ' steps';
  const w = 440, h = 250, padL = 48, padR = 18, padT = 18, padB = 32;
  const maxE = Math.max(0.1, ...steps.map(s => s.rel_kcal));
  const mapX = i => padL + (steps.length === 1 ? (w - padL - padR) / 2 : (i / (steps.length - 1)) * (w - padL - padR));
  const mapY = e => padT + (1 - e / maxE) * (h - padT - padB);

  const pts = steps.map((s, i) => mapX(i).toFixed(1) + ',' + mapY(s.rel_kcal).toFixed(1)).join(' ');
  let svg = '<svg width="100%" viewBox="0 0 ' + w + ' ' + h + '" xmlns="http://www.w3.org/2000/svg">';
  for (let k = 0; k <= 4; k++) {
    const val = (maxE * k) / 4;
    const y = mapY(val).toFixed(1);
    svg += '<line x1="' + padL + '" y1="' + y + '" x2="' + (w - padR) + '" y2="' + y + '" stroke="rgba(148,163,184,0.2)" stroke-dasharray="3,3"/>';
    svg += '<text x="' + (padL - 5) + '" y="' + (Number(y) + 4) + '" fill="#94a3b8" font-size="10" text-anchor="end">' + val.toFixed(1) + '</text>';
  }
  svg += '<polyline fill="none" stroke="#38bdf8" stroke-width="2.2" points="' + pts + '"/>';
  steps.forEach((s, i) => {
    const cx = mapX(i).toFixed(1), cy = mapY(s.rel_kcal).toFixed(1);
    const col = s.max_force_ok ? '#34d399' : '#38bdf8';
    svg += '<circle cx="' + cx + '" cy="' + cy + '" r="3" fill="' + col + '"><title>Step ' + s.step + ': ΔE=' + s.rel_kcal + ' kcal/mol, E=' + s.energy_au + ' a.u.</title></circle>';
  });
  svg += '<text x="' + (w / 2) + '" y="' + (h - 8) + '" fill="#94a3b8" font-size="10" text-anchor="middle">Step 1 → ' + steps.length + ' (E_min = ' + Math.min(...steps.map(s => s.energy_au)).toFixed(5) + ' a.u.)</text>';
  svg += '</svg>';
  wrap.innerHTML = svg;
}

async function openMoleculeInspector(filePath) {
  document.getElementById('inspPath').value = filePath;
  switchTab('inspect');
  const meta = document.getElementById('inspMeta');
  meta.textContent = '正在提取 3D 坐标、键连、收敛轨迹与渲染图...';
  const res = await apiPost('/api/molecule/inspect', { filePath });
  if (!res.ok) {
    meta.innerHTML = '<div class="diag-box err">' + esc(res.error) + '</div>';
    return;
  }
  const d = res.detail;
  const p = d.parsed || {};
  meta.textContent = d.stem + ' · 分子式 ' + (d.formula || '-') + ' · ' + d.atom_count + ' atoms / ' + (d.bonds?.length || 0) + ' bonds';
  document.getElementById('mol3dTitle').textContent = d.stem + ' (' + (d.formula || '-') + ')';

  molState.atoms = d.atoms || [];
  molState.bonds = d.bonds || [];
  molState.dipole = d.dipole_vector || null;
  molState.rx = 0.35; molState.ry = 0.55; molState.zoom = 1.0;
  // Auto-hide hydrogens for large molecules (>60 atoms) for crisp conjugated backbone view
  document.getElementById('chkShowH').checked = molState.atoms.length <= 60;
  draw3DMolecule();
  renderOptCurve(d.opt_curve || []);

  const imagCount = (p.imaginary_frequencies || []).length;
  document.getElementById('inspKpis').innerHTML = [
    ['状态', p.normal_termination ? 'Normal' : (p.error_message ? 'Error' : 'Parsed'), p.normal_termination ? 'color:var(--qc-ok)' : 'color:var(--qc-err)'],
    ['方法/基组', [p.method, p.basis].filter(Boolean).join('/') || '-', ''],
    ['最终能量', p.final_energy != null ? p.final_energy.toFixed(6) : '-', ''],
    ['HOMO / LUMO', (p.homo_energy_ev != null ? p.homo_energy_ev.toFixed(3) : '-') + ' / ' + (p.lumo_energy_ev != null ? p.lumo_energy_ev.toFixed(3) : '-'), ''],
    ['能隙 Gap', p.homo_lumo_gap_ev != null ? p.homo_lumo_gap_ev.toFixed(3) + ' eV' : '-', 'color:var(--qc-accent)'],
    ['偶极 / 虚频', (p.dipole_moment != null ? p.dipole_moment.toFixed(2) + 'D' : '-') + ' · ' + imagCount + ' 虚频', ''],
  ].map(([k, v, st]) => '<div class="kpi"><div class="kpi-label">' + k + '</div><div class="kpi-val" style="' + st + '">' + esc(v) + '</div></div>').join('');

  const diagEl = document.getElementById('inspDiagnoses');
  if (d.diagnoses?.length) {
    diagEl.innerHTML = d.diagnoses.map(x =>
      '<div class="diag-box err"><div class="row-between"><strong>' + esc(x.error) + ' — ' + esc(x.description) + '</strong>' +
      (x.solution ? copyBtnHtml(x.solution, '复制修复路线') : '') +
      '</div><div style="margin-top:4px;"><code>' + esc(x.solution || '') + '</code></div><div class="muted">' + esc(x.notes || '') + '</div></div>'
    ).join('');
  } else {
    diagEl.innerHTML = '';
  }

  const galWrap = document.getElementById('inspGalleryWrap');
  const gal = document.getElementById('inspGallery');
  if (d.images?.length) {
    galWrap.style.display = 'block';
    gal.innerHTML = '<span class="muted">正在加载 ' + d.images.length + ' 张渲染图...</span>';
    const loaded = await Promise.all(d.images.slice(0, 8).map(imgPath => apiPost('/api/image/read', { filePath: imgPath })));
    gal.innerHTML = loaded.filter(x => x.ok).map(x =>
      '<div class="gallery-item"><img src="' + x.dataUrl + '" alt="' + esc(x.name) + '" /><div class="muted">' + esc(x.name) + '</div></div>'
    ).join('') || '<span class="muted">无可预览图片</span>';
  } else {
    galWrap.style.display = 'none';
  }
}

document.getElementById('btnInspectMol').addEventListener('click', () => {
  const p = document.getElementById('inspPath').value.trim();
  if (p) openMoleculeInspector(p);
});

// ================= TAB 3: LIVE MULTIWFN / VMD =================
async function runFormchkQuick(chkPath) {
  showToast('正在运行 formchk 转换 .chk → .fchk ...');
  const res = await apiPost('/api/postprocess/formchk', { chkPath });
  if (res.ok) {
    showToast('转换成功 (' + res.elapsedSec + 's): ' + res.fchkPath);
    document.getElementById('ppWfPath').value = res.fchkPath;
    if (lastCampaign) scanCampaign();
  } else {
    showToast('formchk 失败: ' + res.error);
  }
}

document.getElementById('btnRunFormchk').addEventListener('click', () => {
  const p = document.getElementById('ppChkPath').value.trim();
  if (p) runFormchkQuick(p);
});

function buildPpPayload() {
  const payload = {
    filePath: document.getElementById('ppWfPath').value.trim(),
    kind: document.getElementById('ppKind').value,
    grid: document.getElementById('ppGrid').value,
    moIndex: document.getElementById('ppMo').value.trim() || 'h',
    renderVmd: document.getElementById('ppRenderVmd').checked,
  };
  const customRaw = document.getElementById('ppCustomGrid').value.trim();
  if (customRaw) {
    const parts = customRaw.split(/[,\\sx×]+/).map(Number).filter(n => Number.isFinite(n));
    if (parts.length === 3) { payload.nx = parts[0]; payload.ny = parts[1]; payload.nz = parts[2]; }
  }
  return payload;
}

document.getElementById('btnRunPpLive').addEventListener('click', async () => {
  const outEl = document.getElementById('ppOutput');
  outEl.innerHTML = '<span class="muted">正在本机安全执行 Multiwfn (+ VMD)... 16M 格点护栏已启用</span>';
  const res = await apiPost('/api/postprocess/run', buildPpPayload());
  if (!res.ok) {
    outEl.innerHTML = '<div class="diag-box err">' + esc(res.error) + '</div>';
    return;
  }
  const m = res.metrics || {};
  const metricCards = Object.entries(m).map(([k, v]) => '<div class="kpi"><div class="kpi-label">' + esc(k) + '</div><div class="kpi-val">' + esc(v) + '</div></div>').join('');
  let imgHtml = '';
  if (res.images?.length) {
    const loaded = await Promise.all(res.images.slice(0, 6).map(p => apiPost('/api/image/read', { filePath: p })));
    imgHtml = '<div class="gallery">' + loaded.filter(x => x.ok).map(x =>
      '<div class="gallery-item"><img src="' + x.dataUrl + '" /><div class="muted">' + esc(x.name) + '</div></div>'
    ).join('') + '</div>';
  }
  outEl.innerHTML = '<div class="row" style="margin-bottom:8px;"><span class="pill ok">完成 (' + res.elapsedSec + 's)</span><span class="pill">VMD: ' + esc(res.vmdStatus) + '</span><span class="muted">输出目录: ' + esc(res.outDir) + '</span></div>' +
    (metricCards ? '<div class="grid-6">' + metricCards + '</div>' : '') +
    imgHtml +
    '<div class="row-between" style="margin-top:8px;"><strong>Multiwfn 输出尾部</strong>' + copyBtnHtml(res.stdoutTail || '', '复制日志') + '</div><pre>' + esc(res.stdoutTail || '') + '</pre>';
});

document.getElementById('btnGenPp').addEventListener('click', async () => {
  const outEl = document.getElementById('ppOutput');
  const p = buildPpPayload();
  const res = await apiPost('/api/postprocess/recipe', { ...p, stem: (p.filePath.split(/[/\\\\]/).pop() || 'molecule').replace(/\\.[^.]+$/, '') });
  if (!res.ok) { outEl.innerHTML = '<div class="diag-box err">' + esc(res.error) + '</div>'; return; }
  const gg = res.grid_guard || {};
  const badge = document.getElementById('ppGuardBadge');
  badge.textContent = gg.within_limit ? ('SAFE: ' + (gg.total_points / 1e6).toFixed(2) + 'M pts') : ('BLOCKED > 16M');
  badge.className = 'pill ' + (gg.within_limit ? 'ok' : 'err');
  if (!gg.within_limit) {
    outEl.innerHTML = '<div class="diag-box err">' + esc(gg.recommendation) + '</div>';
    return;
  }
  outEl.innerHTML = '<div class="row-between"><strong>Multiwfn 输入</strong>' + copyBtnHtml(res.multiwfn_input, '复制输入') + '</div><pre>' + esc(res.multiwfn_input) + '</pre>' +
    '<div class="row-between" style="margin-top:8px;"><strong>VMD 脚本</strong>' + copyBtnHtml(res.vmd_tcl, '复制 Tcl') + '</div><pre>' + esc(res.vmd_tcl) + '</pre>' +
    '<div class="row-between" style="margin-top:8px;"><strong>CLI 命令</strong>' + copyBtnHtml(res.cli_preview, '复制命令') + '</div><pre>' + esc(res.cli_preview) + '</pre>';
});

// ================= TAB 4: GJF BUILDER + DOCTOR + REF =================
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
    smiles: document.getElementById('gjfSmiles').value,
    xyzText: document.getElementById('gjfXyz').value,
  });
  const st = document.getElementById('gjfStatus');
  const pre = document.getElementById('gjfPreview');
  if (!res.ok) { st.innerHTML = '<div class="diag-box err">' + esc(res.error) + '</div>'; pre.style.display = 'none'; return; }
  lastGjfText = res.content || '';
  const valid = res.validation?.valid !== false;
  st.innerHTML = '<span class="pill ' + (valid ? 'ok' : 'warn') + '">' + (valid ? 'VALID GJF' : 'CHECK WARNINGS') + '</span> <span class="muted">' + esc(res.filename) + ' · ' + res.atom_count + ' atoms</span>';
  pre.textContent = lastGjfText;
  pre.style.display = 'block';
  if (!document.getElementById('gjfSavePath').value.trim()) document.getElementById('gjfSavePath').value = res.filename || 'molecule.gjf';
});
document.getElementById('btnCopyGjf').addEventListener('click', () => copyText(lastGjfText));
document.getElementById('btnSaveGjf').addEventListener('click', async () => {
  const r = await apiPost('/api/gjf/save', { outputPath: document.getElementById('gjfSavePath').value, content: lastGjfText });
  showToast(r.ok ? ('已写入: ' + r.savedPath) : ('写入失败: ' + r.error));
});

async function loadDoctor() {
  const sumEl = document.getElementById('doctorSummary');
  sumEl.textContent = '正在执行工具链体检...';
  const res = await apiPost('/api/doctor', {});
  if (!res.ok) { sumEl.textContent = 'Error: ' + res.error; return; }
  const rep = res.report || {};
  const gate2 = rep.security_gates?.layer_2_host_execution_gate || {};
  const pill = document.getElementById('execGatePill');
  pill.textContent = gate2.GAUSSIAN_ALLOW_REAL_EXECUTION ? 'G16 EXEC ARMED' : 'SAFE COMPUTE GATE';
  pill.className = 'pill ' + (gate2.GAUSSIAN_ALLOW_REAL_EXECUTION ? 'warn' : 'ok');

  const plat = rep.platform || {}, sum = rep.summary || {};
  sumEl.textContent = (plat.system || '') + ' · Python ' + (plat.python_version || '') + ' · ' + (sum.pass ?? 0) + ' pass / ' + (sum.warn ?? 0) + ' warn';
  document.getElementById('doctorTools').innerHTML = Object.entries(rep.executables || {}).map(([k, v]) => {
    const ok = Boolean(v?.found && v?.executable !== false);
    return '<div class="tool-row"><div><strong>' + esc(k) + '</strong><div class="muted">' + esc(v?.path || 'not detected') + '</div></div><span class="pill ' + (ok ? 'ok' : 'warn') + '">' + (ok ? 'READY' : 'MISSING') + '</span></div>';
  }).join('');
  document.getElementById('doctorCompanions').innerHTML = '<div class="row">' + Object.entries(rep.companions || {}).map(([k, v]) =>
    '<span class="pill ' + (v.found ? 'ok' : '') + '">' + esc(k.toUpperCase()) + ': ' + (v.found ? 'FOUND' : 'N/A') + '</span>'
  ).join('') + '</div>';
  const checks = (rep.checks || []).filter(c => c.status !== 'pass' || c.remediation_cmd);
  document.getElementById('doctorFixes').innerHTML = checks.length ? ('<div class="diag-box">' + checks.map(c =>
    '<div style="margin-bottom:6px;"><div><span class="pill warn">' + esc(String(c.status || '').toUpperCase()) + '</span> ' + esc(c.summary) + '</div>' +
    (c.remediation_cmd ? '<div class="row-between" style="margin-top:4px;"><code style="font-size:11.5px;">' + esc(c.remediation_cmd) + '</code>' + copyBtnHtml(c.remediation_cmd, '复制修复命令') + '</div>' : '') + '</div>'
  ).join('') + '</div>') : '';
}
document.getElementById('btnRunDoctor').addEventListener('click', loadDoctor);
document.getElementById('doctorDetails').addEventListener('toggle', e => { if (e.target.open) loadDoctor(); });

document.getElementById('btnKwSearch').addEventListener('click', async () => {
  const res = await apiPost('/api/keywords/search', { query: document.getElementById('kwQuery').value, limit: 15 });
  document.getElementById('refResults').innerHTML = (res.items || []).map(it =>
    '<div class="tool-row" style="flex-direction:column;align-items:stretch;"><div class="row-between"><strong>' + esc(it.keyword) + '</strong>' + copyBtnHtml(it.usage || it.keyword, '复制') + '</div><div class="muted">' + esc(it.description || '') + ' · <code>' + esc(it.usage || '') + '</code></div></div>'
  ).join('') || '<span class="muted">无匹配关键词</span>';
});
document.getElementById('btnBseSearch').addEventListener('click', async () => {
  const res = await apiPost('/api/basis/search', { query: document.getElementById('bseQuery').value, limit: 15 });
  document.getElementById('refResults').innerHTML = (res.items || []).map(it =>
    '<div class="tool-row"><div><strong>' + esc(it.display_name || it.name) + '</strong> <span class="muted">(' + esc(it.family || '') + ') ' + esc(it.description || '') + '</span></div>' + copyBtnHtml(it.display_name || it.name, '复制') + '</div>'
  ).join('') || '<span class="muted">无匹配基组</span>';
});
document.getElementById('btnLoadAudit').addEventListener('click', async () => {
  const res = await apiPost('/api/audit/list', { limit: 20 });
  document.getElementById('refResults').innerHTML = res.entries?.length
    ? '<pre>' + esc(JSON.stringify(res.entries, null, 2)) + '</pre>'
    : '<span class="muted">暂无审计记录 (' + esc(res.path || '') + ')</span>';
});
</script>
</body>
</html>`;
}
