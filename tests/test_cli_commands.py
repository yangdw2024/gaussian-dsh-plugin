"""Tests for pure Agent-First CLI (`scan/parse/audit/heal/si/repl`), security guardrails, and bin/gp.mjs wrapper."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from backend import cli_commands  # noqa: E402
from backend.config import SERVICE_VERSION  # noqa: E402

FORCE_INSTALLED = os.environ.get("CLI_ANYTHING_FORCE_INSTALLED", "").strip() == "1"


def _resolve_gp_cli_cmd() -> list[str]:
    for cand in ("gp-cli", "quantchem"):
        exe = shutil.which(cand)
        if exe:
            return [exe]
    if FORCE_INSTALLED:
        raise AssertionError("CLI_ANYTHING_FORCE_INSTALLED=1 is set, but gp-cli/quantchem was not found on PATH.")
    node_exe = shutil.which("node")
    if node_exe:
        return [node_exe, str(REPO_ROOT / "bin" / "gp.mjs")]
    return [sys.executable, "-m", "backend.cli_commands"]


class TestPureCliCommands(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = Path(tempfile.mkdtemp(prefix="gp_cli_test_"))
        self.campaign = self._tmp / "campaign"
        self.campaign.mkdir(parents=True)
        self.data_dir = self._tmp / "data"
        (self.data_dir / "approvals").mkdir(parents=True)
        (self.data_dir / "approvals" / ".human_signing_key").write_text("secret-key", encoding="utf-8")

        # Valid converged H2O log
        (self.campaign / "h2o_opt.log").write_text(
            " Entering Gaussian System\n"
            " #p B3LYP/6-31G(d) opt freq\n"
            " Charge =  0 Multiplicity = 1\n"
            " Standard orientation:\n"
            " ---------------------------------------------------------------------\n"
            " Center     Atomic      Atomic             Coordinates (Angstroms)\n"
            " Number     Number       Type             X           Y           Z\n"
            " ---------------------------------------------------------------------\n"
            "      1          8           0        0.000000    0.000000    0.117300\n"
            "      2          1           0        0.000000    0.757200   -0.469200\n"
            "      3          1           0        0.000000   -0.757200   -0.469200\n"
            " ---------------------------------------------------------------------\n"
            " SCF Done:  E(RB3LYP) =  -76.4089528701     A.U. after    6 cycles\n"
            " Alpha  occ. eigenvalues --   -0.42000\n"
            " Alpha virt. eigenvalues --    0.08000\n"
            " Frequencies --   1650.00   3800.00   3900.00\n"
            " Stationary point found.\n"
            " Normal termination of Gaussian 16 at Tue Dec 01 12:00:00 2026.\n",
            encoding="utf-8",
        )

        # Failed l502 log with coordinates
        (self.campaign / "fail_l502.log").write_text(
            " Entering Gaussian System\n"
            " #p B3LYP/6-31G(d) opt\n"
            " Charge =  0 Multiplicity = 1\n"
            " Standard orientation:\n"
            " ---------------------------------------------------------------------\n"
            " Center     Atomic      Atomic             Coordinates (Angstroms)\n"
            " Number     Number       Type             X           Y           Z\n"
            " ---------------------------------------------------------------------\n"
            "      1          6           0        0.000000    0.000000    0.000000\n"
            "      2          8           0        1.128000    0.000000    0.000000\n"
            " ---------------------------------------------------------------------\n"
            " Convergence failure -- run terminated.\n"
            " Error termination via Lnk1e in /opt/g16/l502.exe at Tue Dec 01 12:01:00 2026.\n",
            encoding="utf-8",
        )

    def tearDown(self) -> None:
        shutil.rmtree(self._tmp, ignore_errors=True)

    def test_01_scan_parse_audit_heal_si_json_and_dry_run(self) -> None:
        code_dry, dry = cli_commands.execute_argv(["scan", str(self.campaign), "--dry-run", "--json"])
        self.assertEqual(code_dry, 0)
        self.assertTrue(dry["ok"])
        self.assertTrue(dry["data"]["dry_run"])

        code_scan, scan_res = cli_commands.execute_argv(["scan", str(self.campaign), "--json"])
        self.assertEqual(code_scan, 0)
        self.assertEqual(scan_res["data"]["summary"]["total"], 2)

        code_parse, parse_res = cli_commands.execute_argv(["parse", str(self.campaign / "h2o_opt.log"), "--json"])
        self.assertEqual(code_parse, 0)
        self.assertEqual(parse_res["data"]["formula"], "H2O")

        code_aud, aud_res = cli_commands.execute_argv(["audit", str(self.campaign), "--json"])
        self.assertEqual(code_aud, 0)
        self.assertIn("findings", aud_res["data"]["audit"])

        # Heal defaults to dry-run (does not write file)
        healed_out = self.campaign / "custom_healed.gjf"
        code_heal_dry, heal_dry = cli_commands.execute_argv([
            "heal", str(self.campaign / "fail_l502.log"), "--out", str(healed_out), "--json"
        ])
        self.assertEqual(code_heal_dry, 0)
        self.assertTrue(heal_dry["data"]["dry_run"])
        self.assertFalse(healed_out.exists())
        self.assertIn("scf=(xqc", heal_dry["data"]["content"].lower())

        # Heal with --write writes validated .gjf
        code_heal_w, heal_w = cli_commands.execute_argv([
            "heal", str(self.campaign / "fail_l502.log"), "--out", str(healed_out), "--write", "--json"
        ])
        self.assertEqual(code_heal_w, 0)
        self.assertFalse(heal_w["data"]["dry_run"])
        self.assertTrue(healed_out.is_file())

        # SI defaults to preview (no SI_Bundle on disk)
        code_si_dry, si_dry = cli_commands.execute_argv(["si", str(self.campaign), "--json"])
        self.assertEqual(code_si_dry, 0)
        self.assertTrue(si_dry["data"]["dry_run"])
        self.assertFalse((self.campaign / "SI_Bundle").exists())

        # SI with --write creates 4 supporting files
        code_si_w, si_w = cli_commands.execute_argv(["si", str(self.campaign), "--write", "--json"])
        self.assertEqual(code_si_w, 0)
        self.assertFalse(si_w["data"]["dry_run"])
        self.assertTrue((self.campaign / "SI_Bundle" / "SI_Methods_Draft.md").is_file())

    def test_02_security_blocks_approvals_and_windows_hazards(self) -> None:
        old_data = os.environ.get("GAUSSIAN_DATA_DIR")
        os.environ["GAUSSIAN_DATA_DIR"] = str(self.data_dir)
        try:
            code_app, app_res = cli_commands.execute_argv([
                "parse", str(self.data_dir / "approvals" / ".human_signing_key"), "--json"
            ])
            self.assertEqual(code_app, 1)
            self.assertFalse(app_res["ok"])
            self.assertEqual(app_res["error"]["code"], "security_blocked")

            code_scan_app, scan_app = cli_commands.execute_argv(["scan", str(self.data_dir / "approvals"), "--json"])
            self.assertEqual(code_scan_app, 1)
            self.assertEqual(scan_app["error"]["code"], "security_blocked")

            if os.name == "nt":
                code_ads, ads_res = cli_commands.execute_argv(["parse", str(self.campaign / "h2o_opt.log:ads"), "--json"])
                self.assertNotEqual(code_ads, 0)
                self.assertFalse(ads_res["ok"])
        finally:
            if old_data is None:
                os.environ.pop("GAUSSIAN_DATA_DIR", None)
            else:
                os.environ["GAUSSIAN_DATA_DIR"] = old_data

    def test_03_subprocess_node_wrapper_and_repl(self) -> None:
        cmd = _resolve_gp_cli_cmd()
        env = {
            **os.environ,
            "GAUSSIAN_PYTHON": sys.executable,
            "GAUSSIAN_DATA_DIR": str(self.data_dir),
            "GAUSSIAN_ALLOW_REAL_EXECUTION": "false",
            "PYTHONIOENCODING": "utf-8",
            "PYTHONUTF8": "1",
        }

        proc = subprocess.run(
            [*cmd, "scan", str(self.campaign), "--json"],
            cwd=str(self._tmp),
            capture_output=True,
            text=True,
            encoding="utf-8",
            env=env,
            timeout=30,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        parsed = json.loads(proc.stdout)
        self.assertTrue(parsed["ok"])
        self.assertEqual(parsed["data"]["summary"]["total"], 2)

        # REPL via subprocess stdin
        repl_proc = subprocess.run(
            [*cmd, "--json", "repl"],
            input=f"bind {self.campaign}\ncontext\naudit\nexit\n",
            cwd=str(self._tmp),
            capture_output=True,
            text=True,
            encoding="utf-8",
            env=env,
            timeout=30,
        )
        self.assertEqual(repl_proc.returncode, 0, repl_proc.stderr)
        lines = [json.loads(ln) for ln in repl_proc.stdout.strip().splitlines() if ln.strip()]
        self.assertEqual(len(lines), 3)
        self.assertEqual(lines[0]["data"]["bound_folder"], str(self.campaign.resolve()))
        self.assertEqual(lines[1]["data"]["real_execution_allowed"], "false")
        self.assertEqual(lines[2]["data"]["summary"]["total"], 2)

        # --version and --json before subcommand
        ver_proc = subprocess.run([*cmd, "--version"], cwd=str(self._tmp), capture_output=True, text=True, encoding="utf-8", env=env, timeout=30)
        self.assertEqual(ver_proc.returncode, 0, ver_proc.stderr)
        self.assertIn(SERVICE_VERSION, ver_proc.stdout)

        pre_proc = subprocess.run([*cmd, "--json", "scan", str(self.campaign)], cwd=str(self._tmp), capture_output=True, text=True, encoding="utf-8", env=env, timeout=30)
        self.assertEqual(pre_proc.returncode, 0, pre_proc.stderr)
        self.assertTrue(json.loads(pre_proc.stdout)["ok"])
        self.assertEqual(SERVICE_VERSION, "0.9.2")


if __name__ == "__main__":
    unittest.main()
