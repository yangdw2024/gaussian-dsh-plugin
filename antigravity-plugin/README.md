# `agy-quantchem-suite` — Antigravity 2.0 Native Plugin

Native Antigravity 2.0 plugin packaging the full **Gaussian 16 + RDKit + Multiwfn 3.8 / VMD 1.9.3 + Basis Set Exchange** computational chemistry engine from `yangdw2024/gaussian-dsh-plugin` with:

- **17 Live MCP Tools** (`backend.mcp_server`)
- **5-Tab Live Sidecar Workbench** (`QuantChem Suite` auxiliary pane):
  1. **Env Doctor** — cross-platform readiness radar for Gaussian 16, `formchk`, Multiwfn, VMD, Open Babel, RDKit, plus companion ORCA/GROMACS/CalChem/MolForge detection.
  2. **GJF Builder** — SMILES-to-3D (RDKit ETKDGv3 + MMFF94s) or XYZ input builder with Opt+Freq / SP / TD-DFT / TS / S1 Opt / IRC / NMR presets and memory/atom validation.
  3. **Log Parser & Error Doctor** — extracts SCF energy, HOMO/LUMO gap, imaginary frequencies, dipole moment, thermochemistry, TD-DFT states, and diagnoses `l502` / `l9999` / `l301` / `l103` / OOM failures with recovery routes.
  4. **Multiwfn / VMD Studio** — generates safe batch inputs and headless VMD Tcl scripts for ESP surfaces, HOMO/LUMO orbitals, RDG/NCI weak interactions, and MPP planarity, guarded by a **16,000,000-point cube grid OOM cap**.
  5. **Ref & Audit** — instant Gaussian keyword search, offline-first Basis Set Exchange lookup, and JSONL audit ledger viewer.
- **Unified Orchestration Skill** (`skills/quantchem-suite/SKILL.md`).

## Quick Install

### Windows
```powershell
.\antigravity-plugin\install.ps1
# or double-click antigravity-plugin\install.bat
```

### macOS / Linux
```bash
bash ./antigravity-plugin/install.sh
```

The installer detects your Python runtime and repository root automatically and writes a machine-local `mcp_config.json` & `sidecar.json` without modifying any tracked files.

## Security Defaults

- **Fail-Closed Sidecar**: refuses to start if `ANTIGRAVITY_SIDECAR_UI_TOKEN` is missing; all `/api/*` endpoints are strictly `POST`-only (`GET` returns `405`).
- **Read-Only Compute Default**: `GAUSSIAN_ALLOW_REAL_EXECUTION=false` until explicitly authorized via the 3-layer execution gate.
- **16M Cube Grid Guard**: blocks oversized Multiwfn cube recipes before they can hang or exhaust RAM.
