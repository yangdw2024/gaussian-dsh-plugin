# Changelog

All notable changes to `gaussian-dsh-plugin` are documented in this file.

## [0.9.3] - 2026-12-14

### Fixed
- **Malformed `Host`/`Origin` Header Hardening (`backend/app.py`)**: Catch `ValueError` in `_header_host_is_loopback` and handle `request.url.path` validation cleanly so malformed IPv6 brackets (e.g., `Host: [` or `Origin: http://[`) return `400`/`403` across Python 3.12+ without triggering `500` errors.

## [0.9.2] - 2026-12-08

### Fixed
- **Repository & Archival Hygiene**: Removed accidentally tracked `docs/_dsh_unpack/` directory, added `.gitignore` & `verify_release_sync.mjs` gates, and synchronized `CITATION.cff` to `0.9.2`.
- **FastAPI Lifespan Migration (`backend/app.py`)**: Replaced deprecated `@app.on_event("startup")` with an `@asynccontextmanager` lifespan handler.

## [0.9.1] - 2026-12-08

### Fixed
- **CLI Wrapper Flag & Subcommand Ordering (`bin/gp.mjs`, `backend/cli_commands.py`)**: Support `--version`/`-v`, `--help`/`-h`, and `--json` preceding subcommands (`gp-cli --json scan ...`, `gp-cli --json repl`).

## [0.9.0] - 2026-12-08

### Added
- **Pure Agent-First CLI & Stateful Project REPL (`backend/cli_commands.py`, `bin/gp.mjs`)**: Added zero-schema-tax subcommands `scan`, `parse`, `audit`, `heal`, `si`, and `repl` emitting unified `{"ok": true, "data": ...}` / `{"ok": false, "error": {"code", "message", "hint"}}` JSON envelopes on stdout (`--json`), with `--dry-run` preview defaults (`--write` required for disk mutations), Windows path-hazard & `approvals/` security blocks, and preserved `GAUSSIAN_ALLOW_REAL_EXECUTION=false` 3-layer execution gate.
- **PowerShell Alias Conflict Mitigation (`package.json`)**: Exposed `gp-cli` and `quantchem` alongside `gp` so Windows PowerShell users bypass the built-in `gp` -> `Get-ItemProperty` alias.
- **Heterogeneous Environment Test Fixes (`tests/`, `backend/process_utils.py`, `examples/scientific_workflows/`)**: Unified `mcp 1.x / 2.x` tool result/exception unpacking, decoded Windows GBK `tasklist` output safely under `PYTHONUTF8=1`, and converted scientific workflow `summary.json` visualization paths to portable relative paths.

## [0.8.2] - 2026-12-07

### Fixed
- **DSH `0.2.3-alpha.4` Host Approval Loop (`src/index.js`)**: Pass `agent: exec.agent`, `callId: exec.callId`, and `signal: exec.signal` to `approvalSvc.request(...)` (fixing `TypeError: Cannot read properties of undefined (reading 'session')`), and fail closed when `exec.agent` is absent.
- **DSH Keyed Slot Registration & Relative Proxy Paths (`src/client.js`, `package.json`)**: Register `plugins.bundle.config` with required `key: "@yangdw2024/gp"` (removing redundant `id`/`order`/`label`), switch renderer `fetch()` calls to relative `api/gaussian/*` paths for reverse-proxy subpath compatibility, and include `@deepseek-ai/dsh-client-ui-renderer` in `dsh.client.inject`.
- **Tarball Completeness & Metadata Sync (`package.json`, `locale/*.json`, `README.md`)**: Include `scripts/approve_gaussian_job.py`, `mcp_server.py`, `requirements-mcp.txt`, and `THIRD_PARTY_LICENSES.md` in npm `files`; update `locale/{zh,en}.json` to `{"meta": {"title", "description"}}` for DSH `readPluginMeta`; sync `SERVICE_VERSION` to `0.8.2` across JS, Python, and Antigravity Sidecar; replace non-bundled relative README links with canonical GitHub URLs.
- **External Mode Loopback & Origin Guard (`backend/app.py`)**: Enforce loopback client IP plus local `Host`/`Origin` validation on all non-health `/v1/*` routes when `GAUSSIAN_MANAGED_TOKEN` is unset.

