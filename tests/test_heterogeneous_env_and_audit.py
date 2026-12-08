"""Heterogeneous Environment, Encoding, Large Abnormal Log Diagnostics & Audit Ledger Tests.

Covers Phase 1 & Phase 2 requirements:
1. `gp doctor` (`backend.doctor` & `bin/gp.mjs doctor`) probing executables, versions,
   directory writability, space/Chinese path compatibility, GBK/UTF-8 encoding,
   and 3-layer security gate status with actionable remediation commands.
2. End-to-end input generation, structure extraction, GBK/UTF-8 mixed log parsing,
   and mock execution inside directories containing spaces and Chinese characters.
3. Large (>2 MB) abnormal `.log` parsing and auto-diagnosis across:
   - SCF convergence failure (`L502`)
   - Geometry optimization oscillation / max steps (`L9999`)
   - Imaginary frequencies (`-485.32 cm^-1` / higher-order saddle point)
   - Out-of-memory (`Out-of-memory` / `galloc`)
   - Disk full / write error (`Erroneous write` / `No space left on device`)
4. Tamper-evident audit ledger & read-only export (`backend.audit_log`, `GET /v1/audit/export`,
   `gp audit-export`) with SHA-256 chain validation and secret redaction.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from backend import audit_log, doctor, encoding_utils  # noqa: E402
from backend.app import app  # noqa: E402
from backend.config import settings  # noqa: E402
from backend.execution_policy import authorize_calculation_as_human  # noqa: E402
from backend.mcp_server import (  # noqa: E402
    diagnose_gaussian_error,
    extract_structure_from_file,
    generate_gaussian_input,
    get_gaussian_job_status,
    parse_gaussian_output,
    submit_gaussian_calculation,
)


class TestHeterogeneousEnvAndAudit(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp_dir = Path(tempfile.mkdtemp(prefix="gp_het_env_"))
        self.data_dir = self._tmp_dir / "数据 目录 data"
        self.work_dir = self._tmp_dir / "计算 目录 work space"
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.work_dir.mkdir(parents=True, exist_ok=True)

        self._saved_env = {
            k: os.environ.get(k)
            for k in (
                "GAUSSIAN_DATA_DIR",
                "GAUSSIAN_WORK_DIR",
                "GAUSSIAN_ALLOWED_WRITE_ROOTS",
                "GAUSSIAN_ALLOWED_READ_ROOTS",
                "GAUSSIAN_ALLOW_REAL_EXECUTION",
                "GAUSSIAN_EXE",
                "FORMCHK_EXE",
                "MULTIWFN_EXE",
                "VMD_EXE",
                "OBABEL_EXE",
            )
        }
        self._orig_work_dir = settings.work_dir
        self._orig_data_dir = settings.data_dir
        self._orig_g16 = settings.gaussian_exe
        self._orig_formchk = settings.formchk_exe
        self._orig_mwfn = settings.multiwfn_exe
        self._orig_vmd = settings.vmd_exe
        self._orig_ob = settings.obabel_exe

        os.environ["GAUSSIAN_DATA_DIR"] = str(self.data_dir)
        os.environ["GAUSSIAN_WORK_DIR"] = str(self.work_dir)
        os.environ["GAUSSIAN_ALLOWED_WRITE_ROOTS"] = str(self.work_dir)
        os.environ["GAUSSIAN_ALLOWED_READ_ROOTS"] = str(self.work_dir)
        os.environ["GAUSSIAN_ALLOW_REAL_EXECUTION"] = "false"

        settings.work_dir = self.work_dir
        settings.data_dir = self.data_dir

    def tearDown(self) -> None:
        settings.work_dir = self._orig_work_dir
        settings.data_dir = self._orig_data_dir
        settings.gaussian_exe = self._orig_g16
        settings.formchk_exe = self._orig_formchk
        settings.multiwfn_exe = self._orig_mwfn
        settings.vmd_exe = self._orig_vmd
        settings.obabel_exe = self._orig_ob
        for k, v in self._saved_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        shutil.rmtree(self._tmp_dir, ignore_errors=True)

    def test_01_doctor_detects_space_cjk_paths_missing_tools_and_remediation(self) -> None:
        """gp doctor detects spaces/CJK work_dir, missing tools, and emits concrete fixes."""
        missing = self._tmp_dir / "nonexistent_bin" / "g16"
        with mock.patch.object(settings, "gaussian_exe", str(missing)), \
             mock.patch.object(settings, "formchk_exe", self._tmp_dir / "nonexistent_bin" / "formchk"), \
             mock.patch.object(settings, "multiwfn_exe", self._tmp_dir / "nonexistent_bin" / "Multiwfn"), \
             mock.patch.object(settings, "vmd_exe", self._tmp_dir / "nonexistent_bin" / "vmd"):
            report = doctor.run_doctor(check_path=str(self.work_dir / "测试 子目录" / "mol.gjf"))

        self.assertTrue(report["ok"])  # missing optional binaries yield WARN, not hard FAIL
        self.assertEqual(report["overall_status"], "warnings")
        self.assertFalse(report["executables"]["gaussian"]["found"])
        self.assertFalse(report["security_gates"]["layer_2_host_execution_gate"]["GAUSSIAN_ALLOW_REAL_EXECUTION"])
        self.assertTrue(report["directories"]["work_dir"]["writable"])
        self.assertTrue(report["directories"]["work_dir"]["path_compat"]["has_spaces"])
        self.assertTrue(report["directories"]["work_dir"]["path_compat"]["has_non_ascii"])
        self.assertTrue(report["directories"]["checked_target"]["has_spaces"])

        checks_by_id = {c["id"]: c for c in report["checks"]}
        self.assertEqual(checks_by_id["exe_gaussian"]["status"], "warn")
        self.assertTrue(checks_by_id["exe_gaussian"]["remediation_cmd"])
        self.assertEqual(checks_by_id["dir_work_dir_compat"]["status"], "warn")
        self.assertIn("GAUSSIAN_WORK_DIR", checks_by_id["dir_work_dir_compat"]["remediation_cmd"])
        self.assertEqual(checks_by_id["gate_host_execution"]["status"], "pass")

        text_out = doctor.format_doctor_text(report)
        self.assertIn("Gaussian DSH / MCP Environment Doctor", text_out)
        self.assertIn("fix   :", text_out)

    def test_02_doctor_and_audit_cli_subprocesses(self) -> None:
        """Verify `python -m backend.doctor --json` and `bin/gp.mjs doctor --json` work cross-platform."""
        env = {
            **os.environ,
            "GAUSSIAN_DATA_DIR": str(self.data_dir),
            "GAUSSIAN_WORK_DIR": str(self.work_dir),
            "GAUSSIAN_EXE": str(self._tmp_dir / "missing_g16"),
            "MULTIWFN_EXE": str(self._tmp_dir / "missing_mwfn"),
        }
        res_py = subprocess.run(
            [sys.executable, "-m", "backend.doctor", "--json"],
            cwd=str(REPO_ROOT),
            env=env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=True,
        )
        parsed = json.loads(res_py.stdout)
        self.assertTrue(parsed["ok"])
        self.assertIn("security_gates", parsed)

        node_exe = shutil.which("node")
        if node_exe:
            res_node = subprocess.run(
                [node_exe, "bin/gp.mjs", "doctor", "--json"],
                cwd=str(REPO_ROOT),
                env={**env, "GAUSSIAN_PYTHON": sys.executable},
                capture_output=True,
                text=True,
                encoding="utf-8",
                check=True,
            )
            parsed_node = json.loads(res_node.stdout)
            self.assertEqual(parsed_node["server_version"], parsed["server_version"])

    def test_03_spaces_chinese_paths_and_gbk_encoding_roundtrip(self) -> None:
        """Full input/structure/GBK-log pipeline inside directories with spaces and Chinese characters."""
        nested = self.work_dir / "项目 测试 01"
        nested.mkdir(parents=True, exist_ok=True)

        gen = generate_gaussian_input(
            job_name="h2o_test",
            job_type="opt+freq",
            method="B3LYP",
            basis="6-31G(d)",
            atoms=[("O", 0.0, 0.0, 0.11), ("H", 0.0, 0.75, -0.46), ("H", 0.0, -0.75, -0.46)],
            save_to_file=True,
            output_dir=str(nested),
        )
        saved_gjf = Path(gen["saved_path"])
        self.assertTrue(saved_gjf.exists())
        self.assertIn("项目 测试 01", str(saved_gjf))

        # Structure extraction from .gjf in space+CJK directory
        ext = extract_structure_from_file(str(saved_gjf))
        self.assertTrue(ext["ok"])
        self.assertEqual(ext["natoms_guess"], 3)

        # Write a GBK-encoded Gaussian log inside the Chinese/space directory
        gbk_log = nested / "中文 日志 result.log"
        gbk_content = (
            " Entering Gaussian System\n"
            " #p B3LYP/6-31G(d) opt\n"
            " 注释：水分子优化测试（GBK编码验证）\n"
            " Charge =  0 Multiplicity = 1\n"
            " SCF Done:  E(RB3LYP) =  -76.4089528701     A.U. after    6 cycles\n"
            " Alpha  occ. eigenvalues --   -0.42000\n"
            " Alpha virt. eigenvalues --    0.08000\n"
            " Stationary point found.\n"
            " Normal termination of Gaussian 16 at Tue Dec 01 12:00:00 2026.\n"
        )
        gbk_log.write_bytes(gbk_content.encode("gb18030"))

        parsed = parse_gaussian_output(file_path=str(gbk_log))
        self.assertTrue(parsed["normal_termination"])
        self.assertAlmostEqual(parsed["final_energy"], -76.4089528701, places=8)

        # Verify standalone Agensi log_analyzer CLI also handles GBK + spaces/Chinese path
        analyzer = REPO_ROOT / "skills" / "gaussian-output-analysis" / "scripts" / "log_analyzer.py"
        cli_res = subprocess.run(
            [sys.executable, str(analyzer), str(gbk_log), "--format", "json"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=True,
        )
        cli_json = json.loads(cli_res.stdout)
        self.assertTrue(cli_json["normal_termination"])
        self.assertAlmostEqual(cli_json["scf_energy_hartree"], -76.4089528701, places=8)

    def test_04_large_abnormal_logs_parsing_and_error_diagnosis(self) -> None:
        """Parse large (>2.5 MB) abnormal logs (L502, L9999, imag freq, OOM, disk full) and auto-diagnose."""
        filler_block = (" Density matrix breaks symmetry, PCut= 1.00D-04\n" * 600)
        large_pad = filler_block * 80  # ~2.3 MB realistic Gaussian verbosity padding
        self.assertGreater(len(large_pad.encode("utf-8")), 2_000_000)

        cases = [
            (
                "l502_scf_fail.log",
                large_pad
                + "\n # B3LYP/6-31G(d) opt\n"
                + " SCF Done:  E(RB3LYP) =  -232.100000000     A.U. after  128 cycles\n"
                + " Convergence failure -- run terminated.\n"
                + " Error termination via Lnk1e in /opt/g16/l502.exe at Tue Dec 01 10:00:00 2026.\n",
                "L502",
                "scf=xqc",
            ),
            (
                "l9999_opt_osc.log",
                large_pad
                + "\n # B3LYP/6-31G(d) opt\n"
                + " Optimization cycle   40\n"
                + " SCF Done:  E(RB3LYP) =  -232.240000000     A.U. after    8 cycles\n"
                + " Maximum Force            0.002100     0.000450     NO\n"
                + " RMS     Force            0.000900     0.000300     NO\n"
                + " Maximum Displacement     0.015000     0.001800     NO\n"
                + " RMS     Displacement     0.008000     0.001200     NO\n"
                + " Optimization stopped.\n"
                + "    -- Number of steps exceeded,  NStep=  40\n"
                + " Error termination request processed by link 9999.\n"
                + " Error termination via Lnk1e in /opt/g16/l9999.exe at Tue Dec 01 10:05:00 2026.\n",
                "L9999",
                "maxcycles",
            ),
            (
                "oom_failure.log",
                large_pad
                + "\n # CCSD(T)/cc-pVTZ\n"
                + " galloc:  could not allocate memory: Out-of-memory\n"
                + " Error termination via Lnk1e in l913.exe\n",
                "Out-of-memory",
                "%mem=",
            ),
            (
                "disk_full.log",
                large_pad
                + "\n # MP2/6-311+G(d,p)\n"
                + " Erroneous write during file extend. write -1 instead of 4096\n"
                + " No space left on device\n"
                + " Error termination in NtrErr:\n",
                "Disk/IO",
                "%rwf",
            ),
        ]

        analyzer = REPO_ROOT / "skills" / "gaussian-output-analysis" / "scripts" / "log_analyzer.py"
        for fname, content, expected_err_sub, expected_fix_sub in cases:
            log_path = self.work_dir / fname
            log_path.write_text(content, encoding="utf-8")

            t0 = time.monotonic()
            parsed = parse_gaussian_output(file_path=str(log_path))
            elapsed = time.monotonic() - t0
            self.assertLess(elapsed, 3.0, f"Large log parsing took too long for {fname}: {elapsed:.2f}s")
            self.assertFalse(parsed["normal_termination"], f"{fname} should be marked abnormal")
            self.assertIsNotNone(parsed["error_message"])
            self.assertIn(expected_err_sub, parsed["error_message"])

            if fname == "l9999_opt_osc.log":
                self.assertFalse(parsed["opt_converged"])
                self.assertEqual(parsed["opt_steps"], 40)
                self.assertAlmostEqual(parsed["max_force"], 0.0021, places=4)

            diag = diagnose_gaussian_error(error_text=parsed["error_message"], log_tail=content[-1500:])
            self.assertGreater(diag["diagnosis_count"], 0, f"No diagnosis matched for {fname}")
            combined_solutions = " ".join(
                (d.get("solution") or "") + " " + (d.get("notes") or "") for d in diag["diagnoses"]
            )
            self.assertIn(expected_fix_sub, combined_solutions)

            # Verify standalone log_analyzer.py matches as well
            res_cli = subprocess.run(
                [sys.executable, str(analyzer), str(log_path), "--format", "json"],
                capture_output=True,
                text=True,
                encoding="utf-8",
            )
            self.assertEqual(res_cli.returncode, 2)
            cli_data = json.loads(res_cli.stdout)
            self.assertFalse(cli_data["normal_termination"])
            self.assertGreater(len(cli_data["diagnostics"]), 0)

        # Imaginary frequency auto-diagnosis check
        imag_diag = diagnose_gaussian_error(error_text="存在 1 个虚频 (-485.32 cm^-1) imaginary frequency")
        self.assertGreater(imag_diag["diagnosis_count"], 0)
        self.assertTrue(any("虚频" in d["error"] or "Imaginary" in d["error"] for d in imag_diag["diagnoses"]))

    def test_05_tamper_evident_audit_log_lifecycle_and_readonly_export(self) -> None:
        """Audit log records preflight/approval/submission/exit_code with hash chain & zero secret leaks."""
        gjf = self.work_dir / "audit_h2.gjf"
        gjf.write_text(
            "%mem=2GB\n%nprocshared=2\n#p HF/STO-3G sp\n\naudit h2\n\n0 1\nH 0 0 0\nH 0 0 0.74\n\n",
            encoding="utf-8",
        )

        dry = submit_gaussian_calculation(gjf_path=str(gjf), job_name="audit_h2", mem="2GB", nproc=2, dry_run=True)
        pre = dry["preflight"]
        grant = authorize_calculation_as_human(
            gjf_path=gjf,
            preflight_id=pre["preflight_id"],
            expected_sha256=pre["input_file"]["sha256"],
            job_name="audit_h2",
            mem="2GB",
            nproc=2,
            approved_by="audit_operator",
            save_receipt=False,
        )
        raw_human_token = grant["human_approval_token"]

        # Attempt blocked real execution (layer 2 host gate false)
        blocked = submit_gaussian_calculation(
            gjf_path=str(gjf),
            job_name="audit_h2",
            mem="2GB",
            nproc=2,
            dry_run=False,
            integrity_token=pre["integrity_token"],
            human_approval_token=raw_human_token,
            preflight_id=pre["preflight_id"],
            mock_mode=False,
        )
        self.assertFalse(blocked["ok"])
        self.assertEqual(blocked["rejected_layer"], "host_execution_gate")

        # Execute mock job and wait for finalization
        sub = submit_gaussian_calculation(
            gjf_path=str(gjf),
            job_name="audit_h2_mock",
            mem="2GB",
            nproc=2,
            dry_run=False,
            mock_mode=True,
            mock_duration=0.3,
        )
        self.assertTrue(sub["ok"])
        job_id = sub["job_id"]
        for _ in range(20):
            st = get_gaussian_job_status(job_id=job_id)
            if st["status"] in ("completed", "failed"):
                break
            time.sleep(0.2)

        report = audit_log.read_audit_entries(limit=50, verify_chain=True)
        self.assertTrue(report["ok"])
        self.assertTrue(report["chain_valid"], report["chain_errors"])
        self.assertGreaterEqual(report["total_entries"], 4)

        event_types = [e["event_type"] for e in report["entries"]]
        for expected_ev in ("preflight", "human_approval_issued", "authorization_evaluated", "job_submitted", "job_finalized"):
            self.assertIn(expected_ev, event_types)

        finalized = next(e for e in report["entries"] if e["event_type"] == "job_finalized" and e["job_id"] == job_id)
        self.assertEqual(finalized["exit_code"], 0)
        self.assertEqual(finalized["status"], "completed")

        # Secret redaction guarantee: raw human_approval_token and integrity_token must NEVER appear in audit logs
        raw_dump = audit_log.export_audit_report(fmt="json", limit=50)
        self.assertNotIn(raw_human_token, raw_dump)
        self.assertNotIn(pre["integrity_token"], raw_dump)
        self.assertIn("sha256:", raw_dump)

        # HTTP read-only audit export (JSON + CSV)
        client = TestClient(app, base_url="http://127.0.0.1:8765", client=("127.0.0.1", 50000))
        r_json = client.get("/v1/audit/export?format=json&limit=20")
        self.assertEqual(r_json.status_code, 200)
        self.assertTrue(r_json.json()["chain_valid"])

        r_csv = client.get("/v1/audit/export?format=csv&limit=20")
        self.assertEqual(r_csv.status_code, 200)
        self.assertIn("input_sha256,token_fingerprint", r_csv.text)

        # POSIX ACL enforcement check
        if os.name != "nt":
            key_file = self.data_dir / "approvals" / ".human_signing_key"
            self.assertEqual(os.stat(key_file).st_mode & 0o077, 0)

        # Tamper detection verification
        audit_path = audit_log.get_audit_log_path()
        tampered = audit_path.read_text(encoding="utf-8").replace("audit_operator", "evil_spoofer", 1)
        audit_path.write_text(tampered, encoding="utf-8")
        tamper_report = audit_log.read_audit_entries(limit=50, verify_chain=True)
        self.assertFalse(tamper_report["chain_valid"])
        self.assertTrue(len(tamper_report["chain_errors"]) >= 1)

    def test_06_reproducible_scientific_workflows(self) -> None:
        """All 3 end-to-end scientific workflow examples run cleanly offline."""
        verify_script = REPO_ROOT / "examples" / "scientific_workflows" / "verify_all.py"
        wf_out = self._tmp_dir / "wf_artifacts"
        wf_out.mkdir(parents=True, exist_ok=True)
        res = subprocess.run(
            [sys.executable, str(verify_script)],
            cwd=str(REPO_ROOT),
            env={**os.environ, "GAUSSIAN_WORKFLOW_OUTPUT_DIR": str(wf_out)},
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=True,
        )
        self.assertIn("All 3 scientific workflow cases verified", res.stdout)


if __name__ == "__main__":
    unittest.main()
