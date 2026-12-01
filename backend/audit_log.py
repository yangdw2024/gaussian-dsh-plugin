"""Tamper-evident append-only execution audit ledger and read-only exporter.

Records preflight checks, out-of-band human approvals, authorization evaluations,
job submissions (with exact argv command & input SHA-256), and exit codes/final statuses.

Security invariants:
- Stored under `<data_dir>/approvals/execution_audit.jsonl`, which `backend.security`
  blocks from MCP path read/write/delete tools.
- NEVER logs raw HMAC secrets, `.human_signing_key`, or raw `human_approval_token` strings;
  only stores one-way SHA-256 token fingerprints (`sha256:<16hex>`).
- Each entry is hash-chained (`prev_hash` -> `entry_hash`) for tamper-evidence.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import os
import sys
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional

if os.name == "nt":
    import msvcrt
else:
    import fcntl

from .config import settings
from .encoding_utils import ensure_utf8_stdio

_THREAD_LOCK = threading.Lock()
_GENESIS_HASH = "0" * 64


def _approvals_dir() -> Path:
    env_dir = os.environ.get("GAUSSIAN_DATA_DIR", "").strip()
    base = Path(env_dir) if env_dir else settings.data_dir
    d = base / "approvals"
    d.mkdir(parents=True, exist_ok=True)
    if os.name != "nt":
        try:
            os.chmod(d, 0o700)
        except OSError:
            pass
    return d


def get_audit_log_path() -> Path:
    """Return canonical path to the append-only audit log JSONL."""
    return _approvals_dir() / "execution_audit.jsonl"


def fingerprint_token(token: Optional[str]) -> Optional[str]:
    """Return a non-reversible SHA-256 fingerprint for an integrity/approval token."""
    raw = (token or "").strip()
    if not raw:
        return None
    return "sha256:" + hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def _compute_entry_hash(entry_without_hash: Dict[str, Any]) -> str:
    canonical = json.dumps(entry_without_hash, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


@contextmanager
def _audit_lock(approvals_dir: Path) -> Iterator[None]:
    lock_path = approvals_dir / ".audit.lock"
    with _THREAD_LOCK:
        f = open(lock_path, "a+b")
        locked = False
        try:
            if os.name == "nt":
                if lock_path.stat().st_size == 0:
                    f.write(b"0")
                    f.flush()
                deadline = time.monotonic() + 5.0
                while True:
                    try:
                        f.seek(0)
                        msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
                        locked = True
                        break
                    except OSError:
                        if time.monotonic() >= deadline:
                            break
                        time.sleep(0.01)
            else:
                fcntl.flock(f.fileno(), fcntl.LOCK_EX)
                locked = True
            yield
        finally:
            if locked:
                try:
                    if os.name == "nt":
                        f.seek(0)
                        msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
                    else:
                        fcntl.flock(f.fileno(), fcntl.LOCK_UN)
                except Exception:
                    pass
            try:
                f.close()
            except Exception:
                pass


def record_audit_event(
    event_type: str,
    *,
    preflight_id: Optional[str] = None,
    job_id: Optional[str] = None,
    job_name: Optional[str] = None,
    input_sha256: Optional[str] = None,
    token: Optional[str] = None,
    token_fingerprint: Optional[str] = None,
    approved_by: Optional[str] = None,
    execution_mode: Optional[str] = None,
    command: Optional[List[str]] = None,
    exit_code: Optional[int] = None,
    status: Optional[str] = None,
    rejected_layer: Optional[str] = None,
    detail: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """Append a hash-chained, secret-free audit record. Never raises to callers."""
    try:
        app_dir = _approvals_dir()
        log_path = app_dir / "execution_audit.jsonl"
        ts = time.time()
        iso_ts = datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()
        fp = token_fingerprint or fingerprint_token(token)

        with _audit_lock(app_dir):
            prev_hash = _GENESIS_HASH
            next_seq = 1
            if log_path.exists() and log_path.stat().st_size > 0:
                last_line = ""
                with open(log_path, "r", encoding="utf-8", errors="replace") as rf:
                    for ln in rf:
                        if ln.strip():
                            last_line = ln.strip()
                if last_line:
                    try:
                        prev_rec = json.loads(last_line)
                        prev_hash = str(prev_rec.get("entry_hash") or _GENESIS_HASH)
                        next_seq = int(prev_rec.get("seq") or 0) + 1
                    except Exception:
                        prev_hash = hashlib.sha256(last_line.encode("utf-8", errors="replace")).hexdigest()

            entry: Dict[str, Any] = {
                "seq": next_seq,
                "timestamp": round(ts, 6),
                "iso_time": iso_ts,
                "event_type": event_type,
                "preflight_id": preflight_id,
                "job_id": job_id,
                "job_name": job_name,
                "input_sha256": input_sha256,
                "token_fingerprint": fp,
                "approved_by": approved_by,
                "execution_mode": execution_mode,
                "command": [str(c) for c in command] if command is not None else None,
                "exit_code": exit_code,
                "status": status,
                "rejected_layer": rejected_layer,
                "detail": (detail[:400] if detail else None),
                "prev_hash": prev_hash,
            }
            entry["entry_hash"] = _compute_entry_hash(entry)

            with open(log_path, "a", encoding="utf-8", newline="\n") as wf:
                wf.write(json.dumps(entry, ensure_ascii=False) + "\n")

            if os.name != "nt":
                try:
                    os.chmod(log_path, 0o600)
                except OSError:
                    pass
            return entry
    except Exception:
        return None


def read_audit_entries(
    limit: int = 100,
    event_type: Optional[str] = None,
    since_ts: Optional[float] = None,
    verify_chain: bool = True,
) -> Dict[str, Any]:
    """Read-only export of sanitized audit trail entries with optional hash-chain verification."""
    log_path = get_audit_log_path()
    if not log_path.exists():
        return {
            "ok": True,
            "audit_file": str(log_path),
            "total_entries": 0,
            "returned_entries": 0,
            "chain_valid": True,
            "chain_errors": [],
            "entries": [],
        }

    all_entries: List[Dict[str, Any]] = []
    chain_errors: List[str] = []
    expected_prev = _GENESIS_HASH

    with open(log_path, "r", encoding="utf-8", errors="replace") as f:
        for line_no, raw in enumerate(f, start=1):
            s = raw.strip()
            if not s:
                continue
            try:
                rec = json.loads(s)
            except json.JSONDecodeError as exc:
                chain_errors.append(f"Line {line_no}: malformed JSON ({exc})")
                continue

            if verify_chain:
                if rec.get("prev_hash") != expected_prev:
                    chain_errors.append(
                        f"Line {line_no} (seq={rec.get('seq')}): prev_hash mismatch"
                    )
                recorded_hash = rec.get("entry_hash")
                check_copy = {k: v for k, v in rec.items() if k != "entry_hash"}
                recomputed = _compute_entry_hash(check_copy)
                if recorded_hash != recomputed:
                    chain_errors.append(
                        f"Line {line_no} (seq={rec.get('seq')}): entry_hash tamper/corruption detected"
                    )
                expected_prev = str(recorded_hash or recomputed)

            all_entries.append(rec)

    filtered = all_entries
    if event_type and event_type.strip():
        et = event_type.strip().lower()
        filtered = [e for e in filtered if (e.get("event_type") or "").lower() == et]
    if since_ts is not None:
        filtered = [e for e in filtered if float(e.get("timestamp") or 0.0) >= float(since_ts)]

    bounded_limit = min(max(1, int(limit)), 1000)
    sliced = filtered[-bounded_limit:]

    return {
        "ok": True,
        "audit_file": str(log_path),
        "total_entries": len(all_entries),
        "returned_entries": len(sliced),
        "chain_valid": len(chain_errors) == 0,
        "chain_errors": chain_errors,
        "entries": sliced,
    }


def export_audit_report(
    fmt: str = "json",
    limit: int = 100,
    event_type: Optional[str] = None,
    since_ts: Optional[float] = None,
    verify_chain: bool = True,
) -> str:
    """Format audit records for read-only CLI or HTTP export ('json', 'jsonl', or 'csv')."""
    report = read_audit_entries(
        limit=limit,
        event_type=event_type,
        since_ts=since_ts,
        verify_chain=verify_chain,
    )
    fmt_l = (fmt or "json").strip().lower()
    if fmt_l == "jsonl":
        return "\n".join(json.dumps(e, ensure_ascii=False) for e in report["entries"]) + ("\n" if report["entries"] else "")
    if fmt_l == "csv":
        buf = io.StringIO()
        fields = [
            "seq", "iso_time", "event_type", "preflight_id", "job_id", "job_name",
            "input_sha256", "token_fingerprint", "approved_by", "execution_mode",
            "command", "exit_code", "status", "rejected_layer", "detail", "entry_hash",
        ]
        writer = csv.DictWriter(buf, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        for e in report["entries"]:
            row = dict(e)
            if isinstance(row.get("command"), list):
                row["command"] = " ".join(row["command"])
            writer.writerow(row)
        return buf.getvalue()
    return json.dumps(report, ensure_ascii=False, indent=2)


def main(argv: Optional[List[str]] = None) -> int:
    ensure_utf8_stdio()
    parser = argparse.ArgumentParser(description="Read-only tamper-evident Gaussian execution audit log exporter.")
    parser.add_argument("--format", choices=("json", "jsonl", "csv"), default="json", help="Output format")
    parser.add_argument("--limit", type=int, default=100, help="Max entries to export (default: 100)")
    parser.add_argument("--event-type", default=None, help="Filter by event_type")
    parser.add_argument("--no-verify", action="store_true", help="Skip SHA-256 chain verification")
    args = parser.parse_args(argv)

    verify = not args.no_verify
    if args.format == "json":
        report = read_audit_entries(limit=args.limit, event_type=args.event_type, verify_chain=verify)
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0 if report["chain_valid"] else 2

    print(export_audit_report(fmt=args.format, limit=args.limit, event_type=args.event_type, verify_chain=verify), end="")
    return 0


if __name__ == "__main__":
    sys.exit(main())
