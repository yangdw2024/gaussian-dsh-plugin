#!/usr/bin/env python3
"""Stateless JSON-over-stdio bridge for the QuantChem Suite Antigravity Sidecar.

Delegates directly to the core `backend.*` scientific engine in `gaussian-dsh-plugin`
without duplicating parsing, validation, or security logic.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


def _ensure_repo_on_path() -> Path:
    env_root = os.environ.get("QUANTCHEM_REPO_ROOT", "").strip()
    candidates: List[Path] = []
    if env_root:
        candidates.append(Path(env_root))
    here = Path(__file__).resolve()
    candidates.extend([
        here.parent.parent.parent.parent.parent,  # repo/antigravity-plugin/agy-quantchem-suite/sidecars/quantchem_workbench/
        here.parent.parent.parent,                # installed plugin copy (if backend copied alongside)
        Path.cwd(),
    ])
    for cand in candidates:
        if (cand / "backend" / "__init__.py").exists():
            root_str = str(cand)
            if root_str not in sys.path:
                sys.path.insert(0, root_str)
            return cand
    raise RuntimeError(
        "Cannot locate gaussian-dsh-plugin backend package. "
        "Set QUANTCHEM_REPO_ROOT to the repository root or re-run install.ps1 / install.sh."
    )


MAX_LOG_READ_BYTES = 50 * 1024 * 1024  # 50 MiB safety cap
ALLOWED_READ_SUFFIXES = {".log", ".out", ".txt", ".gjf", ".com", ".xyz", ".fchk", ".fch"}
MAX_CUBE_GRID_POINTS = 16_000_000

GRID_PRESETS: Dict[str, Dict[str, Any]] = {
    "coarse": {"code": 1, "axis": 80, "total": 512_000, "label": "Coarse (~0.5M pts, fast preview)"},
    "medium": {"code": 2, "axis": 150, "total": 3_375_000, "label": "Medium (~3.4M pts, balanced)"},
    "fine": {"code": 3, "axis": 240, "total": 13_824_000, "label": "Fine (~13.8M pts, publication quality, <16M cap)"},
}


def _parse_xyz_text(text: str) -> List[Tuple[str, float, float, float]]:
    lines = [ln.strip() for ln in (text or "").splitlines() if ln.strip()]
    if not lines:
        return []
    start_idx = 0
    if re.fullmatch(r"\d+", lines[0]):
        start_idx = 2 if len(lines) >= 2 else 1
    atoms: List[Tuple[str, float, float, float]] = []
    for ln in lines[start_idx:]:
        parts = ln.split()
        if len(parts) < 4:
            continue
        elem = parts[0]
        if not re.fullmatch(r"[A-Za-z]{1,2}\d*", elem):
            continue
        elem_clean = re.sub(r"\d+$", "", elem).capitalize()
        try:
            x, y, z = float(parts[1]), float(parts[2]), float(parts[3])
        except ValueError:
            continue
        atoms.append((elem_clean, x, y, z))
    return atoms


def _probe_companions() -> Dict[str, Dict[str, Any]]:
    checks = {
        "orca": ("orca",),
        "gromacs": ("gmx", "gmx_mpi", "gmx_d"),
        "calchem": ("calchem", "calchem-cli"),
        "molforge": ("molforge",),
    }
    out: Dict[str, Dict[str, Any]] = {}
    for key, names in checks.items():
        hit = None
        for n in names:
            found = shutil.which(n)
            if found:
                hit = found
                break
        out[key] = {"found": bool(hit), "path": hit}
    return out


def handle_doctor(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.doctor import run_doctor

    check_path = (payload.get("checkPath") or "").strip() or None
    report = run_doctor(check_path=check_path)
    report["companions"] = _probe_companions()
    return {"ok": True, "report": report}


def handle_gjf_generate(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.gaussian_input import GaussianInputRequest, generate_gjf, validate_gjf

    job_name = str(payload.get("jobName") or "molecule_opt").strip() or "molecule_opt"
    job_type = str(payload.get("jobType") or "opt+freq").strip().lower()
    method = str(payload.get("method") or "B3LYP").strip() or "B3LYP"
    basis = str(payload.get("basis") or "6-31G(d,p)").strip() or "6-31G(d,p)"
    charge = int(payload.get("charge", 0))
    multiplicity = int(payload.get("multiplicity", 1))
    nproc = int(payload.get("nproc", 8))
    mem = str(payload.get("mem") or "8GB").strip() or "8GB"
    dispersion = str(payload.get("dispersion") or "gd3bj").strip().lower()
    solvent_model = str(payload.get("solventModel") or "none").strip().lower()
    solvent_name = str(payload.get("solventName") or "chloroform").strip().lower()
    tddft_nstates = int(payload.get("nstates", 20))
    title = str(payload.get("title") or "").strip() or None
    smiles = str(payload.get("smiles") or "").strip()
    xyz_text = str(payload.get("xyzText") or "").strip()

    extra_keywords: List[str] = []
    warnings: List[str] = []
    smiles_meta: Optional[Dict[str, Any]] = None

    if dispersion in {"gd3bj", "gd3"} and "wb97xd" not in method.lower():
        extra_keywords.append(f"empiricaldispersion={dispersion}")
    if solvent_model in {"smd", "pcm", "cpcm"} and solvent_name:
        extra_keywords.append(f"scrf=({solvent_model},solvent={solvent_name})")
    if job_type == "ts":
        job_type = "opt"
        extra_keywords.append("opt=(ts,calcfc,noeigen)")
        extra_keywords.append("freq")
    elif job_type == "td":
        extra_keywords.append(f"td=(nstates={max(1, min(tddft_nstates, 100))})")
        extra_keywords.append("iop(9/40=4)")
        job_type = "sp"
    elif job_type == "nmr":
        extra_keywords.append("nmr=giao")
        job_type = "sp"
    elif job_type == "s1_opt":
        extra_keywords.append("td=(nstates=6,root=1)")
        job_type = "opt"

    if payload.get("ultrafine"):
        extra_keywords.append("int=ultrafine")
    if payload.get("extraKeywords"):
        raw_extra = payload.get("extraKeywords")
        if isinstance(raw_extra, str):
            extra_keywords.extend([k for k in raw_extra.split() if k.strip()])
        elif isinstance(raw_extra, list):
            extra_keywords.extend([str(k).strip() for k in raw_extra if str(k).strip()])

    atoms: List[Tuple[str, float, float, float]] = []
    if smiles:
        try:
            from backend.smiles.models import Smiles3DRequest
            from backend.smiles.rdkit_builder import smiles_to_3d
        except Exception as exc:
            return {
                "ok": False,
                "error": f"RDKit SMILES-to-3D is unavailable in this Python environment ({exc}). "
                "Install rdkit (`pip install rdkit`) or provide XYZ coordinates instead.",
            }
        try:
            sreq = Smiles3DRequest(
                smiles=smiles,
                num_conformers=int(payload.get("numConformers", 16)),
                multiplicity=None if payload.get("autoSpin", True) else multiplicity,
            )
            sres = smiles_to_3d(sreq)
            atoms = [(a.element, a.x, a.y, a.z) for a in sres.atoms]
            if payload.get("autoSpin", True):
                charge = sres.charge
                multiplicity = sres.multiplicity
            warnings.extend(sres.warnings)
            smiles_meta = {
                "canonical_smiles": sres.canonical_smiles,
                "spin_inference": sres.spin_inference,
                "generated_conformers": sres.generated_conformers,
                "converged_conformers": sres.converged_conformers,
                "mmff_energy": round(sres.mmff_energy, 4),
            }
        except Exception as exc:
            return {"ok": False, "error": f"SMILES-to-3D failed: {exc}"}
    elif xyz_text:
        atoms = _parse_xyz_text(xyz_text)
        if not atoms:
            return {"ok": False, "error": "Could not parse any valid `Element X Y Z` coordinates from XYZ input."}
    elif isinstance(payload.get("atoms"), list):
        for row in payload["atoms"]:
            if isinstance(row, (list, tuple)) and len(row) >= 4:
                atoms.append((str(row[0]), float(row[1]), float(row[2]), float(row[3])))

    req = GaussianInputRequest(
        job_name=job_name,
        job_type=job_type,
        method=method,
        basis=basis,
        charge=charge,
        multiplicity=multiplicity,
        atoms=atoms,
        mem=mem,
        nproc=nproc,
        chk=f"{job_name}.chk",
        extra_keywords=extra_keywords,
        title=title or f"{job_name} generated by agy-quantchem-suite",
    )
    gen = generate_gjf(req)
    validation_errors: List[str] = []
    try:
        validate_gjf(
            gen["content"],
            max_atoms=int(payload.get("maxAtoms", 300)),
            mem_budget_mb=float(payload.get("memBudgetMb", 16384.0)),
            max_nproc=int(payload.get("maxNproc", 32)),
        )
    except ValueError as exc:
        validation_errors.append(str(exc))
    validation = {
        "valid": len(validation_errors) == 0,
        "errors": validation_errors,
        "warnings": list(gen.get("warnings", [])),
    }
    return {
        "ok": True,
        "filename": gen.get("filename", f"{job_name}.gjf"),
        "route": gen.get("route", ""),
        "content": gen["content"],
        "atom_count": len(atoms),
        "charge": charge,
        "multiplicity": multiplicity,
        "smiles_meta": smiles_meta,
        "warnings": list(dict.fromkeys([*warnings, *gen.get("warnings", [])])),
        "validation": validation,
    }


def handle_log_parse(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.encoding_utils import read_text_smart
    from backend.gaussian_output import output_to_dict, parse_gaussian_log
    from backend.keywords import diagnose_error_text

    file_path_raw = str(payload.get("filePath") or "").strip()
    inline_content = payload.get("content")
    filename = str(payload.get("filename") or "inline.log").strip() or "inline.log"

    if file_path_raw:
        target = Path(file_path_raw).expanduser().resolve()
        if not target.exists() or not target.is_file():
            return {"ok": False, "error": f"Log file not found: {target}"}
        if target.suffix.lower() not in ALLOWED_READ_SUFFIXES:
            return {
                "ok": False,
                "error": f"Unsupported file extension '{target.suffix}'. Allowed: {', '.join(sorted(ALLOWED_READ_SUFFIXES))}",
            }
        size = target.stat().st_size
        if size > MAX_LOG_READ_BYTES:
            return {"ok": False, "error": f"File exceeds 50 MiB safety limit ({size} bytes)."}
        content, enc = read_text_smart(target)
        filename = target.name
    elif isinstance(inline_content, str) and inline_content.strip():
        content = inline_content
        enc = "utf-8"
    else:
        return {"ok": False, "error": "Provide either a local `filePath` or inline log `content`."}

    parsed = parse_gaussian_log(content, filename=filename)
    data = output_to_dict(parsed)
    tail = "\n".join(content.splitlines()[-80:])
    diag_query = parsed.error_message or ""
    if parsed.imaginary_frequencies:
        diag_query = f"{diag_query}\nimaginary frequency"
    diagnoses = diagnose_error_text(diag_query, tail) if (not parsed.normal_termination or parsed.imaginary_frequencies) else []
    return {
        "ok": True,
        "encoding": enc,
        "parsed": data,
        "diagnoses": diagnoses,
    }


def handle_diagnose(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.keywords import diagnose_error_text

    error_text = str(payload.get("errorText") or "").strip()
    log_tail = str(payload.get("logTail") or "").strip() or None
    if not error_text and not log_tail:
        return {"ok": False, "error": "Provide `errorText` or `logTail` to diagnose."}
    diagnoses = diagnose_error_text(error_text, log_tail)
    return {"ok": True, "count": len(diagnoses), "diagnoses": diagnoses}


def handle_postprocess_recipe(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.config import settings
    from backend.postprocess.multiwfn import probe_version as probe_multiwfn_version

    kind = str(payload.get("kind") or "esp").strip().lower()
    grid = str(payload.get("grid") or "medium").strip().lower()
    if grid not in GRID_PRESETS:
        grid = "medium"
    stem = re.sub(r"[^\w\-.]", "_", str(payload.get("stem") or "molecule").strip()) or "molecule"
    mo_index = str(payload.get("moIndex") or "h").strip() or "h"
    esp_min = float(payload.get("espMin", -0.045))
    esp_max = float(payload.get("espMax", 0.045))
    isovalue = float(payload.get("isovalue", 0.04 if kind == "orbitals" else 0.5))

    nx = payload.get("nx")
    ny = payload.get("ny")
    nz = payload.get("nz")
    if nx is not None and ny is not None and nz is not None:
        nx_i, ny_i, nz_i = int(nx), int(ny), int(nz)
        if nx_i <= 0 or ny_i <= 0 or nz_i <= 0:
            return {"ok": False, "error": "Custom grid dimensions nx, ny, nz must be positive integers."}
        total_points = nx_i * ny_i * nz_i
        axis_desc = f"{nx_i} x {ny_i} x {nz_i}"
    else:
        preset = GRID_PRESETS[grid]
        axis = preset["axis"]
        nx_i = ny_i = nz_i = axis
        total_points = preset["total"]
        axis_desc = f"{axis} x {axis} x {axis}"

    within_limit = total_points <= MAX_CUBE_GRID_POINTS
    est_cube_mb = round((total_points * 14.0) / (1024 * 1024), 2)
    grid_report = {
        "preset": grid,
        "dimensions": axis_desc,
        "nx": nx_i,
        "ny": ny_i,
        "nz": nz_i,
        "total_points": total_points,
        "max_grid_points": MAX_CUBE_GRID_POINTS,
        "within_limit": within_limit,
        "estimated_ascii_cube_mb": est_cube_mb,
        "status": "SAFE" if within_limit else "BLOCKED_OOM_RISK",
        "recommendation": (
            "Within 16M cube grid budget — safe for Multiwfn + VMD."
            if within_limit
            else f"Exceeds 16,000,000-point safety guard ({total_points:,} pts). Lower grid resolution to medium/coarse before running Multiwfn."
        ),
    }

    gcode = GRID_PRESETS[grid]["code"]
    if kind == "orbitals":
        mw_input = "\n".join(["5", "4", mo_index, str(gcode), "2", "0", "q", ""])
        vmd_tcl = f"""# Headless VMD orbital rendering ({stem}, MO={mo_index})
