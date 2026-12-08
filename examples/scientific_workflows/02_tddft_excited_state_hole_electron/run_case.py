#!/usr/bin/env python3
"""Case 2: TD-DFT Vertical Excitations, Optical vs KS Gap, and Multiwfn/VMD Hole-Electron Prep."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

CASE_DIR = Path(__file__).resolve().parent
WORKFLOWS_DIR = CASE_DIR.parent
REPO_ROOT = WORKFLOWS_DIR.parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
if str(WORKFLOWS_DIR) not in sys.path:
    sys.path.insert(0, str(WORKFLOWS_DIR))

from backend.gaussian_input import validate_gjf  # noqa: E402
from backend.gaussian_output import output_to_dict, parse_gaussian_log  # noqa: E402
from backend.postprocess.multiwfn import generate_orbital_cube_commands  # noqa: E402
from _plot_utils import build_uv_vis_svg_and_png  # noqa: E402


def main() -> int:
    out_override = os.environ.get("GAUSSIAN_WORKFLOW_OUTPUT_DIR")
    artifacts_dir = (Path(out_override) / CASE_DIR.name / "artifacts") if out_override else (CASE_DIR / "artifacts")
    artifacts_dir.mkdir(parents=True, exist_ok=True)

    gjf_text = (CASE_DIR / "inputs" / "donor_acceptor_td.gjf").read_text(encoding="utf-8")
    validate_gjf(gjf_text)

    log_text = (CASE_DIR / "logs" / "tddft_vertical_reference.log").read_text(encoding="utf-8")
    parsed = output_to_dict(parse_gaussian_log(log_text, filename="tddft_vertical_reference.log"))
    assert parsed["normal_termination"] is True
    assert parsed["calculation_type"] == "td"
    states = parsed["excited_states"]
    assert len(states) == 6

    # Distinguish optical gap (S0 -> S1) from KS HOMO-LUMO gap
    s1 = states[0]
    ks_gap_ev = parsed["homo_lumo_gap_ev"]
    assert s1["energy_ev"] < ks_gap_ev  # exciton binding / functional difference explicitly contrasted
    assert any("TD-DFT" in c for c in parsed["scientific_caveats"])

    # Prepare Multiwfn 3.8 hole-electron (menu 18 -> 1) + orbital cube batch scripts
    hole_electron_inp = "18\n1\n1\n2\n1\n0\n0\nq\n"
    orb_cmds = generate_orbital_cube_commands(orbitals=[14, 15], grid="medium")
    (artifacts_dir / "multiwfn_hole_electron.txt").write_text(hole_electron_inp, encoding="utf-8")
    (artifacts_dir / "multiwfn_homo_lumo_cubes.txt").write_text(orb_cmds, encoding="utf-8")

    # Render UV-Vis absorption spectrum SVG & PNG
    viz_paths = build_uv_vis_svg_and_png(
        states,
        artifacts_dir / "uv_vis_spectrum.svg",
        artifacts_dir / "uv_vis_spectrum.png",
        title="CAM-B3LYP/6-31G(d) SMD(CHCl3) Broadened UV-Vis Spectrum",
    )
    rel_viz = {k: f"artifacts/{Path(v).name}" for k, v in viz_paths.items()}

    summary = {
        "case": "02_tddft_excited_state_hole_electron",
        "method": parsed["method"],
        "basis": parsed["basis"],
        "s1_optical_gap_ev": s1["energy_ev"],
        "s1_wavelength_nm": s1["wavelength_nm"],
        "s1_oscillator_strength": s1["oscillator_strength"],
        "ks_homo_lumo_gap_ev": ks_gap_ev,
        "excited_states_count": len(states),
        "scientific_caveats": parsed["scientific_caveats"],
        "multiwfn_scripts": [
            "artifacts/multiwfn_hole_electron.txt",
            "artifacts/multiwfn_homo_lumo_cubes.txt",
        ],
        "visualizations": rel_viz,
    }
    (artifacts_dir / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
