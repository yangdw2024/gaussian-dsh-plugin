#!/usr/bin/env python3
"""Run and verify all 3 end-to-end scientific workflow examples offline."""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

WORKFLOWS_DIR = Path(__file__).resolve().parent
CASES = (
    "01_ground_state_opt_freq/run_case.py",
    "02_tddft_excited_state_hole_electron/run_case.py",
    "03_four_point_reorganization_energy/run_case.py",
)


def main() -> int:
    for _s in (sys.stdout, sys.stderr):
        _reconf = getattr(_s, "reconfigure", None)
        if callable(_reconf):
            try:
                _reconf(encoding="utf-8", errors="replace")
            except Exception:
                pass
    child_env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1"}
    for rel in CASES:
        script = WORKFLOWS_DIR / rel
        print(f"=== Running {rel} ===", flush=True)
        res = subprocess.run([sys.executable, str(script)], cwd=str(WORKFLOWS_DIR.parent.parent), env=child_env, check=True)
        if res.returncode != 0:
            return res.returncode
    print("=== All 3 scientific workflow cases verified ===", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
