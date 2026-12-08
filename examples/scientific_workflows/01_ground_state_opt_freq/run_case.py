#!/usr/bin/env python3
"""Case 1: Ground-State Opt+Freq & Imaginary Frequency Elimination Closed-Loop."""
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

from backend.fchk_reader import OrbitalInfo, generate_mo_level_svg  # noqa: E402
from backend.gaussian_input import GaussianInputRequest, generate_gjf, validate_gjf  # noqa: E402
from backend.gaussian_output import HARTREE_TO_EV, output_to_dict, parse_gaussian_log  # noqa: E402
from backend.keywords import diagnose_error_text  # noqa: E402
from _plot_utils import render_mo_diagram_png, save_svg_and_png  # noqa: E402


def main() -> int:
    out_override = os.environ.get("GAUSSIAN_WORKFLOW_OUTPUT_DIR")
    artifacts_dir = (Path(out_override) / CASE_DIR.name / "artifacts") if out_override else (CASE_DIR / "artifacts")
    artifacts_dir.mkdir(parents=True, exist_ok=True)

    # 1. Validate sanitized real Benzene GJF & parse sanitized real G16 log
    benzene_gjf_text = (CASE_DIR / "inputs" / "benzene_opt.gjf").read_text(encoding="utf-8")
    validate_gjf(benzene_gjf_text)
    benzene_log_text = (CASE_DIR / "logs" / "benzene_opt_sanitized_real.log").read_text(encoding="utf-8")
    benzene_res = output_to_dict(parse_gaussian_log(benzene_log_text, filename="benzene_opt_sanitized_real.log"))
    assert benzene_res["normal_termination"] is True
    assert benzene_res["opt_converged"] is True

    # 2. Detect imaginary frequency on pre-reopt log & fetch automatic keyword remedy
    imag_log_text = (CASE_DIR / "logs" / "imag_freq_before_reopt.log").read_text(encoding="utf-8")
    imag_res = output_to_dict(parse_gaussian_log(imag_log_text, filename="imag_freq_before_reopt.log"))
    assert len(imag_res["imaginary_frequencies"]) == 1
    assert imag_res["imaginary_frequencies"][0] < 0
    remedies = diagnose_error_text(
        f"imaginary frequency {imag_res['imaginary_frequencies'][0]} cm^-1",
        log_tail=imag_log_text[-800:],
    )
    assert len(remedies) >= 1

    # 3. Generate tightened re-opt+freq GJF with int=ultrafine opt=(tight,calcfc)
    reopt_gjf = generate_gjf(
        GaussianInputRequest(
            job_name="h2o_reopt_tight",
            job_type="opt+freq",
            method="B3LYP",
            basis="6-31G(d,p)",
            atoms=[("O", 0.0, 0.0, 0.1173), ("H", 0.0, 0.7572, -0.4692), ("H", 0.0, -0.7572, -0.4692)],
            extra_keywords=["opt=(tight,calcfc)", "int=ultrafine"],
            mem="4GB",
            nproc=4,
        )
    )
    validate_gjf(reopt_gjf["content"])

    # 4. Parse converged local-minimum frequency log (0 imaginary frequencies)
    conv_log_text = (CASE_DIR / "logs" / "h2o_freq_converged.log").read_text(encoding="utf-8")
    conv_res = output_to_dict(parse_gaussian_log(conv_log_text, filename="h2o_freq_converged.log"))
    assert conv_res["normal_termination"] is True
    assert len(conv_res["imaginary_frequencies"]) == 0
    assert conv_res["stationary_point_character"] == "local_minimum (0 imaginary frequencies)"

    # 5. Render MO level diagram (from real sanitized benzene eigenvalues)
    occ_vals = [-0.59734, -0.45820, -0.41651, -0.33961, -0.24688]
    virt_vals = [0.00260, 0.09108, 0.14508, 0.18175]
    info = OrbitalInfo(
        alpha_energies=occ_vals + virt_vals,
        beta_energies=[],
        n_alpha_electrons=len(occ_vals),
        n_beta_electrons=len(occ_vals),
        n_basis_functions=108,
    )
    svg_text = generate_mo_level_svg(info, n_levels=4)
    occ_labels = [("HOMO-4", occ_vals[0]), ("HOMO-3", occ_vals[1]), ("HOMO-2", occ_vals[2]), ("HOMO-1", occ_vals[3]), ("HOMO", occ_vals[4])]
    virt_labels = [("LUMO", virt_vals[0]), ("LUMO+1", virt_vals[1]), ("LUMO+2", virt_vals[2]), ("LUMO+3", virt_vals[3])]
    gap_ev = round((virt_vals[0] - occ_vals[-1]) * HARTREE_TO_EV, 4)
    viz_paths = save_svg_and_png(
        svg_text,
        artifacts_dir / "mo_levels.svg",
        artifacts_dir / "mo_levels.png",
        lambda p: render_mo_diagram_png(p, occ_labels, virt_labels, gap_ev, "Benzene B3LYP/6-31G(d,p) Frontier MO Levels"),
    )
    rel_viz = {k: f"artifacts/{Path(v).name}" for k, v in viz_paths.items()}

    summary = {
        "case": "01_ground_state_opt_freq",
        "benzene_real_sanitized": {
            "final_energy_hartree": benzene_res["final_energy"],
            "homo_hartree": benzene_res["homo_energy"],
            "lumo_hartree": benzene_res["lumo_energy"],
            "homo_lumo_gap_ev": benzene_res["homo_lumo_gap_ev"],
            "opt_converged": benzene_res["opt_converged"],
        },
        "imaginary_freq_before": imag_res["imaginary_frequencies"],
        "remedy_recommended": remedies[0]["solution"],
        "converged_minimum": {
            "imaginary_frequencies": conv_res["imaginary_frequencies"],
            "stationary_point_character": conv_res["stationary_point_character"],
            "zero_point_energy_hartree": conv_res["zero_point_energy"],
            "total_free_energy_hartree": conv_res["total_free_energy"],
        },
        "visualizations": rel_viz,
    }
    (artifacts_dir / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
