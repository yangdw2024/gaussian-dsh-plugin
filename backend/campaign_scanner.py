"""Batch Gaussian campaign scanner, 3D geometry & opt-trajectory extractor.

Zero external dependencies (Python stdlib + backend.gaussian_output/keywords).
Designed for OPV / organic / catalytic multi-molecule calculation directories:
- Scans .log/.out files in a folder and pairs sibling .gjf/.chk/.fchk/.png files
- Builds Excel-safe CSV (formula-injection neutralized) & Markdown SI tables
- Extracts final 3D Cartesian coordinates + covalent bonds + dipole vector
- Extracts optimization step-by-step energy & force convergence trajectories
"""
from __future__ import annotations

import csv
import io
import math
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from .encoding_utils import read_text_smart
from .gaussian_output import HARTREE_TO_EV, HARTREE_TO_KCAL_MOL, output_to_dict, parse_gaussian_log
from .keywords import diagnose_error_text
from .structure_reader import _ATNUM_MAP

MAX_SCAN_FILE_BYTES = 80 * 1024 * 1024  # 80 MiB cap per log file

# Standard covalent radii (Angstrom) for fast bond inference in 3D preview
_COVALENT_RADII: Dict[str, float] = {
    "H": 0.31, "He": 0.28,
    "Li": 1.28, "Be": 0.96, "B": 0.84, "C": 0.76, "N": 0.71, "O": 0.66, "F": 0.57,
    "Na": 1.66, "Mg": 1.41, "Al": 1.21, "Si": 1.11, "P": 1.07, "S": 1.05, "Cl": 1.02,
    "K": 2.03, "Ca": 1.76, "Ti": 1.60, "Cr": 1.39, "Mn": 1.39, "Fe": 1.32, "Co": 1.26,
    "Ni": 1.24, "Cu": 1.32, "Zn": 1.22, "Ga": 1.22, "Ge": 1.20, "As": 1.19, "Se": 1.20,
    "Br": 1.20, "Ru": 1.46, "Rh": 1.42, "Pd": 1.39, "Ag": 1.45, "Cd": 1.44, "Sn": 1.39,
    "Te": 1.38, "I": 1.39, "Ir": 1.41, "Pt": 1.36, "Au": 1.36,
}

_IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp"}


def _neutralize_csv_cell(val: Any) -> str:
    s = "" if val is None else str(val)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        # Allow negative numbers like -5.321 without quoting
        if s[0] == "-" and re.fullmatch(r"-\d+(?:\.\d+)?(?:[eE][+-]?\d+)?", s):
            return s
        return "'" + s
    return s


def _fmt_num(val: Optional[float], digits: int = 3) -> str:
    if val is None:
        return ""
    try:
        return f"{float(val):.{digits}f}"
    except (TypeError, ValueError):
        return ""


