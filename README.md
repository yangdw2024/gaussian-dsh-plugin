[![Listed on dsh-plugin.org](https://dsh-plugin.org/badges/listed.svg)](https://dsh-plugin.org/plugins/yangdw2024/gaussian-dsh-plugin)
# Gaussian DSH Plugin, MCP Server & Antigravity 2.0 Suite (`@yangdw2024/gp` · v0.9.2)

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24931962.svg)](https://doi.org/10.5281/zenodo.24931962)
[![Release](https://img.shields.io/github/v/release/yangdw2024/gaussian-dsh-plugin?style=flat-square&color=2563eb&label=Release)](https://github.com/yangdw2024/gaussian-dsh-plugin/releases) [![CI](https://img.shields.io/github/actions/workflow/status/yangdw2024/gaussian-dsh-plugin/ci.yml?branch=main&style=flat-square&logo=githubactions&logoColor=white&label=CI)](https://github.com/yangdw2024/gaussian-dsh-plugin/actions/workflows/ci.yml) [![Website](https://img.shields.io/badge/Website-Live_Portal-2563eb?style=flat-square&logo=githubpages&logoColor=white)](https://yangdw2024.github.io/gaussian-dsh-plugin/) [![License](https://img.shields.io/github/license/yangdw2024/gaussian-dsh-plugin?style=flat-square)](LICENSE) [![Platform](https://img.shields.io/badge/platform-Windows_%7C_macOS_%7C_Linux-475569?style=flat-square)](https://yangdw2024.github.io/gaussian-dsh-plugin/) [![MCP](https://img.shields.io/badge/MCP-Compatible-10b981?style=flat-square)](glama.json)

AI 计算化学工程助手 —— 一库四端，同时支持 **Antigravity 2.0 原生 Sidecar 插件 (`agy-quantchem-suite`)**、**DeepSeek Harness (DSH) 原生插件**、**标准 `stdio` MCP Server** 与 **Agensi 独立 Agent Skills**。

> **开源许可声明**：本项目代码与 `@yangdw2024/gp` npm 发布包自 `v0.4.0` 起为**纯 [MIT License](./LICENSE) 分发包**（不再捆绑 `runtimes/` 预编译二进制或 `GPL-2.0-only` 的 Open Babel 可执行文件）。所调用的 Gaussian 16、Multiwfn 3.8、VMD 及可选的 Open Babel 均为第三方外部软件，需由用户在本地自行合法安装并通过 `PATH` 或环境变量配置路径（详情见 [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md)）。

![QuantChem Suite Antigravity 2.0 Mission Control Demo](https://raw.githubusercontent.com/yangdw2024/gaussian-dsh-plugin/main/docs/media/demo.gif)

---

## 核心特性 / Highlights (`v0.9.2`)

- **纯 CLI 零税率表面（`gp-cli` / `quantchem` / `gp`）**：无需加载 17 个 MCP Tool Schema，终端 Agent 可直接调用 `gp-cli scan|parse|audit|heal|si --json`（支持 `--dry-run` 预览与轻量课题 `repl`）；PowerShell 下推荐使用 `gp-cli` 或 `quantchem`（避开 PowerShell 内置 `gp` -> `Get-ItemProperty` 别名）。

0. **Antigravity 2.0 科研总控台（`agy-quantchem-suite` · 流水线矩阵 + 审稿审计 + 失败自愈 + SI 打包 + 专业软件唤起 + 17 MCP 工具）**
   - 详见 [`antigravity-plugin/README.md`](./antigravity-plugin/README.md)，一键安装：Windows 运行 `.\antigravity-plugin\install.ps1`，macOS/Linux 运行 `bash ./antigravity-plugin/install.sh`（自动优先匹配 `mcp 1.x` Python 确保 17/17 工具完整注册）。
   - **4 视图 Mission Control**：① **课题流水线矩阵**（原生系统文件夹选择 + 课题收藏 + 分子 × 阶段进度 + HOMO/LUMO 能级图 + 一键唤起本机 GaussView / VMD / WaveCraft / MolNova）；② **审稿审计与一键自愈**（自动抓出理论水平漂移、溶剂不一致、缺 Freq、重原子 `l301` 缺 ECP，一键提取末步几何生成校验过的修复 `.gjf`）；③ **SI 打包与批量后处理**（1 秒生成 `SI_Bundle/` 坐标附录、汇总表、英文 Methods 草稿及一键批量 `formchk` / Multiwfn 指标提取）；④ **本地工具链与唤起雷达**。
   - **Fail-Closed 安全边界**：缺失 `ANTIGRAVITY_SIDECAR_UI_TOKEN` 拒绝启动、全 `/api/*` 强制 `POST`-only（`GET` 返回 `405`）、默认 `GAUSSIAN_ALLOW_REAL_EXECUTION=false`。

1. **DSH 原生桌面插件（`19` DSH Tools + `1` Prompt）**
   - 包名正式回归 `@yangdw2024/gp`（纯 MIT 轻量包分发，并随包附带 `scripts/approve_gaussian_job.py`、`mcp_server.py`、`requirements.txt` 与 `requirements-mcp.txt`）。
   - **安全与权限收口**：强制路径沙盒、完整 Bearer 鉴权（`external` 模式未配 token 时强制本机回环 + 同源 `Host`/`Origin` 校验）及标准 DSH `exec.agent` / `exec.callId` 人工审批闭环。
2. **标准 Python MCP Server（`17` Core Tools + 可选 `2` Sobko Tools）**
   - 入口：`gp mcp`（调用随包分发的 `backend.mcp_server`）或仓库根目录 `mcp_server.py`，兼容 `mcp 1.x / 2.x`。
   - 支持 **OpenAI Codex CLI**、**Claude Desktop / Claude Code**、**Cursor IDE** 等标准 MCP `stdio` 客户端，内置脱敏配置模板 [`examples/mcp_configs/`](https://github.com/yangdw2024/gaussian-dsh-plugin/tree/main/examples/mcp_configs)。
3. **三层执行安全门禁与路径沙盒**
   - **Layer 1 文件完整性 (`file_integrity`)**：基于 SHA-256 绑定 `.gjf` 内容与 `mem`/`nproc`/`job_name` 资源签名。
   - **Layer 2 人工线下授权 (`human_authorization`)**：通过独立人工 CLI（`gp approve` / `scripts/approve_gaussian_job.py`）签发一次性 HMAC-SHA256 授权令牌与回执；MCP 与 HTTP 管理员接口严格禁止 Agent 自行签发。
   - **Layer 3 宿主执行开关 (`host_execution_gate`)**：默认 `GAUSSIAN_ALLOW_REAL_EXECUTION=false`，未显式授权时绝不拉起真实 `g16.exe`。
   - **跨进程调度锁与路径隔离**：DSH 后端与独立 MCP Server 共享同一 OS 文件锁（`<data_dir>`）阻止并发抢占 GPU/CPU 配额；拦截 Windows NTFS ADS（`:`）、UNC SMB 路径（`\\\\`）、保留 DOS 设备名（`CON`/`NUL`/`COM1`...）、符号链接/Junction 与 Link0 CR/LF 注入。
4. **独立 Agent Skills（无需 MCP 亦可开箱运行）**
   - [`skills/gaussian-job-setup`](https://github.com/yangdw2024/gaussian-dsh-plugin/blob/main/skills/gaussian-job-setup/SKILL.md)：`.xyz -> .gjf` 生成、语法与电子自旋奇偶校验、路线关键词参考。
   - [`skills/gaussian-output-analysis`](https://github.com/yangdw2024/gaussian-dsh-plugin/blob/main/skills/gaussian-output-analysis/SKILL.md)：`.log/.out` 能量/能隙/热力学/虚频与 `--Link1--` 多步未完解析，及 Link 错误（`l9999`, `l502`, `l301`, `l103`, `l913`）诊断。
   - [`skills/gaussian-postprocessing`](https://github.com/yangdw2024/gaussian-dsh-plugin/blob/main/skills/gaussian-postprocessing/SKILL.md)：`formchk -> Multiwfn 3.8 -> .cub -> VMD Tachyon -> .png` 轨道 / ESP / RDG 脚本生成与 `16,000,000` 格点上限防护。

---

## 快速安装与使用 / Quick Start

### 1. 在 DSH Desktop 中安装
在 DSH 客户端 → 插件 → 添加插件，搜索并安装 npm 包：

```text
@yangdw2024/gp
```

> 自 `v0.4.0` 起 `@yangdw2024/gp` 为纯 MIT 轻量分发包，后端运行依赖本地 Python 环境（`pip install -r requirements.txt`），并自动通过 `PATH` / 环境变量探测本机已安装的 Gaussian 16、Multiwfn、VMD 与可选 Open Babel（可通过 `gp doctor` 一键体检）。

### 2. 作为独立 MCP Server 接入 Codex CLI / Claude / Cursor
1. 安装 Python 3.12 依赖：
   ```bash
   pip install -r requirements.txt -r requirements-mcp.txt
   ```
   *(RDKit 若在特定平台无 PyPI wheel，推荐使用 `conda install -c conda-forge rdkit` 或官方 Python 3.12+ 发行版)*
2. 参考 [`examples/mcp_configs/`](https://github.com/yangdw2024/gaussian-dsh-plugin/tree/main/examples/mcp_configs) 中的 `codex_config.toml`、`claude_desktop_config.json` 或 `cursor_mcp.json` 将 `gp mcp` 或 `<PATH_TO_REPO>/mcp_server.py` 注册到客户端。

### 3. 本地开发、测试与构建

```bash
# 运行全部 Python 单元测试与科研/安全/跨进程回归套件
python -m unittest discover -s tests -v

# 导出只读执行审计日志（JSON / CSV / JSONL，含 SHA-256 哈希链校验）
python -m backend.audit_log --format json --limit 50

# 运行一键环境自检（自动探测 g16/formchk/Multiwfn/VMD/OpenBabel、编码、中文路径与三层门禁）
python -m backend.doctor

# 运行 3 个端到端科研算例闭环并生成 SVG/PNG 图表
python examples/scientific_workflows/verify_all.py

# 重新构建 DSH JS 扩展与 UI
npm run build

# 打包 Agensi standalone skill ZIP（校验 SKILL.md 根目录结构与脱敏）
python scripts/package_agensi_skills.py
```

---

## 环境自检与审计工具 / `gp doctor` & Audit Ledger

- **跨环境自检 (`gp doctor` / `python -m backend.doctor`)**：一键检测 Gaussian 16、formchk、Multiwfn、VMD、Open Babel、RDKit 路径与可执行权限、目录可写性、含空格/中文路径兼容性、GBK/UTF-8 编码风险以及三层安全门禁状态，并针对 Windows PowerShell / Linux bash 给出精确修复命令（同时通过只读接口 `GET /v1/doctor` 暴露）。
- **防篡改执行审计日志 (`gp audit-export` / `python -m backend.audit_log`)**：将每次预检 SHA-256、人工授权指纹（绝不记录明文密钥或令牌）、提交命令 `argv` 及子进程 `exit_code` 追加至 `<data_dir>/approvals/execution_audit.jsonl`（带 SHA-256 哈希链校验，支持 `json` / `jsonl` / `csv` 与 `GET /v1/audit/export` 只读导出）。

---

## 端到端科研算例 / Reproducible Scientific Workflows

详见 [`examples/scientific_workflows/`](https://github.com/yangdw2024/gaussian-dsh-plugin/tree/main/examples/scientific_workflows)（全部支持离线验证与图表产出）：
1. **[Case 1 · 基态 Opt+Freq 与消虚频闭环](https://github.com/yangdw2024/gaussian-dsh-plugin/blob/main/examples/scientific_workflows/01_ground_state_opt_freq/README.md)**（含脱敏真实 Gaussian 16 Rev A.03 苯优化日志、小虚频自动诊断修复与轨道能级图）
2. **[Case 2 · TD-DFT 垂直激发态与电子-空穴后处理](https://github.com/yangdw2024/gaussian-dsh-plugin/blob/main/examples/scientific_workflows/02_tddft_excited_state_hole_electron/README.md)**（光学带隙 vs KS 能隙区分、Multiwfn `18 -> 1` 脚本及 UV-Vis 光谱图）
3. **[Case 3 · 四点法内重组能 $\lambda_h$ 评估](https://github.com/yangdw2024/gaussian-dsh-plugin/blob/main/examples/scientific_workflows/03_four_point_reorganization_energy/README.md)**（中性/阳离子四态自洽校验与 Marcus 双势阱示意图）

---

## 已实测 OS × 软件版本兼容矩阵 / Compatibility Matrix

> 仅列出当前已通过真实本地工作站或 GitHub Actions CI 实测验证的组合；未测试平台一律明确标注，不做虚假兼容承诺。

| 操作系统 | Python / Node | 外部科学软件 | 验证范围与状态 | 限制与说明 |
| :--- | :--- | :--- | :--- | :--- |
| **Windows 10 / 11 x64** (`windows-latest` CI + 实机) | Python `3.12.10` / Node `20` & `24` | Gaussian 16 `Rev A.03` (`g16.exe`, `formchk.exe`)、Multiwfn `3.8` (`Multiwfn.exe`)、VMD `1.9.x` (`vmd.exe`)、Open Babel `3.2.1`、RDKit `2026.9.1` | ✅ **已实测通过**（Antigravity 2.0 Sidecar、DSH 桌面插件、MCP `stdio`、含空格/中文路径、GBK/UTF-8 混编日志、四点法/虚频/TD-DFT 解析、`gp doctor`） | 默认开启 `GAUSSIAN_ALLOW_REAL_EXECUTION=false`；需人工运行 `gp approve` 才能拉起真实 `g16.exe` |
| **Ubuntu Linux x64** (`ubuntu-latest` CI) | Python `3.12` / Node `20` | RDKit `2026.9.1`、`g16`/`Multiwfn_noGUI`/`vmd`/`obabel`（`PATH` / `g16root` 自动探测） | ✅ **CI 全套单测通过**（输入生成、SMILES 3D、大日志解析/报错诊断、`0o700`/`0o600` 权限隔离、审计链校验、`gp doctor`） | CI 环境无真实商业 `g16`/`Multiwfn` 二进制，外部执行路径在无软件环境下验证优雅降级 |
| **macOS** | — | — | ⚠️ **未测试 (Untested)** | 理论遵循 POSIX 逻辑，但尚未在 Apple Silicon / Intel macOS 实机与 CI 实测 |
| **Slurm / PBS / SGE 集群** | Python `3.10–3.12` | `g16` / `Multiwfn_noGUI` | ⚠️ **适配器就绪，集群真实作业未在 CI 实测** | `gp doctor` 可探测调度器环境与 `g16root`；建议配合 `SECURITY.md` §1.3 服务账号隔离规范使用 |

---

## 工具列表 / Tools Overview

| 类别 | MCP 核心工具 (`17` 个) |
| :--- | :--- |
| **环境与输入准备** | `gaussian_status`, `search_gaussian_keywords`, `generate_gaussian_input_from_smiles`, `extract_structure_from_file`, `generate_gaussian_input` |
| **基组查询** | `search_basis_sets`, `get_basis_set`（支持离线回退与 `~/.gaussian-dsh/basis_cache/` 专用缓存） |
| **计算调度与状态** | `submit_gaussian_calculation`, `get_gaussian_job_status`, `list_gaussian_jobs`, `stop_gaussian_calculation` |
| **结果与报错诊断** | `parse_gaussian_output`, `diagnose_gaussian_error` |
| **波函数与可视化后处理** | `postprocess_capabilities`, `create_postprocess_task`, `get_postprocess_task`, `list_postprocess_tasks` |
| **可选知识库扩展 (`2` 个)** | `sobko_search`, `sobko_fetch`（仅当检测到本地 Sobko 项目时自动注册；无知识库时优雅跳过） |

---

## 环境变量配置 / Configuration

| 环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `GAUSSIAN_BACKEND_MODE` | `managed` | `managed`（插件托管后端进程）或 `external` |
| `GAUSSIAN_BACKEND_URL` | `http://127.0.0.1:8765` | `external` 模式下连接的后端地址 |
| `GAUSSIAN_ALLOW_REAL_EXECUTION` | `false` | **宿主真实计算总开关**；设为 `true` 后仍需人工签发单次 HMAC 令牌 |
| `GAUSSIAN_EXE` | 自动从 `PATH` / `g16root` / 系统目录探测 | 用户本机 Gaussian 16 主程序路径（Windows `g16.exe` / Linux `g16`） |
| `FORMCHK_EXE` | 随 `GAUSSIAN_EXE` 同目录或 `PATH` 探测 | Gaussian `formchk` 路径 |
| `MULTIWFN_EXE` | 自动从 `PATH` / `Multiwfnpath` 探测 | Multiwfn 3.8 可选后处理路径（Linux 优先 `Multiwfn_noGUI`） |
| `VMD_EXE` | 自动从 `PATH` 探测 | VMD 可选渲染路径 |
| `SOBKO_PROJECT_DIR` | 未设置（可选关闭） | 可选本地 Sobko 知识库目录，设置后自动注册 `sobko_*` 工具 |
| `GAUSSIAN_WORK_DIR` | `~/.gaussian-dsh/gjf` *(可用环境变量覆盖)* | 科研输入 / 输出 / `.chk` 受控读写目录（建议纯英文无空格） |
| `GAUSSIAN_DATA_DIR` | `~/.gaussian-dsh` | 任务状态、跨进程锁、授权目录及审计日志根目录 |
| `GAUSSIAN_DEFAULT_MEM` | `12GB` | 默认内存预算 |
| `GAUSSIAN_DEFAULT_NPROC` | `8` | 默认 CPU 核数 |
| `GAUSSIAN_MAX_LOG_SIZE_MB` | `100` | HTTP 解析最大 `.log` 文件体积限制（超限返回 `413`） |

---

## 更多文档 / Documentation

- [CHANGELOG.md](https://github.com/yangdw2024/gaussian-dsh-plugin/blob/main/CHANGELOG.md) — 版本变更记录
- [CONTRIBUTING.md](https://github.com/yangdw2024/gaussian-dsh-plugin/blob/main/CONTRIBUTING.md) — 开发环境搭建、构建、测试与 PR 规范
- [SECURITY.md](https://github.com/yangdw2024/gaussian-dsh-plugin/blob/main/SECURITY.md) — 安全架构、沙盒隔离与漏洞披露指南
- [TROUBLESHOOTING.md](https://github.com/yangdw2024/gaussian-dsh-plugin/blob/main/TROUBLESHOOTING.md) — 常见安装/运行问题排查手册
- [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md) — 第三方依赖与开源许可清单
