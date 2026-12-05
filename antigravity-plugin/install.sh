#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
SRC_DIR="${SCRIPT_DIR}/agy-quantchem-suite"
TARGET_DIR="${1:-${HOME}/.gemini/config/plugins/agy-quantchem-suite}"
PYTHON_EXE="${QUANTCHEM_PYTHON:-$(command -v python3 || command -v python || echo python3)}"

echo "[agy-quantchem-suite] Installing into ${TARGET_DIR} ..."
mkdir -p "${TARGET_DIR}"
cp -R "${SRC_DIR}/." "${TARGET_DIR}/"

"${PYTHON_EXE}" - "${TARGET_DIR}" "${REPO_ROOT}" "${PYTHON_EXE}" <<'PY'
import json
import sys
from pathlib import Path

target_dir = Path(sys.argv[1])
repo_root = sys.argv[2]
python_exe = sys.argv[3]

mcp_cfg = {
    "mcpServers": {
        "agy-quantchem-suite": {
            "command": python_exe,
            "args": ["-m", "backend.mcp_server"],
            "env": {
                "PYTHONPATH": repo_root,
                "QUANTCHEM_REPO_ROOT": repo_root,
                "PYTHONIOENCODING": "utf-8",
                "GAUSSIAN_ALLOW_REAL_EXECUTION": "false",
            },
        }
    }
}
(target_dir / "mcp_config.json").write_text(json.dumps(mcp_cfg, indent=2) + "\n", encoding="utf-8")

sidecar_path = target_dir / "sidecars" / "quantchem_workbench" / "sidecar.json"
sidecar_obj = json.loads(sidecar_path.read_text(encoding="utf-8"))
sidecar_obj["env"] = {
    "QUANTCHEM_REPO_ROOT": repo_root,
    "QUANTCHEM_PYTHON": python_exe,
}
sidecar_path.write_text(json.dumps(sidecar_obj, indent=2) + "\n", encoding="utf-8")
PY

echo "[agy-quantchem-suite] Installed successfully!"
echo "  Plugin Dir : ${TARGET_DIR}"
echo "  Repo Root  : ${REPO_ROOT}"
echo "  Python     : ${PYTHON_EXE}"
