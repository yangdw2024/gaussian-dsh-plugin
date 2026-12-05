#!/usr/bin/env python3
"""Stateless JSON-over-stdio bridge for QuantChem Suite Antigravity Sidecar (v0.7.0).

Mission Control capabilities:
- Batch campaign scanning + peer-reviewer scientific consistency audit
- Self-healing .gjf recovery generator (l301 genecp, l502 xqc, l9999 calcfc, l103 cartesian, imag freq)
- Publication Supporting Information (SI_Bundle) exporter (XYZ appendix, tables, Methods draft)
- Safe batch `formchk` (.chk -> .fchk) & quantitative Multiwfn extractor (16M cube grid guard)
- Cross-platform toolchain & companion app radar (Gaussian, GaussView, Multiwfn, VMD, ORCA, GROMACS,
  RDKit, Open Babel, CalChem, MolForge, WaveCraft, MolNova, Origin)
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional


def _ensure_repo_on_path() -> Path:
    env_root = os.environ.get("QUANTCHEM_REPO_ROOT", "").strip()
    candidates: List[Path] = []
    if env_root:
        candidates.append(Path(env_root))
    here = Path(__file__).resolve()
    candidates.extend([
        here.parent.parent.parent.parent.parent,
        here.parent.parent.parent,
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
        "Set QUANTCHEM_REPO_ROOT or re-run install.ps1 / install.sh."
    )


ALLOWED_WAVEFUNCTION_SUFFIXES = {".fchk", ".fch", ".wfn", ".wfx", ".molden"}
MAX_CUBE_GRID_POINTS = 16_000_000

GRID_PRESETS: Dict[str, Dict[str, Any]] = {
    "coarse": {"code": 1, "axis": 80, "total": 512_000},
    "medium": {"code": 2, "axis": 150, "total": 3_375_000},
    "fine": {"code": 3, "axis": 240, "total": 13_824_000},
}


def _probe_companions() -> Dict[str, Dict[str, Any]]:
    from backend.config import settings

    checks = {
        "gaussview": ("gview", "gview.exe", "gv"),
        "orca": ("orca",),
        "gromacs": ("gmx", "gmx_mpi", "gmx_d"),
        "calchem": ("calchem", "calchem-cli"),
        "molforge": ("molforge",),
        "wavecraft": ("wavecraft", "wavecraft-cli"),
        "molnova": ("molnova",),
        "origin": ("Origin64", "Origin964", "Origin"),
    }
    out: Dict[str, Dict[str, Any]] = {}
    for key, names in checks.items():
        hit = os.environ.get(f"QUANTCHEM_{key.upper()}_EXE", "").strip() or None
        if hit and not Path(hit).exists():
            hit = None
        if not hit:
            for n in names:
                found = shutil.which(n)
                if found:
                    hit = found
                    break
        # Sibling GaussView next to g16 executable
        if key == "gaussview" and not hit:
            g16_exe = getattr(settings, "gaussian_exe", None)
            if g16_exe:
                gv_cand = Path(g16_exe).resolve().parent / ("gview.exe" if os.name == "nt" else "gview")
                if gv_cand.exists():
                    hit = str(gv_cand)
        out[key] = {"found": bool(hit), "path": hit}
    return out


def handle_campaign_scan(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.campaign_scanner import scan_campaign_folder
    from backend.scientific_auditor import audit_campaign

    folder_path = str(payload.get("folderPath") or "").strip()
    if not folder_path:
        return {"ok": False, "error": "Please select or provide a folder containing Gaussian .log/.out files."}
    recursive = bool(payload.get("recursive", True))
    max_files = max(1, min(int(payload.get("maxFiles", 120)), 300))
    data = scan_campaign_folder(folder_path, recursive=recursive, max_files=max_files)
    audit = audit_campaign(data)
    return {"ok": True, **data, "audit": audit}


def handle_auto_heal(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.auto_healer import generate_healed_gjf

    log_path = str(payload.get("logPath") or "").strip()
    if not log_path:
        return {"ok": False, "error": "Missing logPath for auto-heal."}
    strategy = str(payload.get("strategy") or "auto").strip()
    mem = str(payload.get("mem") or "8GB").strip() or "8GB"
    nproc = int(payload.get("nproc", 8))
    heavy_basis = str(payload.get("heavyBasis") or "SDD").strip() or "SDD"
    res = generate_healed_gjf(
        log_path,
        strategy=strategy,
        mem=mem,
        nproc=nproc,
        heavy_basis=heavy_basis,
    )
    if payload.get("saveToDisk"):
        out_path = Path(str(payload.get("outputPath") or res["suggestedPath"])).expanduser().resolve()
        if out_path.suffix.lower() not in {".gjf", ".com"}:
            return {"ok": False, "error": "Healed output path must end with .gjf or .com."}
        out_path.write_text(res["content"], encoding="utf-8")
        res["savedPath"] = str(out_path)
    return res


def handle_export_si(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.campaign_scanner import scan_campaign_folder
    from backend.si_exporter import build_si_bundle

    folder_path = str(payload.get("folderPath") or "").strip()
    if not folder_path:
        return {"ok": False, "error": "Please select a campaign folder first."}
    recursive = bool(payload.get("recursive", True))
    write_to_disk = bool(payload.get("writeToDisk", False))
    camp = scan_campaign_folder(folder_path, recursive=recursive, max_files=200)
    return build_si_bundle(camp, write_to_disk=write_to_disk)


def handle_doctor(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.doctor import run_doctor

    check_path = (payload.get("checkPath") or "").strip() or None
    report = run_doctor(check_path=check_path)
    report["companions"] = _probe_companions()
    return {"ok": True, "report": report}


def handle_run_formchk(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.config import settings
    from backend.encoding_utils import decode_bytes_smart

    chk_raw = str(payload.get("chkPath") or "").strip()
    if not chk_raw:
        return {"ok": False, "error": "Missing chkPath."}
    chk_path = Path(chk_raw).expanduser().resolve()
    if not chk_path.exists() or not chk_path.is_file() or chk_path.suffix.lower() != ".chk":
        return {"ok": False, "error": f"Valid .chk file not found: {chk_path}"}
    formchk_exe = getattr(settings, "formchk_exe", None)
    if not formchk_exe or not Path(formchk_exe).exists():
        return {"ok": False, "error": "formchk executable not found on this machine."}

    fchk_path = chk_path.with_suffix(".fchk")
    t0 = time.time()
    proc = subprocess.run(
        [str(formchk_exe), str(chk_path), str(fchk_path)],
        cwd=str(chk_path.parent),
        stdin=subprocess.DEVNULL,
        capture_output=True,
        timeout=90,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    out_txt, _ = decode_bytes_smart((proc.stdout or b"") + (proc.stderr or b""))
    if proc.returncode != 0 or not fchk_path.exists():
        return {"ok": False, "error": f"formchk failed (exit={proc.returncode}): {out_txt.strip()[:400]}"}
    return {
        "ok": True,
        "fchkPath": str(fchk_path),
        "sizeBytes": fchk_path.stat().st_size,
        "elapsedSec": round(time.time() - t0, 2),
    }


def handle_batch_formchk(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.config import settings

    folder_raw = str(payload.get("folderPath") or "").strip()
    if not folder_raw:
        return {"ok": False, "error": "Please select a campaign folder first."}
    root = Path(folder_raw).expanduser().resolve()
    if not root.is_dir():
        return {"ok": False, "error": f"Folder not found: {root}"}
    formchk_exe = getattr(settings, "formchk_exe", None)
    if not formchk_exe or not Path(formchk_exe).exists():
        return {"ok": False, "error": "formchk executable not found on this machine."}

    recursive = bool(payload.get("recursive", True))
    chk_files = sorted(
        (p for p in (root.rglob("*.chk") if recursive else root.glob("*.chk")) if p.is_file()),
        key=lambda x: str(x).lower(),
    )
    converted: List[str] = []
    skipped: List[str] = []
    failed: List[Dict[str, str]] = []
    for cf in chk_files:
        if cf.with_suffix(".fchk").exists() or cf.with_suffix(".fch").exists():
            skipped.append(cf.name)
            continue
        r = handle_run_formchk({"chkPath": str(cf)})
        if r.get("ok"):
            converted.append(r["fchkPath"])
        else:
            failed.append({"file": cf.name, "error": str(r.get("error", "failed"))})

    return {
        "ok": True,
        "totalChk": len(chk_files),
        "convertedCount": len(converted),
        "skippedCount": len(skipped),
        "failedCount": len(failed),
        "converted": converted,
        "failed": failed,
    }


def _parse_multiwfn_metrics(stdout_text: str) -> Dict[str, Any]:
    metrics: Dict[str, Any] = {}
    m_homo = re.search(r"Orbital\s+\d+\s+is HOMO,\s*energy:\s*(-?[\d.]+)\s*a\.u\.\s*(-?[\d.]+)\s*eV", stdout_text)
    if m_homo:
        metrics["homo_ev"] = float(m_homo.group(2))
    m_lumo = re.search(r"Orbital\s+\d+\s+is LUMO,\s*energy:\s*(-?[\d.]+)\s*a\.u\.\s*(-?[\d.]+)\s*eV", stdout_text)
    if m_lumo:
        metrics["lumo_ev"] = float(m_lumo.group(2))
    m_gap = re.search(r"HOMO-LUMO gap:\s*[\d.]+\s*a\.u\.\s*([\d.]+)\s*eV", stdout_text)
    if m_gap:
        metrics["gap_ev"] = float(m_gap.group(1))
    m_mpp = re.search(r"Molecular planarity parameter \(MPP\)\s*:\s*([\d.]+)\s*Angstrom", stdout_text)
    if m_mpp:
        metrics["mpp_angstrom"] = float(m_mpp.group(1))
    m_sdp = re.search(r"Span of deviation from plane \(SDP\)\s*:\s*([\d.]+)\s*Angstrom", stdout_text)
    if m_sdp:
        metrics["sdp_angstrom"] = float(m_sdp.group(1))
    m_vmin = re.search(r"Minimal value:\s*(-?[\d.]+)\s*kcal/mol\s+Maximal value:\s*(-?[\d.]+)\s*kcal/mol", stdout_text)
    if m_vmin:
        metrics["esp_min_kcal"] = float(m_vmin.group(1))
        metrics["esp_max_kcal"] = float(m_vmin.group(2))
    m_mpi = re.search(r"Molecular polarity index \(MPI\):\s*([\d.]+)\s*eV\s*\(\s*([\d.]+)\s*kcal/mol\)", stdout_text)
    if m_mpi:
        metrics["mpi_kcal"] = float(m_mpi.group(2))
    return metrics


def handle_postprocess_recipe(payload: Dict[str, Any]) -> Dict[str, Any]:
    kind = str(payload.get("kind") or "esp").strip().lower()
    grid = str(payload.get("grid") or "medium").strip().lower()
    if grid not in GRID_PRESETS:
        grid = "medium"
    nx, ny, nz = payload.get("nx"), payload.get("ny"), payload.get("nz")
    if nx is not None and ny is not None and nz is not None:
        nx_i, ny_i, nz_i = int(nx), int(ny), int(nz)
        if nx_i <= 0 or ny_i <= 0 or nz_i <= 0:
            return {"ok": False, "error": "Grid dimensions must be positive integers."}
        total_points = nx_i * ny_i * nz_i
        axis_desc = f"{nx_i} x {ny_i} x {nz_i}"
    else:
        axis = GRID_PRESETS[grid]["axis"]
        nx_i = ny_i = nz_i = axis
        total_points = GRID_PRESETS[grid]["total"]
        axis_desc = f"{axis} x {axis} x {axis}"

    within_limit = total_points <= MAX_CUBE_GRID_POINTS
    grid_guard = {
        "preset": grid,
        "dimensions": axis_desc,
        "total_points": total_points,
        "max_grid_points": MAX_CUBE_GRID_POINTS,
        "within_limit": within_limit,
        "estimated_ascii_cube_mb": round((total_points * 14.0) / (1024 * 1024), 2),
        "recommendation": (
            "Within 16M cube grid safety budget."
            if within_limit
            else f"Blocked: {total_points:,} pts exceeds 16,000,000-point safety guard."
        ),
    }
    gcode = GRID_PRESETS[grid]["code"]
    mo_index = str(payload.get("moIndex") or "h").strip() or "h"
    if kind == "mo_levels":
        mw_input = "0\nq\n"
    elif kind == "mpp":
        mw_input = "100\n21\nMPP\nh\ny\n\nq\n"
    elif kind == "esp":
        mw_input = f"12\n0\n-1\nq\n"
    elif kind == "orbitals":
        mw_input = f"5\n4\n{mo_index}\n{gcode}\n2\n0\nq\n"
    elif kind == "rdg":
        mw_input = f"20\n1\n{gcode}\n3\n0\nq\n"
    else:
        return {"ok": False, "error": f"Unsupported postprocess kind: {kind!r}"}

    return {
        "ok": True,
        "kind": kind,
        "grid_guard": grid_guard,
        "multiwfn_input": mw_input if within_limit else "",
    }


def handle_postprocess_run(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.config import settings
    from backend.encoding_utils import decode_bytes_smart

    wf_raw = str(payload.get("filePath") or "").strip()
    if not wf_raw:
        return {"ok": False, "error": "Missing wavefunction file path (.fchk/.fch/.wfn/.molden)."}
    wf_path = Path(wf_raw).expanduser().resolve()
    if not wf_path.exists() or wf_path.suffix.lower() not in ALLOWED_WAVEFUNCTION_SUFFIXES:
        return {"ok": False, "error": f"Valid wavefunction file not found: {wf_path}"}

    recipe = handle_postprocess_recipe(payload)
    if not recipe.get("ok"):
        return recipe
    if not recipe["grid_guard"]["within_limit"]:
        return {"ok": False, "error": recipe["grid_guard"]["recommendation"], "grid_guard": recipe["grid_guard"]}

    mw_exe = getattr(settings, "multiwfn_exe", None)
    if not mw_exe or not Path(mw_exe).exists():
        return {"ok": False, "error": "Multiwfn executable not detected on this machine."}

    out_dir = wf_path.parent / f"{wf_path.stem}_postprocess"
    out_dir.mkdir(parents=True, exist_ok=True)
    kind = recipe["kind"]
    t0 = time.time()
    proc = subprocess.run(
        [str(mw_exe), str(wf_path)],
        cwd=str(out_dir),
        input=recipe["multiwfn_input"].encode("utf-8"),
        capture_output=True,
        timeout=180,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    mw_out, _ = decode_bytes_smart((proc.stdout or b"") + (proc.stderr or b""))
    (out_dir / f"{wf_path.stem}_{kind}.log").write_text(mw_out, encoding="utf-8")
    return {
        "ok": proc.returncode == 0,
        "exitCode": proc.returncode,
        "elapsedSec": round(time.time() - t0, 2),
        "outDir": str(out_dir),
        "metrics": _parse_multiwfn_metrics(mw_out),
        "stdoutTail": "\n".join(mw_out.splitlines()[-30:]),
        "grid_guard": recipe["grid_guard"],
    }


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


def handle_resolve_app(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Resolve an allowed scientific desktop app executable path for safe launching."""
    from backend.config import settings

    app_id = str(payload.get("app") or "").strip().lower()
    comps = _probe_companions()
    if app_id in comps and comps[app_id]["found"]:
        return {"ok": True, "app": app_id, "exe": comps[app_id]["path"]}
    if app_id == "vmd" and getattr(settings, "vmd_exe", None) and Path(settings.vmd_exe).exists():
        return {"ok": True, "app": "vmd", "exe": str(settings.vmd_exe)}
    if app_id == "multiwfn" and getattr(settings, "multiwfn_exe", None) and Path(settings.multiwfn_exe).exists():
        return {"ok": True, "app": "multiwfn", "exe": str(settings.multiwfn_exe)}
    return {"ok": False, "error": f"Desktop app '{app_id}' is not detected on this machine."}


HANDLERS = {
    "campaign_scan": handle_campaign_scan,
    "auto_heal": handle_auto_heal,
    "export_si": handle_export_si,
    "doctor": handle_doctor,
    "run_formchk": handle_run_formchk,
    "batch_formchk": handle_batch_formchk,
    "postprocess_recipe": handle_postprocess_recipe,
    "postprocess_run": handle_postprocess_run,
    "audit_list": handle_audit_list,
    "resolve_app": handle_resolve_app,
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
