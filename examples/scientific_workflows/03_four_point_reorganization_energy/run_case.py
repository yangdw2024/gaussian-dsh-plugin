#!/usr/bin/env python3
"""Case 3: Four-Point Internal Hole Reorganization Energy (lambda_h) Workflow."""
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

from backend.gaussian_input import GaussianInputRequest, generate_gjf, validate_gjf  # noqa: E402
from backend.gaussian_output import HARTREE_TO_EV, HARTREE_TO_KCAL_MOL, output_to_dict, parse_gaussian_log  # noqa: E402
from _plot_utils import build_marcus_4point_svg_and_png  # noqa: E402


def main() -> int:
    out_override = os.environ.get("GAUSSIAN_WORKFLOW_OUTPUT_DIR")
    artifacts_dir = (Path(out_override) / CASE_DIR.name / "artifacts") if out_override else (CASE_DIR / "artifacts")
    artifacts_dir.mkdir(parents=True, exist_ok=True)

    # 1. Validate state 1 GJF and dynamically generate & validate remaining 3 state GJFs
    neutral_gjf = (CASE_DIR / "inputs" / "01_neutral_opt.gjf").read_text(encoding="utf-8")
    validate_gjf(neutral_gjf)

    sample_atoms = [("C", 0.0, 1.396, 0.0), ("C", 1.209, 0.698, 0.0)]  # representative validation check
    for name, jtype, method, chg, mult in (
        ("02_cation_at_neutral_sp", "sp", "UB3LYP", 1, 2),
        ("03_cation_opt", "opt", "UB3LYP", 1, 2),
        ("04_neutral_at_cation_sp", "sp", "B3LYP", 0, 1),
    ):
        g = generate_gjf(
            GaussianInputRequest(
                job_name=name,
                job_type=jtype,
                method=method,
                basis="6-31G(d,p)",
                charge=chg,
                multiplicity=mult,
                atoms=sample_atoms,
                mem="8GB",
                nproc=4,
            )
        )
        validate_gjf(g["content"])

    # 2. Parse all 4 states cleanly via parse_gaussian_log
    states = {}
    for key, fname, exp_charge, exp_mult in (
        ("E0_Q0", "01_neutral_opt.log", 0, 1),
        ("Ep_Q0", "02_cation_at_neutral_sp.log", 1, 2),
        ("Ep_Qp", "03_cation_opt.log", 1, 2),
        ("E0_Qp", "04_neutral_at_cation_sp.log", 0, 1),
    ):
        txt = (CASE_DIR / "logs" / fname).read_text(encoding="utf-8")
        res = output_to_dict(parse_gaussian_log(txt, filename=fname))
        assert res["normal_termination"] is True, f"{fname} failed normal termination"
        assert res["charge"] == exp_charge
        assert res["multiplicity"] == exp_mult
        states[key] = res["final_energy"]

    # 3. Calculate Marcus 4-point internal hole reorganization energy:
    #    lambda_1 = E+(Q0) - E+(Q+), lambda_2 = E0(Q+) - E0(Q0), lambda_h = lambda_1 + lambda_2
    lambda1_au = states["Ep_Q0"] - states["Ep_Qp"]
    lambda2_au = states["E0_Qp"] - states["E0_Q0"]
    lambda_h_au = lambda1_au + lambda2_au
    assert lambda1_au > 0 and lambda2_au > 0

    lambda1_ev = round(lambda1_au * HARTREE_TO_EV, 6)
    lambda2_ev = round(lambda2_au * HARTREE_TO_EV, 6)
    lambda_h_ev = round(lambda_h_au * HARTREE_TO_EV, 6)
    lambda_h_mev = round(lambda_h_ev * 1000.0, 2)
    lambda_h_kcal = round(lambda_h_au * HARTREE_TO_KCAL_MOL, 4)

    viz_paths = build_marcus_4point_svg_and_png(
        lambda1_ev=lambda1_ev,
        lambda2_ev=lambda2_ev,
        lambda_total_ev=lambda_h_ev,
        svg_path=artifacts_dir / "marcus_4point_pes.svg",
        png_path=artifacts_dir / "marcus_4point_pes.png",
    )
    rel_viz = {k: f"artifacts/{Path(v).name}" for k, v in viz_paths.items()}

    summary = {
        "case": "03_four_point_reorganization_energy",
        "energies_hartree": states,
        "lambda1_hartree": round(lambda1_au, 8),
        "lambda2_hartree": round(lambda2_au, 8),
        "lambda_h_hartree": round(lambda_h_au, 8),
        "lambda1_ev": lambda1_ev,
        "lambda2_ev": lambda2_ev,
        "lambda_h_ev": lambda_h_ev,
        "lambda_h_mev": lambda_h_mev,
        "lambda_h_kcal_mol": lambda_h_kcal,
        "visualizations": rel_viz,
    }
    (artifacts_dir / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