mol new {stem}_{mo_index}.cub type cube waitfor all
mol delrep 0 top
mol representation CPK 0.8 0.3 22 22
mol color Name
mol addrep top
mol representation Isosurface {isovalue:.4f} 0 0 0 1 1
mol color ColorID 12
mol material Glossy
mol addrep top
mol representation Isosurface -{isovalue:.4f} 0 0 0 1 1
mol color ColorID 22
mol material Glossy
mol addrep top
display projection Orthographic
axes location Off
color Display Background white
render TachyonInternal {stem}_{mo_index}.tga
quit
"""
    elif kind == "esp":
        mw_input = "\n".join([
            "5", "1", str(gcode), "2", "0",
            "5", "12", "1", "2", "0",
            "12", "0", "1", "2", "5", f"{stem}_esp_extrema.pdb", "-1", "q", "",
        ])
        vmd_tcl = f"""# Headless VMD ESP surface rendering ({stem}, BWR [{esp_min:.3f}, {esp_max:.3f}] a.u.)
color scale method BWR
mol new density.cub type cube waitfor all
mol addfile totesp.cub type cube waitfor all
mol delrep 0 top
mol representation Isosurface 0.001 0 0 0 1 1
mol color Volume 1
mol material EdgyGlass
mol scaleminmax top 0 {esp_min:.4f} {esp_max:.4f}
mol addrep top
display projection Orthographic
axes location Off
color Display Background white
render TachyonInternal {stem}_esp.tga
quit
"""
    elif kind == "rdg":
        mw_input = "\n".join(["20", "1", str(gcode), "3", "0", "q", ""])
        vmd_tcl = f"""# Headless VMD RDG / NCI weak-interaction isosurface ({stem})