### Added
- **Automated Release Pipeline (`.github/workflows/release.yml`, `scripts/verify_release_sync.mjs`)**: Added tag-triggered (`v*.*.*`) release validation, npm publish + GitHub Release automation, and CI-enforced multi-place version & tarball contract verification.

## [0.3.0] - 2026-11-12

### Added
- **Full MCP Tool Parity**: Expanded MCP `stdio` server to `17` core tools (`gaussian_status`, `generate_gaussian_input`, `parse_gaussian_output`, `diagnose_gaussian_error`, `search_gaussian_keywords`, `search_basis_sets`, `get_basis_set`, `generate_gaussian_input_from_smiles`, `submit_gaussian_calculation`, `get_gaussian_job_status`, `list_gaussian_jobs`, `stop_gaussian_calculation`, `extract_structure_from_file`, `postprocess_capabilities`, `create_postprocess_task`, `get_postprocess_task`, `list_postprocess_tasks`) plus `2` optional Sobko tools (`sobko_search`, `sobko_fetch`) when local knowledge base is detected. *(Total: `17` core + `2` optional Sobko = `19` in local KB environment.)*
- **Standalone Agensi Agent Skills (`dist/agensi/*-v0.3.0.zip`)**:
  - Upgraded `gaussian-job-setup` with stdlib CLI `scripts/gjf_helper.py`.
  - Upgraded `gaussian-output-analysis` with stdlib CLI `scripts/log_analyzer.py`.
  - Added `gaussian-postprocessing` skill (`scripts/multiwfn_recipe.py`, `references/multiwfn-vmd-workflow.md`) for Multiwfn 3.8 / VMD / `formchk` workflows with `16,000,000` grid-point protection.
  - Added automated packager & sanitizer `scripts/package_agensi_skills.py`.
- **Cross-Client Templates (`examples/mcp_configs/`)**: Added sanitized templates for Claude Desktop, Codex CLI, and Cursor IDE.
- **Dual npm Packager (`scripts/build_npm_packages.mjs`)**: Produces `@yangdw2024/gp` (`yangdw2024-gp-0.3.0.tgz`) and backward-compatible `@gd/gp` (`gd-gp-0.3.0.tgz`) with built-in `MAX_PATH < 260` checks.
- **Open-Source Governance & CI**: Added `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, `TROUBLESHOOTING.md`, `THIRD_PARTY_LICENSES.md`, `.github/ISSUE_TEMPLATE/`, and `.github/workflows/`.

### Fixed
- **Windows `MAX_PATH=260` Root-Cause Elimination**: Switched `packaging/gaussian-backend.spec` to `EXE(..., contents_directory=".")`, pruned unused `rdkit/Contrib/`, `.dist-info/{licenses,sboms}/`, `jsonschema_specifications/`, `setuptools/`, `_tcl_data/`, `_tk_data/`, and shortened runtime dir to `runtimes/win32-x64/b/` (`1064` files; max relative path reduced from `135` -> `96` chars; verified under 153-char simulated DSH generation prefix at `249 < 260`).
- **Out-of-Repo MCP Execution**: Added `__package__ = "backend"` and `sys.path` bootstrap in `backend/mcp_server.py` so running directly outside repository root succeeds cleanly.
- **Scientific & Parser Fixes**: Fixed `Alpha occ./virt.` eigenvalue regex spanning across newlines into `Excited State`; fixed `--Link1--` + route count `incomplete_multistep` detection; synced FCHK reader and postprocess cube-limit verification (`verify_cube_within_limit`) & `.tga` cleanup.
- **Security Hardening**: Blocked Windows Alternate Data Streams (`:`), UNC SMB (`\\...`), DOS reserved device names (`CON`/`NUL`/`COM1`..`LPT9`), Link0/CRLF injection, `chk` path traversal, `pid <= 0` kills, artifact GC symlink traversal, oversized SMILES DoS (`> 2000` chars), and HTTP `403`/`413` guards on `/v1/gaussian-outputs/parse` & `/v1/structure/extract`.

### Changed
- Restored canonical npm package identifier `@yangdw2024/gp` across `package.json`, `cordis.patch.yml`, `src/client.js`, and `scripts/verify_*.mjs`.

## [0.2.0] - 2026-10-24
- Initial DSH (DeepSeek Harness) Cordis plugin release with `19` DSH tools, FastAPI compiled Windows runtime (`gaussian-backend.exe`), embedded Open Babel `3.2.1`, and initial UI status tab.
