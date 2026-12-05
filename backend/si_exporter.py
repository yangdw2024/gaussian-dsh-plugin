"""Publication Supporting Information (SI) bundle exporter for Gaussian campaigns.

Generates a ready-to-submit `SI_Bundle/` directory (or in-memory preview):
1. `SI_Cartesian_Coordinates.txt` — Journal-formatted optimized Cartesian coordinates
   for all converged molecules with electronic energy, Gibbs energy & imaginary freq count
2. `SI_Summary_Table.md` & `SI_Summary_Table.csv` — Publication summary & Origin/Excel table
3. `SI_Methods_Draft.md` — Draft English Computational Details paragraph grounded in
   actual parsed methods, basis sets, solvent models, and Gaussian version
"""
from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List

from .campaign_scanner import _compute_formula, _extract_last_orientation_from_log
from .encoding_utils import read_text_smart
from .scientific_auditor import _extract_route_flags, audit_campaign


def build_si_bundle(campaign: Dict[str, Any], write_to_disk: bool = False) -> Dict[str, Any]:
    """Assemble Supporting Information files from a scanned campaign."""
    molecules: List[Dict[str, Any]] = list(campaign.get("molecules") or [])
    audit = audit_campaign(campaign)

    coord_sections: List[str] = [
        "# Supporting Information — Optimized Cartesian Coordinates (Angstrom)",
        f"# Source folder: {campaign.get('folder', '')}",
        "",
    ]
    included_coords = 0
    versions_seen: set[str] = set()
    solvents_seen: set[str] = set()
    methods_seen: set[str] = set()
    bases_seen: set[str] = set()

    for m in molecules:
        if not m.get("normal_termination"):
            continue
        log_path = m.get("log_path", "")
        rf = _extract_route_flags(log_path)
        if rf["gaussian_version"]:
            versions_seen.add(rf["gaussian_version"])
        if rf["solvent"] and rf["solvent"] != "gas":
            solvents_seen.add(rf["solvent"])
        if m.get("method"):
            methods_seen.add(str(m["method"]))
        if m.get("basis"):
            bases_seen.add(str(m["basis"]))

        try:
            text, _ = read_text_smart(Path(log_path))
            atoms = _extract_last_orientation_from_log(text)
        except Exception:
            atoms = []
        if not atoms:
            continue

        included_coords += 1
        formula = _compute_formula(atoms)
        coord_sections.append(f"## Table S{included_coords}. {m['stem']} ({formula})")
        coord_sections.append(
            f"Level of theory: {m.get('method') or 'N/A'}/{m.get('basis') or 'N/A'} | "
            f"Charge = {m.get('charge', 0)}, Multiplicity = {m.get('multiplicity', 1)}"
        )
        if m.get("final_energy") is not None:
            coord_sections.append(f"Electronic Energy = {float(m['final_energy']):.6f} Hartree")
        if m.get("gibbs_energy") is not None:
            coord_sections.append(f"Gibbs Free Energy = {float(m['gibbs_energy']):.6f} Hartree")
        coord_sections.append(f"Number of imaginary frequencies = {m.get('imag_count', 0)}")
        coord_sections.append("")
        for a in atoms:
            coord_sections.append(f"{a['element']:<2s}   {a['x']:12.6f}   {a['y']:12.6f}   {a['z']:12.6f}")
        coord_sections.append("")

    coords_text = "\n".join(coord_sections)
    ver_str = sorted(versions_seen)[0] if versions_seen else "Gaussian 16"
    dom_level = audit.get("dominant_level") or (
        f"{next(iter(methods_seen), 'DFT')}/{next(iter(bases_seen), 'basis')}"
    )
    solv_clause = (
        f"Implicit solvation effects were modeled via {', '.join(sorted(solvents_seen))}."
        if solvents_seen
        else "All ground-state geometry optimizations were performed in the gas phase."
    )
    audit_note = ""
    if audit["counts"]["critical"] > 0 or audit["counts"]["warning"] > 0:
        audit_note = (
            "\n> **[Audit Reminder before submission]** "
            f"Detected {audit['counts']['critical']} critical and {audit['counts']['warning']} warning findings "
            "(see Audit & Heal tab to harmonize basis sets / verify frequencies before final manuscript submission).\n"
        )

    methods_draft = f"""# Computational Details (Draft for Supporting Information)

All density functional theory (DFT) calculations were carried out using the **{ver_str}** software package. Ground-state molecular geometries were optimized primarily at the **{dom_level}** level of theory (all detected levels in workspace: {', '.join(audit.get('levels_detected', {}).keys()) or dom_level}). {solv_clause} Frontier molecular orbital energies (HOMO, LUMO, and HOMO–LUMO energy gaps) and field-independent electric dipole moments were extracted directly from converged self-consistent field (SCF) outputs. Where frequency analyses were performed, the absence of imaginary frequencies verified that each optimized geometry corresponds to a true local minimum on the potential energy surface. Wavefunction and non-covalent interaction post-processing (electrostatic potential surfaces, molecular planarity parameter MPP/SDP, and RDG/NCI analyses) can be performed with Multiwfn 3.8 and visualized in VMD / WaveCraft / MolNova.
{audit_note}
## Summary Table

{campaign.get('markdown_table', '')}
"""

    written_files: List[str] = []
    out_dir_str = ""
    if write_to_disk and campaign.get("folder"):
        out_dir = Path(campaign["folder"]) / "SI_Bundle"
        out_dir.mkdir(parents=True, exist_ok=True)
        out_dir_str = str(out_dir)
        files_map = {
            "SI_Cartesian_Coordinates.txt": coords_text,
            "SI_Summary_Table.md": campaign.get("markdown_table", "") + "\n",
            "SI_Summary_Table.csv": campaign.get("csv_text", ""),
            "SI_Methods_Draft.md": methods_draft,
        }
        for fname, body in files_map.items():
            fp = out_dir / fname
            fp.write_text(body, encoding="utf-8")
            written_files.append(str(fp))

    return {
        "ok": True,
        "includedMolecules": included_coords,
        "outDir": out_dir_str,
        "writtenFiles": written_files,
        "coordsPreview": "\n".join(coord_sections[:60]),
        "coordsFull": coords_text,
        "methodsDraft": methods_draft,
        "markdownTable": campaign.get("markdown_table", ""),
        "csvText": campaign.get("csv_text", ""),
        "auditSummary": audit["counts"],
    }
