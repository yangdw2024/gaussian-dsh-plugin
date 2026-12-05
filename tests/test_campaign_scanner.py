"""Unit and real-fixture tests for backend.campaign_scanner."""
from __future__ import annotations

import unittest
from pathlib import Path

from backend.campaign_scanner import (
    _neutralize_csv_cell,
    inspect_molecule_detail,
    scan_campaign_folder,
)

FIXTURES_DIR = Path(__file__).resolve().parent / "fixtures"


class TestCampaignScanner(unittest.TestCase):
    def test_scan_reference_fixtures_folder(self) -> None:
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
        self.assertTrue(len(by_stem["scf_failed_reference"]["diagnoses"]) >= 1)

        self.assertIn("| Molecule |", report["markdown_table"])
        self.assertIn("h2o_freq_reference", report["csv_text"])

    def test_csv_formula_neutralization_preserves_negative_numbers(self) -> None:
        self.assertEqual(_neutralize_csv_cell("-5.441"), "-5.441")
        self.assertEqual(_neutralize_csv_cell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0")
        self.assertEqual(_neutralize_csv_cell("+SUM(A1:A2)"), "'+SUM(A1:A2)")
        self.assertEqual(_neutralize_csv_cell("@evil"), "'@evil")

    def test_inspect_molecule_detail_extracts_opt_curve_and_diagnostics(self) -> None:
        detail = inspect_molecule_detail(str(FIXTURES_DIR / "h2o_freq_reference.log"))
        self.assertEqual(detail["stem"], "h2o_freq_reference")
        self.assertTrue(detail["parsed"]["normal_termination"])
        self.assertGreaterEqual(len(detail["opt_curve"]), 1)

        fail_detail = inspect_molecule_detail(str(FIXTURES_DIR / "scf_failed_reference.log"))
        self.assertFalse(fail_detail["parsed"]["normal_termination"])
        self.assertGreaterEqual(len(fail_detail["diagnoses"]), 1)


if __name__ == "__main__":
    unittest.main()
