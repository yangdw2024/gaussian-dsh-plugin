"""Hardening tests for @yangdw2024/gp v0.4.0 HTTP path sandbox, Bearer auth, and fail-closed admin approve."""
from __future__ import annotations

import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT))

from backend.app import app  # noqa: E402
from backend.config import settings  # noqa: E402


class TestV040Hardening(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = Path(tempfile.mkdtemp(prefix="gp_v040_")).resolve()
        self.work_dir = self.tmp_dir / "work"
        self.data_dir = self.tmp_dir / "data"
        self.outside_dir = self.tmp_dir / "outside"
        self.work_dir.mkdir(parents=True, exist_ok=True)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.outside_dir.mkdir(parents=True, exist_ok=True)

        self._orig_work = settings.work_dir
        self._orig_data = settings.data_dir
        self._orig_token = settings.managed_token
        self._orig_env = {
            k: os.environ.get(k)
            for k in (
                "GAUSSIAN_WORK_DIR",
                "GAUSSIAN_DATA_DIR",
                "GAUSSIAN_ALLOWED_READ_ROOTS",
                "GAUSSIAN_ALLOWED_WRITE_ROOTS",
                "GAUSSIAN_MANAGED_TOKEN",
                "GAUSSIAN_ADMIN_TOKEN",
            )
        }

        settings.work_dir = self.work_dir
        settings.data_dir = self.data_dir
        settings.managed_token = None
        os.environ["GAUSSIAN_WORK_DIR"] = str(self.work_dir)
        os.environ["GAUSSIAN_DATA_DIR"] = str(self.data_dir)
        os.environ["GAUSSIAN_ALLOWED_READ_ROOTS"] = str(self.work_dir)
        os.environ["GAUSSIAN_ALLOWED_WRITE_ROOTS"] = str(self.work_dir)
        os.environ.pop("GAUSSIAN_MANAGED_TOKEN", None)
        os.environ.pop("GAUSSIAN_ADMIN_TOKEN", None)

    def tearDown(self) -> None:
        settings.work_dir = self._orig_work
        settings.data_dir = self._orig_data
        settings.managed_token = self._orig_token
        for k, v in self._orig_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    def test_http_routes_reject_paths_outside_allowed_read_roots(self) -> None:
        outside_log = self.outside_dir / "secret.log"
        outside_log.write_text(" Normal termination\n", encoding="utf-8")
        outside_xyz = self.outside_dir / "secret.xyz"
        outside_xyz.write_text("1\nH\nH 0 0 0\n", encoding="utf-8")
        outside_fchk = self.outside_dir / "secret.fchk"
        outside_fchk.write_text("Title\nSP   RHF\n", encoding="utf-8")

        with TestClient(app, base_url="http://127.0.0.1:8765", client=("127.0.0.1", 50000)) as client:
            r_parse = client.post("/v1/gaussian-outputs/parse", json={"file_path": str(outside_log)})
            self.assertEqual(r_parse.status_code, 403)

            r_ext = client.post("/v1/structure/extract", json={"file_path": str(outside_xyz)})
            self.assertEqual(r_ext.status_code, 403)

            r_pp = client.post("/v1/postprocess/tasks", json={"kind": "mo_levels", "fchk_path": str(outside_fchk)})
            self.assertEqual(r_pp.status_code, 403)

    def test_unauthenticated_external_mode_blocks_non_loopback_and_cross_origin(self) -> None:
        with TestClient(app, base_url="http://127.0.0.1:8765", client=("10.0.0.5", 50000)) as remote_client:
            self.assertEqual(remote_client.get("/v1/health").status_code, 200)
            self.assertEqual(remote_client.get("/v1/status").status_code, 403)
            self.assertEqual(remote_client.get("/v1/audit/export").status_code, 403)
            self.assertEqual(
                remote_client.post("/v1/jobs", json={"job_name": "h2", "gjf_content": "#p HF/STO-3G sp\n\nt\n\n0 1\nH 0 0 0\n\n", "dry_run": True}).status_code,
                403,
            )

        with TestClient(app, base_url="http://127.0.0.1:8765", client=("127.0.0.1", 50000)) as local_client:
            self.assertEqual(local_client.get("/v1/status").status_code, 200)
            self.assertEqual(local_client.get("/v1/status", headers={"Host": "evil.example:8765"}).status_code, 403)
            self.assertEqual(local_client.get("/v1/status", headers={"Host": "["}).status_code, 400)
            self.assertEqual(local_client.get("/v1/status", headers={"Origin": "https://evil.example"}).status_code, 403)
            self.assertEqual(local_client.get("/v1/status", headers={"Origin": "http://["}).status_code, 403)
            self.assertEqual(local_client.get("/v1/status", headers={"Origin": "file://"}).status_code, 403)

    def test_managed_token_protects_all_v1_endpoints_except_health(self) -> None:
        os.environ["GAUSSIAN_MANAGED_TOKEN"] = "tok-v040-secret"
        with TestClient(app) as client:
            self.assertEqual(client.get("/v1/health").status_code, 200)
            self.assertEqual(client.get("/v1/status").status_code, 403)
            self.assertEqual(client.get("/v1/jobs").status_code, 403)
            self.assertEqual(
                client.get("/v1/status", headers={"Authorization": "Bearer tok-v040-secret"}).status_code,
                200,
            )

    def test_admin_approve_fails_closed_without_token_even_from_loopback(self) -> None:
        gjf = self.work_dir / "h2.gjf"
        gjf.write_text("%mem=2GB\n%nprocshared=2\n#p HF/STO-3G sp\n\ntest\n\n0 1\nH 0 0 0\nH 0 0 0.74\n\n", encoding="utf-8")
        with TestClient(app, client=("127.0.0.1", 50000)) as client:
            r = client.post(
                "/v1/admin/jobs/approve",
                json={"gjf_path": str(gjf), "preflight_id": "pre_123"},
            )
            self.assertEqual(r.status_code, 403)

    def test_cors_blocks_unconfigured_localhost_origins(self) -> None:
        with TestClient(app) as client:
            r = client.options(
                "/v1/health",
                headers={"Origin": "http://localhost:9999", "Access-Control-Request-Method": "GET"},
            )
            self.assertNotIn("access-control-allow-origin", {k.lower() for k in r.headers})


if __name__ == "__main__":
    unittest.main()
