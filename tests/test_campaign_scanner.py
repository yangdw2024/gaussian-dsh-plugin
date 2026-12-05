"""Unit and real-fixture tests for campaign_scanner, scientific_auditor, auto_healer, and si_exporter."""
from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from backend.auto_healer import generate_healed_gjf
from backend.campaign_scanner import (
    _neutralize_csv_cell,
    inspect_molecule_detail,
    scan_campaign_folder,
)
from backend.scientific_auditor import audit_campaign
from backend.si_exporter import build_si_bundle

FIXTURES_DIR = Path(__file__).resolve().parent / "fixtures"


class TestCampaignAndMissionControl(unittest.TestCase):
    def test_scan_and_audit_reference_fixtures_folder(self) -> None:
        report = scan_campaign_folder(str(FIXTURES_DIR), recursive=False, max_files=20)
        self.assertGreaterEqual(report["summary"]["total"], 3)
        by_stem = {m["stem"]: m for m in report["molecules"]}

        self.assertIn("h2o_freq_reference", by_stem)
        self.assertTrue(by_stem["h2o_freq_reference"]["normal_termination"])
        self.assertEqual(by_stem["h2o_freq_reference"]["imag_count"], 0)

        self.assertIn("ts_imag_reference", by_stem)
        self.assertGreaterEqual(by_stem["ts_imag_reference"]["imag_count"], 1)

        self.assertIn("scf_failed_reference", by_stem)
        self.assertFalse(by_stem["scf_failed_reference"]["normal_termination"])

        audit = audit_campaign(report)
        self.assertIn("score", audit)
        self.assertIn("grade", audit)
        self.assertGreaterEqual(audit["counts"]["critical"], 1)
        self.assertTrue(audit["per_molecule"]["scf_failed_reference"]["healable"])

    def test_csv_formula_neutralization_preserves_negative_numbers(self) -> None:
        self.assertEqual(_neutralize_csv_cell("-5.441"), "-5.441")
        self.assertEqual(_neutralize_csv_cell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0")
        self.assertEqual(_neutralize_csv_cell("+SUM(A1:A2)"), "'+SUM(A1:A2)")
        self.assertEqual(_neutralize_csv_cell("@evil"), "'@evil")

    def test_auto_healer_l301_iodine_generates_valid_genecp_gjf(self) -> None:
        sample_l301 = """ Entering Gaussian System
 #p b3lyp/6-311g(d,p) empiricaldispersion=gd3bj opt
 ---------------------------------------------------------
 Symbolic Z-matrix:
 Charge =  0 Multiplicity = 1
 C                     0.00000000    0.00000000    0.00000000
 H                     0.00000000    0.00000000    1.09000000
 I                     2.14000000    0.00000000    0.00000000

 General basis read from cards:
 Atomic number out of range for 6-311G basis set.
 Error termination via Lnk1e in /opt/g16/l301.exe at Sun Jun  7 01:10:43 2026.
"""
        with tempfile.TemporaryDirectory() as td:
            log_file = Path(td) / "iodobenzene_fail.log"
            log_file.write_text(sample_l301, encoding="utf-8")
            healed = generate_healed_gjf(str(log_file), heavy_basis="SDD")
            self.assertTrue(healed["ok"])
            self.assertEqual(healed["strategyUsed"], "l301")
            self.assertEqual(healed["heavyElements"], ["I"])
            self.assertTrue(healed["validation"]["valid"], healed["validation"]["errors"])
            self.assertIn("genecp", healed["route"].lower())
            self.assertIn("I 0\nSDD\n****", healed["content"])

    def test_si_exporter_writes_four_supporting_files(self) -> None:
        sample_ok = """ Entering Gaussian System
 Gaussian 16:  ES64L-G16RevC.01
 #p b3lyp/6-31g(d,p) opt freq
 ---------------------------------------------------------
                         Standard orientation:
 ---------------------------------------------------------------------
 Center     Atomic      Atomic             Coordinates (Angstroms)
 Number     Number       Type             X           Y           Z
 ---------------------------------------------------------------------
      1          8           0        0.000000    0.000000    0.117300
      2          1           0        0.000000    0.757200   -0.469200
      3          1           0        0.000000   -0.757200   -0.469200
 ---------------------------------------------------------------------
 SCF Done:  E(RB3LYP) =  -76.4201234     A.U. after    8 cycles
 Alpha  occ. eigenvalues --  -0.31000
 Alpha virt. eigenvalues --   0.05000
 Dipole moment (field-independent basis, Debye):
    X=     0.0000    Y=     0.0000    Z=    -1.8500  Tot=     1.8500
 Normal termination of Gaussian 16 at Sat Dec  5 01:00:00 2026.
"""
        with tempfile.TemporaryDirectory() as td:
            (Path(td) / "water_opt.log").write_text(sample_ok, encoding="utf-8")
            camp = scan_campaign_folder(td, recursive=False)
            si = build_si_bundle(camp, write_to_disk=True)
            self.assertTrue(si["ok"])
            self.assertEqual(si["includedMolecules"], 1)
            self.assertEqual(len(si["writtenFiles"]), 4)
            out_dir = Path(td) / "SI_Bundle"
            self.assertTrue((out_dir / "SI_Cartesian_Coordinates.txt").exists())
            self.assertTrue((out_dir / "SI_Methods_Draft.md").exists())
            self.assertIn("water_opt (H2O)", (out_dir / "SI_Cartesian_Coordinates.txt").read_text(encoding="utf-8"))

    def test_inspect_molecule_detail(self) -> None:
        detail = inspect_molecule_detail(str(FIXTURES_DIR / "h2o_freq_reference.log"))
        self.assertEqual(detail["stem"], "h2o_freq_reference")
        self.assertTrue(detail["parsed"]["normal_termination"])


if __name__ == "__main__":
    unittest.main()
