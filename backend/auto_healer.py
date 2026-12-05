"""Self-healing Gaussian input (.gjf) recovery generator.

Given a failed or imaginary-frequency Gaussian .log/.out file:
1. Extracts the last valid Cartesian orientation (falling back to input coordinates)
2. Infers charge, multiplicity, original method/basis, and element set
3. Applies targeted scientific recovery strategies:
   - l301 + heavy elements (Z > 36, e.g. I/Pd/Pt/Ir) -> mixed `genecp` with SDD/def2-TZVP + ECP block
   - l502 -> `scf=(xqc,maxcycle=256)`
   - l9999 -> `opt=(maxcycles=150,calcfc) int=ultrafine`
   - l103 (FormBX) -> `opt=cartesian`
   - imag_freq -> `opt=(tight,calcfc) int=ultrafine freq`
4. Validates the healed .gjf with `validate_gjf` before returning.
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

from .campaign_scanner import _extract_last_orientation_from_log
from .encoding_utils import read_text_smart
from .gaussian_input import validate_gjf
from .gaussian_output import parse_gaussian_log
from .scientific_auditor import _HEAVY_ELEMENTS, _extract_route_flags, _infer_error_code


def _extract_input_coords_fallback(content: str) -> List[Dict[str, Any]]:
    """Fallback when Gaussian failed in l301 before printing Standard orientation (reads Symbolic Z-matrix)."""
    lines = content.splitlines()
    start_idx = -1
    for i, ln in enumerate(lines):
        if "Symbolic Z-matrix:" in ln:
            start_idx = i
            break
    if start_idx < 0:
        return []
    atoms: List[Dict[str, Any]] = []
    coord_re = re.compile(r"^\s*([A-Za-z]{1,2})\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)")
    for ln in lines[start_idx + 1 : start_idx + 600]:
        s = ln.strip()
        if not s:
            if atoms:
                break
            continue
        m = coord_re.match(ln)
        if m:
            atoms.append({
                "element": m.group(1).capitalize(),
                "x": float(m.group(2)),
                "y": float(m.group(3)),
                "z": float(m.group(4)),
            })
        elif atoms and not s.startswith("Charge"):
            break
    return atoms


def generate_healed_gjf(
    log_path: str,
    *,
    strategy: str = "auto",
    mem: str = "8GB",
    nproc: int = 8,
    heavy_basis: str = "SDD",
) -> Dict[str, Any]:
    """Generate a validated self-healed .gjf recovery input from a failed/imag Gaussian log."""
    target = Path(log_path).expanduser().resolve()
    if not target.exists() or not target.is_file():
        raise FileNotFoundError(f"Log file not found: {target}")

    content, _ = read_text_smart(target)
    parsed = parse_gaussian_log(content, filename=target.name)
    rf = _extract_route_flags(str(target))

    atoms = _extract_last_orientation_from_log(content)
    coord_source = "final_orientation"
    if not atoms:
        atoms = _extract_input_coords_fallback(content)
        coord_source = "symbolic_zmatrix_input"
    if not atoms:
        raise ValueError(f"No Cartesian coordinates found in {target.name}; cannot build healed .gjf.")

    charge = parsed.charge if parsed.charge is not None else 0
    mult = parsed.multiplicity if parsed.multiplicity is not None else 1
    method = (parsed.method or "B3LYP").lstrip("RUru") or "B3LYP"
    orig_basis = parsed.basis or "6-31G(d,p)"

    elements: List[str] = []
    seen_el: Set[str] = set()
    for a in atoms:
        el = a["element"]
        if el not in seen_el:
            seen_el.add(el)
            elements.append(el)
    heavy_present = [el for el in elements if el in _HEAVY_ELEMENTS]
    light_present = [el for el in elements if el not in _HEAVY_ELEMENTS]

    detected_code = strategy.lower().strip()
    if detected_code == "auto":
        if not parsed.normal_termination:
            detected_code = _infer_error_code(parsed.error_message or "")
        elif parsed.imaginary_frequencies:
            detected_code = "imag_freq"
        else:
            detected_code = "add_freq"

    extra_tokens: List[str] = []
    if rf["dispersion"] in {"GD3BJ", "GD3"} and "wb97xd" not in method.lower():
        extra_tokens.append(f"empiricaldispersion={rf['dispersion'].lower()}")
    if rf["solvent"] not in {"gas", "scrf"}:
        extra_tokens.append(f"scrf=({rf['solvent']})")

    append_block = ""
    basis_in_route = orig_basis
    explanation = ""

    if detected_code == "l301" and heavy_present:
        basis_in_route = "genecp"
        extra_tokens.extend(["opt", "freq", "int=ultrafine"])
        light_line = " ".join(light_present) + " 0" if light_present else ""
        heavy_line = " ".join(heavy_present) + " 0"
        parts = []
        if light_line:
            parts.extend([light_line, orig_basis, "****"])
        parts.extend([heavy_line, heavy_basis, "****", "", heavy_line, heavy_basis])
        append_block = "\n".join(parts)
        explanation = (
            f"检测到重元素 ({', '.join(heavy_present)}) 与 `{orig_basis}` 不兼容导致 L301 终止；"
            f"已自动重构为 `genecp` 混合基组：轻原子保留 `{orig_basis}`，重原子使用 `{heavy_basis}` + ECP 赝势。"
        )
    elif detected_code == "l502":
        extra_tokens.extend(["opt", "scf=(xqc,maxcycle=256)", "int=ultrafine"])
        explanation = "针对 L502 SCF 不收敛：已继承末步几何并注入 `scf=(xqc,maxcycle=256) int=ultrafine`（DIIS 失败自动切二次收敛 QC）。"
    elif detected_code == "l9999":
        extra_tokens.extend(["opt=(maxcycles=150,calcfc)", "freq", "int=ultrafine"])
        explanation = "针对 L9999 优化步数耗尽：已继承最后一步优化几何坐标，加严积分格点并扩容至 `opt=(maxcycles=150,calcfc)`。"
    elif detected_code == "l103":
        extra_tokens.extend(["opt=cartesian", "freq", "int=ultrafine"])
        explanation = "针对 L103 / FormBX 内坐标奇点崩溃：已继承末步坐标并改用笛卡尔坐标优化 `opt=cartesian`。"
    elif detected_code == "imag_freq":
        extra_tokens.extend(["opt=(tight,calcfc)", "freq", "int=ultrafine"])
        explanation = "针对虚频驻点问题：已继承末步几何并升级为 `opt=(tight,calcfc) int=ultrafine freq` 消除数值噪声虚频。"
    else:
        extra_tokens.extend(["opt", "freq", "int=ultrafine"])
        explanation = "已提取末步优化坐标，生成带 `opt freq int=ultrafine` 的稳健续算输入。"

    stem_healed = f"{target.stem}_healed"
    route = f"#p {method}/{basis_in_route} " + " ".join(dict.fromkeys(extra_tokens))
    coord_lines = [f" {a['element']:<2s}   {a['x']:14.8f}   {a['y']:14.8f}   {a['z']:14.8f}" for a in atoms]

    gjf_parts = [
        f"%mem={mem}",
        f"%nprocshared={nproc}",
        f"%chk={stem_healed}.chk",
        route,
        "",
        f"{stem_healed} | auto-healed from {target.name} ({detected_code})",
        "",
        f"{charge} {mult}",
        *coord_lines,
        "",
    ]
    if append_block:
        gjf_parts.extend([append_block, ""])
    gjf_parts.append("")
    content_out = "\n".join(gjf_parts)

    validation_errors: List[str] = []
    try:
        validate_gjf(content_out, max_atoms=400, mem_budget_mb=32768.0, max_nproc=64)
    except ValueError as exc:
        validation_errors.append(str(exc))

    suggested_path = str(target.parent / f"{stem_healed}.gjf")
    return {
        "ok": True,
        "sourceLog": str(target),
        "suggestedPath": suggested_path,
        "filename": f"{stem_healed}.gjf",
        "strategyUsed": detected_code,
        "coordSource": coord_source,
        "atomCount": len(atoms),
        "heavyElements": heavy_present,
        "route": route,
        "explanation": explanation,
        "content": content_out,
        "validation": {"valid": len(validation_errors) == 0, "errors": validation_errors},
    }