def _build_csv_and_markdown(molecules: List[Dict[str, Any]]) -> Tuple[str, str]:
    headers = [
        "Molecule", "Status", "Method", "Basis",
        "SCF_Energy_au", "HOMO_eV", "LUMO_eV", "Gap_eV",
        "Dipole_D", "Imag_Freqs", "Stationary", "Gibbs_au",
        "S1_eV", "S1_nm", "S1_f", "Opt_Steps", "Has_FCHK", "Error",
    ]
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(headers)

    md_lines = [
        "| Molecule | Status | Method/Basis | HOMO (eV) | LUMO (eV) | Gap (eV) | Dipole (D) | Imag | S1 (nm / f) | Gibbs (a.u.) |",
        "| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
    ]

    for m in molecules:
        status_str = "Normal" if m.get("normal_termination") else "Error"
        s1_str = ""
        if m.get("s1_nm") is not None:
            s1_str = f"{_fmt_num(m.get('s1_nm'), 1)} / {_fmt_num(m.get('s1_f'), 3)}"
        row = [
            m.get("stem", ""),
            status_str,
            m.get("method") or "",
            m.get("basis") or "",
            _fmt_num(m.get("final_energy"), 6),
            _fmt_num(m.get("homo_ev"), 3),
            _fmt_num(m.get("lumo_ev"), 3),
            _fmt_num(m.get("gap_ev"), 3),
            _fmt_num(m.get("dipole_debye"), 3),
            m.get("imag_count", 0),
            m.get("stationary_character") or "",
            _fmt_num(m.get("gibbs_energy"), 6),
            _fmt_num(m.get("s1_ev"), 3),
            _fmt_num(m.get("s1_nm"), 1),
            _fmt_num(m.get("s1_f"), 4),
            "" if m.get("opt_steps") is None else m.get("opt_steps"),
            "Yes" if m.get("has_fchk") else "No",
            m.get("error_message") or "",
        ]
        writer.writerow([_neutralize_csv_cell(x) for x in row])

        mb = "/".join([x for x in (m.get("method"), m.get("basis")) if x]) or "-"
        md_lines.append(
            f"| {m.get('stem', '')} | {status_str} | {mb} | "
            f"{_fmt_num(m.get('homo_ev'), 3) or '-'} | "
            f"{_fmt_num(m.get('lumo_ev'), 3) or '-'} | "
            f"{_fmt_num(m.get('gap_ev'), 3) or '-'} | "
            f"{_fmt_num(m.get('dipole_debye'), 3) or '-'} | "
            f"{m.get('imag_count', 0)} | "
            f"{s1_str or '-'} | "
            f"{_fmt_num(m.get('gibbs_energy'), 6) or '-'} |"
        )

    return buf.getvalue(), "\n".join(md_lines)


def _find_siblings(log_file: Path) -> Dict[str, Any]:
    parent = log_file.parent
    stem = log_file.stem
    chk_path = next((p for p in (parent / f"{stem}.chk",) if p.exists()), None)
    fchk_path = next((p for p in (parent / f"{stem}.fchk", parent / f"{stem}.fch") if p.exists()), None)
    gjf_path = next((p for p in (parent / f"{stem}.gjf", parent / f"{stem}.com") if p.exists()), None)

    images: List[str] = []
    # Check same folder and dedicated <stem>_postprocess or <stem> subfolder
    search_dirs = [parent]
    for sub in (parent / f"{stem}_postprocess", parent / stem):
        if sub.is_dir():
            search_dirs.append(sub)
    stem_low = stem.lower()
    seen: set[str] = set()
    for sdir in search_dirs:
        try:
            for item in sorted(sdir.iterdir()):
                if not item.is_file() or item.suffix.lower() not in _IMAGE_SUFFIXES:
                    continue
                if sdir == parent and stem_low not in item.name.lower():
                    continue
                s = str(item)
                if s not in seen:
                    seen.add(s)
                    images.append(s)
        except OSError:
            continue
    return {
        "has_chk": chk_path is not None,
        "chk_path": str(chk_path) if chk_path else None,
        "has_fchk": fchk_path is not None,
        "fchk_path": str(fchk_path) if fchk_path else None,
        "has_gjf": gjf_path is not None,
        "gjf_path": str(gjf_path) if gjf_path else None,
        "images": images[:24],
    }


