---
name: quantchem-suite
description: Unified Antigravity 2.0 computational chemistry workflow skill for Gaussian 16 input generation (SMILES-to-3D via RDKit/Open Babel, Opt+Freq, SP, TD-DFT, TS, IRC, NMR, SMD/PCM), output log parsing & Link-error diagnosis (l502/l9999/l301/l103/l913/imaginary frequencies), Basis Set Exchange lookup, and safe Multiwfn 3.8 + VMD 1.9.3 wavefunction post-processing (HOMO/LUMO, ESP, RDG/NCI, MPP planarity) with a 16M-point cube grid guard. Use when preparing QC calculations, diagnosing failed Gaussian jobs, parsing energies/orbitals/frequencies, or generating Multiwfn/VMD visualization scripts.
---

# QuantChem Suite (`agy-quantchem-suite`)

This skill orchestrates the full computational chemistry lifecycle via the bundled **17 MCP tools** (`agy-quantchem-suite`) and the live **QuantChem Suite** Antigravity Sidecar workbench.

## Safety & Scientific Honesty Guardrails

1. **Read-Only & Fail-Closed by Default**: Real local Gaussian execution is disabled by default (`GAUSSIAN_ALLOW_REAL_EXECUTION=false`). Never submit compute-heavy jobs without explicit user confirmation and verified memory/core budgets (`%mem` strictly below available RAM).
2. **Distinguish Mock vs Real Calculations**: If a parsed log carries simulation markers (`is_simulated=true`), NEVER present those energies or frequencies as real DFT/ab-initio results.
3. **Multiwfn 16M Cube Grid Guard**: Always verify `nx * ny * nz <= 16,000,000` before generating ASCII `.cub` files to prevent Multiwfn hangs or RAM exhaustion.
4. **Honest Imaginary Frequency Classification**:
   - `0` imaginary frequencies -> verified local minimum (ground/excited state geometry).
   - `1` significant imaginary frequency -> transition-state (TS) candidate (verify along reaction coordinate with IRC).
   - Small noise imaginary frequencies (`>-50 cm^-1`) -> re-optimize with `int=ultrafine opt=tight`.

## Standard Workflows

### 1. Environment Readiness Check
- Call `gaussian_status` or open the Sidecar **Env Doctor** tab to inspect `g16`, `formchk`, `Multiwfn`, `VMD`, `obabel`, `RDKit`, `ORCA`, and `GROMACS`, plus path-encoding safety (spaces / non-ASCII directories).

### 2. Structure Prep & Input Generation (`.gjf`)
- From SMILES: call `generate_gaussian_input_from_smiles` (RDKit ETKDGv3 multi-conformer + MMFF94s ranking; never silently falls back to UFF on missing parameters or ambiguous transition-metal spin).
- From existing files (`.xyz`, `.mol`, `.pdb`, `.log`, `.gjf`): call `extract_structure_from_file`, then `generate_gaussian_input`.
- Recommended DFT baselines:
  - Organic Opt+Freq: `#p B3LYP/6-31G(d,p) em=gd3bj opt freq` (or `wB97XD/def2-SVP`)
  - OPV / Charge-Transfer TD-DFT: `#p wB97XD/6-31G(d,p) td=(nstates=20) iop(9/40=4) scrf=(smd,solvent=chloroform)`
  - High-accuracy Single Point: `#p wB97XD/def2-TZVP` or `#p M062X/def2-TZVP int=ultrafine`

### 3. Output Parsing & Link-Error Recovery
- Call `parse_gaussian_output` on `.log`/`.out` files to extract SCF/Post-HF energy, HOMO/LUMO/Gap (Hartree & eV), optimization convergence criteria, imaginary frequencies, dipole moment, TD-DFT excitations, and ZPE/Enthalpy/Gibbs thermochemistry.
- On abnormal termination, call `diagnose_gaussian_error` and apply targeted fixes:
  - `l502` (SCF convergence): `scf=(xqc,maxcycle=256)` + check charge/multiplicity + `guess=read`
  - `l9999` (Opt steps exceeded): resume from last geometry with `opt=(maxcycles=150,calcfc) int=ultrafine`
  - `l103` (`FormBX` linear angle): `opt=cartesian` or perturb near-180° angle
  - `l301` (Basis/ECP error): verify `genecp` + `****` delimiters and heavy-element ECP (`def2tzvp`/`sdd`/`lanl2dz`)

### 4. Multiwfn 3.8 + VMD Post-Processing
- Convert `.chk` -> `.fchk` with `formchk` first (wavefunction required; coordinates-only `.xyz`/`.pdb` cannot run orbital/ESP/RDG analysis).
- Use `postprocess_capabilities` + `create_postprocess_task` or the Sidecar **Postprocess Studio** tab to generate safe recipes for:
  - **HOMO / LUMO Orbitals** (`isovalue = 0.03–0.05`)
  - **ESP Surface** (`density = 0.001 a.u.`, BWR color scale, quantitative `Vs,max / Vs,min / ν / Π / MPI`)
  - **RDG / NCI Weak Interactions** (`sign(λ2)ρ` scatter + VMD isosurface `0.5`)
  - **MPP / SDP Planarity** (molecular planarity & atomic deviation)
- For heavy cluster jobs, hand off the generated `.gjf` to `agy-hpc-copilot` for safe Slurm/SGE/PBS submission.

### 5. Zero-Schema-Tax Pure CLI (`gp-cli` / `quantchem`)
When running in terminal agents without loading the 17 MCP tool schemas, invoke `gp-cli` (or `quantchem`; in Windows PowerShell avoid bare `gp`, which is a built-in alias for `Get-ItemProperty`):

```bash
gp-cli doctor --json
gp-cli scan ./calc_folder --dry-run --json
gp-cli scan ./calc_folder --json
gp-cli parse ./calc_folder/mol.log --json
gp-cli audit ./calc_folder --json
gp-cli heal ./calc_folder/failed.log --json          # dry-run preview by default
gp-cli heal ./calc_folder/failed.log --write --json  # explicitly writes *_healed.gjf
gp-cli si ./calc_folder --json                       # preview SI bundle; pass --write to save
gp-cli repl                                          # stateful project REPL (bind/scan/audit/heal/si)
```
