#!/usr/bin/env python3
"""Convenience CLI entrypoint for read-only audit log export (`gp audit-export`)."""
from __future__ import annotations

import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from backend.audit_log import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