def scan_campaign_folder(
    folder_path: str,
    recursive: bool = True,
    max_files: int = 100,
) -> Dict[str, Any]:
    """Recursively scan a directory of Gaussian .log/.out outputs and build a comparison campaign."""
    root = Path(folder_path).expanduser().resolve()
    if not root.exists() or not root.is_dir():
        raise FileNotFoundError(f"Campaign folder not found: {root}")

    pattern_iter = root.rglob("*") if recursive else root.iterdir()
    log_files: List[Path] = []
    for p in pattern_iter:
        if not p.is_file():
            continue
        if p.suffix.lower() in {".log", ".out"}:
            # Skip obvious non-Gaussian logs inside hidden/cache/node_modules folders
            parts_low = {part.lower() for part in p.parts}
            if parts_low & {"node_modules", ".git", "__pycache__", ".venv", ".pytest_cache"}:
                continue
            log_files.append(p)
    log_files.sort(key=lambda x: str(x).lower())

    total_found = len(log_files)
    truncated = total_found > max_files
    log_files = log_files[:max_files]

    molecules: List[Dict[str, Any]] = []
    skipped_non_gaussian = 0
    for lf in log_files:
        try:
            size = lf.stat().st_size
            if size == 0 or size > MAX_SCAN_FILE_BYTES:
                continue
            content, _ = read_text_smart(lf)
            # Quick check: must look like a Gaussian log/out
            if not any(
                marker in content
                for marker in (
                    "Gaussian", "SCF Done:", "Normal termination", "Error termination",
                    "Standard orientation:", "Input orientation:", "Entering Link 1",
                )
            ):
                skipped_non_gaussian += 1
                continue
            parsed = parse_gaussian_log(content, filename=lf.name)
            d = output_to_dict(parsed)
            sib = _find_siblings(lf)
            s1 = d["excited_states"][0] if d.get("excited_states") else {}
            imag_list = d.get("imaginary_frequencies") or []

            tail = "\n".join(content.splitlines()[-60:])
            diag_q = parsed.error_message or ""
            if imag_list:
                diag_q = f"{diag_q}\nimaginary frequency"
            diags = (
                diagnose_error_text(diag_q, tail)
                if (not parsed.normal_termination or imag_list)
                else []
            )

            molecules.append({
                "stem": lf.stem,
                "filename": lf.name,
                "rel_path": str(lf.relative_to(root)),
                "log_path": str(lf),
                "size_kb": round(size / 1024.0, 1),
                "normal_termination": bool(d.get("normal_termination")),
                "is_simulated": bool(d.get("is_simulated")),
                "error_message": d.get("error_message"),
                "method": d.get("method"),
                "basis": d.get("basis"),
                "calculation_type": d.get("calculation_type"),
                "atom_count": d.get("atom_count"),
                "charge": d.get("charge"),
                "multiplicity": d.get("multiplicity"),
                "final_energy": d.get("final_energy"),
                "scf_energy": d.get("scf_energy"),
                "homo_ev": d.get("homo_energy_ev"),
                "lumo_ev": d.get("lumo_energy_ev"),
                "gap_ev": d.get("homo_lumo_gap_ev"),
                "dipole_debye": d.get("dipole_moment"),
                "imag_count": len(imag_list),
                "imaginary_frequencies": imag_list,
                "stationary_character": d.get("stationary_point_character"),
                "zpe_energy": d.get("total_zpe_energy"),
                "gibbs_energy": d.get("total_free_energy"),
                "opt_steps": d.get("opt_steps"),
                "opt_converged": d.get("opt_converged"),
                "s1_ev": s1.get("energy_ev"),
                "s1_nm": s1.get("wavelength_nm"),
                "s1_f": s1.get("oscillator_strength"),
                "diagnoses": diags[:3],
                **sib,
            })
        except Exception:
            continue

    normal_cnt = sum(1 for m in molecules if m["normal_termination"])
    failed_cnt = sum(1 for m in molecules if not m["normal_termination"])
    imag_cnt = sum(1 for m in molecules if m["imag_count"] > 0)
    fchk_cnt = sum(1 for m in molecules if m["has_fchk"])
    csv_text, md_table = _build_csv_and_markdown(molecules)

    return {
        "folder": str(root),
        "recursive": recursive,
        "truncated": truncated,
        "total_scanned_files": total_found,
        "skipped_non_gaussian": skipped_non_gaussian,
        "summary": {
            "total": len(molecules),
            "normal": normal_cnt,
            "failed": failed_cnt,
            "imag_warning": imag_cnt,
            "has_fchk": fchk_cnt,
            "missing_fchk": len(molecules) - fchk_cnt,
        },
        "molecules": molecules,
        "csv_text": csv_text,
        "markdown_table": md_table,
    }