color scale method BGR
mol new func1.cub type cube waitfor all
mol addfile func2.cub type cube waitfor all
mol delrep 0 top
mol representation CPK 0.6 0.25 20 20
mol color Name
mol addrep top
mol representation Isosurface {isovalue:.3f} 1 0 0 1 1
mol color Volume 0
mol scaleminmax top 1 -0.035 0.020
mol addrep top
display projection Orthographic
axes location Off
color Display Background white
render TachyonInternal {stem}_rdg.tga
quit
"""
    elif kind == "mpp":
        mw_input = "\n".join(["100", "21", "MPP", "h", "y", "", "q", ""])
        vmd_tcl = f"""# Headless VMD MPP planarity map ({stem})
# Normalize Multiwfn pqr d_s into PDB occupancy [0, 1] before loading to avoid VMD clipping.
color scale method BWR
mol new {stem}_mpp_norm.pdb type pdb waitfor all
mol delrep 0 top
mol representation CPK 0.8 0.3 22 22
mol color Occupancy
mol addrep top
display projection Orthographic
axes location Off
color Display Background white
render TachyonInternal {stem}_mpp.tga
quit
"""
    elif kind == "mo_levels":
        mw_input = "\n".join(["0", "q", ""])
        vmd_tcl = "# MO energy levels are text/JSON output only (no VMD rendering required).\n"
    else:
        return {"ok": False, "error": f"Unsupported postprocess kind: {kind!r}"}

    mw_exe = getattr(settings, "multiwfn_exe", None)
    vmd_exe = getattr(settings, "vmd_exe", None)
    capabilities = {
        "multiwfn_found": bool(mw_exe and Path(mw_exe).exists()),
        "multiwfn_version": probe_multiwfn_version(Path(mw_exe)) if (mw_exe and Path(mw_exe).exists()) else None,
        "vmd_found": bool(vmd_exe and Path(vmd_exe).exists()),
    }

    cli_preview = (
        f"Multiwfn {stem}.fchk < {stem}_{kind}.txt > {stem}_{kind}.log\n"
        f"vmd -dispdev text -e {stem}_{kind}.tcl"
        if within_limit
        else "# BLOCKED by 16M cube grid guard — reduce grid resolution first."
    )

    return {
        "ok": True,
        "kind": kind,
        "stem": stem,
        "grid_guard": grid_report,
        "capabilities": capabilities,
        "multiwfn_input": mw_input if within_limit else "",
        "vmd_tcl": vmd_tcl if within_limit else "",
        "cli_preview": cli_preview,
    }


def handle_keywords_search(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.keywords import KEYWORD_REFERENCE, search_keywords

    query = str(payload.get("query") or "").strip()
    limit = int(payload.get("limit", 25))
    if not query:
        items = []
        for cat, rows in KEYWORD_REFERENCE.items():
            for row in rows:
                items.append({"category": cat, **row})
        return {"ok": True, "count": len(items[:limit]), "items": items[:limit]}
    items = search_keywords(query, limit=limit)
    return {"ok": True, "count": len(items), "items": items}


def handle_basis_search(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.basis_set import BasisSetClient

    query = str(payload.get("query") or "").strip().lower()
    family = str(payload.get("family") or "").strip() or None
    allow_network = bool(payload.get("allowNetwork", False))

    client = BasisSetClient()
    if not allow_network and not client._cache_file.exists():
        # Offline-first instant fallback so UI/tests never stall on external network timeouts
        client._metadata_cache = {
            "6-31g": {"display_name": "6-31G", "family": "pople", "description": "Valence double-zeta Pople basis set", "latest_version": "1", "versions": {"1": {"elements": ["1", "6", "7", "8", "9", "15", "16", "17"]}}},
            "6-31g_st_": {"display_name": "6-31G*", "family": "pople", "description": "Pople 6-31G with polarization on heavy atoms", "latest_version": "1", "versions": {"1": {"elements": ["1", "6", "7", "8", "9", "15", "16", "17"]}}},
            "6-31g_st__st_": {"display_name": "6-31G**", "family": "pople", "description": "Pople 6-31G(d,p) with polarization on all atoms", "latest_version": "1", "versions": {"1": {"elements": ["1", "6", "7", "8", "9", "15", "16", "17"]}}},
            "6-311+g_d,p_": {"display_name": "6-311+G(d,p)", "family": "pople", "description": "Triple-zeta Pople with diffuse + polarization", "latest_version": "1", "versions": {"1": {"elements": ["1", "6", "7", "8", "9", "15", "16", "17"]}}},
            "def2-svp": {"display_name": "def2-SVP", "family": "ahlrichs", "description": "Karlsruhe split-valence with polarization (organic & TM)", "latest_version": "1", "versions": {"1": {"elements": ["1", "6", "7", "8", "9", "15", "16", "17", "26", "29", "30", "46", "78"]}}},
            "def2-tzvp": {"display_name": "def2-TZVP", "family": "ahlrichs", "description": "Karlsruhe triple-zeta with polarization (SP/OPV standard)", "latest_version": "1", "versions": {"1": {"elements": ["1", "6", "7", "8", "9", "15", "16", "17", "26", "29", "30", "46", "78"]}}},
            "cc-pvdz": {"display_name": "cc-pVDZ", "family": "dunning", "description": "Correlation-consistent polarized valence double-zeta", "latest_version": "1", "versions": {"1": {"elements": ["1", "6", "7", "8", "9", "15", "16", "17"]}}},
            "cc-pvtz": {"display_name": "cc-pVTZ", "family": "dunning", "description": "Correlation-consistent polarized valence triple-zeta", "latest_version": "1", "versions": {"1": {"elements": ["1", "6", "7", "8", "9", "15", "16", "17"]}}},
            "lanl2dz": {"display_name": "LANL2DZ", "family": "lanl", "description": "Los Alamos effective core potential (ECP) with double-zeta", "latest_version": "1", "versions": {"1": {"elements": ["1", "6", "7", "8", "26", "29", "30", "46", "78", "79"]}}},
            "sdd": {"display_name": "SDD", "family": "stuttgart", "description": "Stuttgart/Dresden ECP basis set for heavy & transition metals", "latest_version": "1", "versions": {"1": {"elements": ["26", "27", "28", "29", "30", "44", "45", "46", "77", "78", "79"]}}},
        }

    items = client.list_basis_sets(family=family)
    if query:
        items = [
            it for it in items
            if query in str(it.get("name", "")).lower()
            or query in str(it.get("display_name", "")).lower()
            or query in str(it.get("family", "")).lower()
            or query in str(it.get("description", "")).lower()
        ]
    limit = int(payload.get("limit", 30))
    return {"ok": True, "count": len(items[:limit]), "items": items[:limit]}


def handle_audit_list(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.audit_log import get_audit_log_path, read_audit_entries

    limit = max(1, min(int(payload.get("limit", 25)), 200))
    try:
        res = read_audit_entries(limit=limit)
    except Exception:
        res = {"entries": [], "chain_valid": True}
    entries = res.get("entries", []) if isinstance(res, dict) else list(res)
    return {
        "ok": True,
        "path": str(res.get("audit_file") if isinstance(res, dict) and res.get("audit_file") else get_audit_log_path()),
        "chain_valid": bool(res.get("chain_valid", True)) if isinstance(res, dict) else True,
        "count": len(entries),
        "entries": entries,
    }


HANDLERS = {
    "doctor": handle_doctor,
    "gjf_generate": handle_gjf_generate,
    "log_parse": handle_log_parse,
    "diagnose": handle_diagnose,
    "postprocess_recipe": handle_postprocess_recipe,
    "keywords_search": handle_keywords_search,
    "basis_search": handle_basis_search,
    "audit_list": handle_audit_list,
}


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass

    try:
        _ensure_repo_on_path()
        raw = sys.stdin.read()
        req = json.loads(raw) if raw.strip() else {}
        action = str(req.get("action") or "").strip()
        payload = req.get("payload") if isinstance(req.get("payload"), dict) else {}
        handler = HANDLERS.get(action)
        if not handler:
            out = {"ok": False, "error": f"Unknown action: {action!r}"}
        else:
            out = handler(payload)
    except Exception as exc:
        out = {"ok": False, "error": str(exc)}

    sys.stdout.write(json.dumps(out, ensure_ascii=False))
    sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