def _extract_last_orientation_from_log(content: str) -> List[Dict[str, Any]]:
    """Extract the final Standard/Input orientation Cartesian coordinates from a Gaussian log."""
    lines = content.splitlines()
    last_header_idx = -1
    for i, ln in enumerate(lines):
        if "Standard orientation:" in ln or "Input orientation:" in ln or "Z-Matrix orientation:" in ln:
            last_header_idx = i
    if last_header_idx < 0:
        return []
    # Find the dashed lines after header: first dashed line, column titles, second dashed line, then coords until third dashed line
    dash_count = 0
    atoms: List[Dict[str, Any]] = []
    for ln in lines[last_header_idx + 1:]:
        s = ln.strip()
        if s.startswith("-----"):
            dash_count += 1
            if dash_count == 3:
                break
            continue
        if dash_count == 2:
            parts = s.split()
            if len(parts) >= 6:
                try:
                    atnum = int(parts[1])
                    x, y, z = float(parts[3]), float(parts[4]), float(parts[5])
                    elem = _ATNUM_MAP.get(atnum, "X")
                    atoms.append({"element": elem, "atnum": atnum, "x": x, "y": y, "z": z})
                except ValueError:
                    continue
    return atoms


def _extract_atoms_from_gjf_or_xyz(content: str, suffix: str) -> List[Dict[str, Any]]:
    lines = [ln.strip() for ln in content.splitlines()]
    atoms: List[Dict[str, Any]] = []
    coord_re = re.compile(r"^([A-Za-z]{1,2}|\d{1,3})\s+(-?[\d.]+(?:[eE][+-]?\d+)?)\s+(-?[\d.]+(?:[eE][+-]?\d+)?)\s+(-?[\d.]+(?:[eE][+-]?\d+)?)")
    start = 0
    if suffix == ".xyz" and lines and lines[0].isdigit():
        start = 2
    for ln in lines[start:]:
        m = coord_re.match(ln)
        if not m:
            continue
        raw_el = m.group(1)
        elem = _ATNUM_MAP.get(int(raw_el), "X") if raw_el.isdigit() else raw_el.capitalize()
        atoms.append({
            "element": elem,
            "x": float(m.group(2)),
            "y": float(m.group(3)),
            "z": float(m.group(4)),
        })
    return atoms


def _infer_bonds(atoms: List[Dict[str, Any]], max_atoms_for_bonds: int = 450) -> List[Tuple[int, int]]:
    n = len(atoms)
    if n < 2 or n > max_atoms_for_bonds:
        return []
    bonds: List[Tuple[int, int]] = []
    radii = [_COVALENT_RADII.get(a["element"], 0.77) for a in atoms]
    for i in range(n):
        ai = atoms[i]
        xi, yi, zi, ri = ai["x"], ai["y"], ai["z"], radii[i]
        for j in range(i + 1, n):
            aj = atoms[j]
            dx = xi - aj["x"]
            if abs(dx) > 2.6:
                continue
            dy = yi - aj["y"]
            if abs(dy) > 2.6:
                continue
            dz = zi - aj["z"]
            if abs(dz) > 2.6:
                continue
            d2 = dx * dx + dy * dy + dz * dz
            cutoff = ri + radii[j] + 0.42
            if 0.16 <= d2 <= cutoff * cutoff:
                bonds.append((i, j))
    return bonds


def _extract_opt_trajectory(content: str) -> List[Dict[str, Any]]:
    """Extract optimization step energies and forces from a Gaussian log."""
    scf_pat = re.compile(r"SCF Done:\s+E\([^)]+\)\s*=\s*(-?[\d.]+)")
    max_f_pat = re.compile(r"Maximum Force\s+([\d.]+)\s+([\d.]+)\s+(YES|NO)")
    rms_f_pat = re.compile(r"RMS\s+Force\s+([\d.]+)\s+([\d.]+)\s+(YES|NO)")

    # Split by optimization step markers or collect SCF Done values
    steps: List[Dict[str, Any]] = []
    scfs = [float(m.group(1)) for m in scf_pat.finditer(content)]
    max_fs = [(float(m.group(1)), m.group(3) == "YES") for m in max_f_pat.finditer(content)]
    rms_fs = [(float(m.group(1)), m.group(3) == "YES") for m in rms_f_pat.finditer(content)]

    if not scfs:
        return []
    e_min = min(scfs)
    for idx, e_au in enumerate(scfs, start=1):
        mf = max_fs[idx - 1] if idx - 1 < len(max_fs) else (None, None)
        rf = rms_fs[idx - 1] if idx - 1 < len(rms_fs) else (None, None)
        steps.append({
            "step": idx,
            "energy_au": round(e_au, 6),
            "rel_kcal": round((e_au - e_min) * HARTREE_TO_KCAL_MOL, 3),
            "max_force": mf[0],
            "max_force_ok": mf[1],
            "rms_force": rf[0],
            "rms_force_ok": rf[1],
        })
    return steps


def _extract_dipole_vector(content: str) -> Optional[Dict[str, float]]:
    pat = re.compile(
        r"Dipole moment \(field-independent basis, Debye\):\s*\n\s*"
        r"X=\s*(-?[\d.]+)\s+Y=\s*(-?[\d.]+)\s+Z=\s*(-?[\d.]+)\s+Tot=\s*([\d.]+)"
    )
    matches = list(pat.finditer(content))
    if not matches:
        return None
    m = matches[-1]
    return {
        "x": float(m.group(1)),
        "y": float(m.group(2)),
        "z": float(m.group(3)),
        "tot": float(m.group(4)),
    }


def _compute_formula(atoms: List[Dict[str, Any]]) -> str:
    counts: Dict[str, int] = {}
    for a in atoms:
        el = a["element"]
        counts[el] = counts.get(el, 0) + 1
    order = ["C", "H"] + sorted(k for k in counts if k not in ("C", "H"))
    parts = []
    for el in order:
        if el in counts:
            parts.append(f"{el}{counts[el] if counts[el] > 1 else ''}")
    return "".join(parts)


def inspect_molecule_detail(file_path: str) -> Dict[str, Any]:
    """Deep inspection of a single .log/.out/.gjf/.xyz file: 3D geometry, bonds, opt curve, dipole, images."""
    target = Path(file_path).expanduser().resolve()
    if not target.exists() or not target.is_file():
        raise FileNotFoundError(f"File not found: {target}")
    size = target.stat().st_size
    if size > MAX_SCAN_FILE_BYTES:
        raise ValueError(f"File exceeds 80 MiB safety limit ({size} bytes).")

    content, enc = read_text_smart(target)
    suffix = target.suffix.lower()

    parsed_dict: Dict[str, Any] = {}
    diagnoses: List[Dict[str, Any]] = []
    opt_curve: List[Dict[str, Any]] = []
    dipole_vec: Optional[Dict[str, float]] = None

    if suffix in {".log", ".out"}:
        parsed = parse_gaussian_log(content, filename=target.name)
        parsed_dict = output_to_dict(parsed)
        atoms = _extract_last_orientation_from_log(content)
        opt_curve = _extract_opt_trajectory(content)
        dipole_vec = _extract_dipole_vector(content)
        tail = "\n".join(content.splitlines()[-80:])
        diag_q = parsed.error_message or ""
        if parsed.imaginary_frequencies:
            diag_q = f"{diag_q}\nimaginary frequency"
        if not parsed.normal_termination or parsed.imaginary_frequencies:
            diagnoses = diagnose_error_text(diag_q, tail)
    elif suffix in {".gjf", ".com", ".xyz"}:
        atoms = _extract_atoms_from_gjf_or_xyz(content, suffix)
        parsed_dict = {"filename": target.name, "atom_count": len(atoms)}
    else:
        raise ValueError(f"Unsupported molecule file extension: {suffix}")

    bonds = _infer_bonds(atoms)
    sib = _find_siblings(target)
    return {
        "file_path": str(target),
        "stem": target.stem,
        "encoding": enc,
        "formula": _compute_formula(atoms),
        "atom_count": len(atoms),
        "atoms": atoms,
        "bonds": bonds,
        "dipole_vector": dipole_vec,
        "opt_curve": opt_curve,
        "parsed": parsed_dict,
        "diagnoses": diagnoses,
        **sib,
    }
