"""Pure Agent-First CLI & stateful project REPL for @yangdw2024/gp (zero MCP schema tax).

Exposes `scan`, `parse`, `audit`, `heal`, `si`, and `repl` with unified
`{"ok": true, "data": ...}` / `{"ok": false, "error": {"code", "message", "hint"}}`
JSON envelopes on stdout and strict diagnostics on stderr.

Security invariants:
- Reuses `_check_windows_path_hazards` (blocks ADS, UNC, DOS devices, null bytes).
- Hard-blocks access to `<data_dir>/approvals` (human signing keys/grants).
- Write operations (`heal`, `si`) default to dry-run/preview unless `--write` is explicitly passed.
- Preserves the 3-layer execution gate (`GAUSSIAN_ALLOW_REAL_EXECUTION=false` by default).
"""
from __future__ import annotations

import argparse
import json
import os
import shlex
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from .auto_healer import generate_healed_gjf
from .campaign_scanner import inspect_molecule_detail, scan_campaign_folder
from .config import SERVICE_VERSION, settings
from .encoding_utils import ensure_utf8_stdio
from .scientific_auditor import audit_campaign
from .security import _check_windows_path_hazards
from .si_exporter import build_si_bundle


def _ok_envelope(data: Any) -> Dict[str, Any]:
    return {"ok": True, "data": data}


def _err_envelope(code: str, message: str, hint: str = "") -> Dict[str, Any]:
    return {
        "ok": False,
        "error": {
            "code": str(code or "error"),
            "message": str(message or "Unknown error"),
            "hint": str(hint or ""),
        },
    }


def _emit(payload: Dict[str, Any], *, as_json: bool) -> None:
    ensure_utf8_stdio()
    if as_json:
        sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    else:
        sys.stdout.write(json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
    sys.stdout.flush()


def _resolve_cli_path(
    raw_path: str,
    *,
    must_exist: bool = True,
    expect_dir: Optional[bool] = None,
    write_mode: bool = False,
) -> Path:
    raw = str(raw_path or "")
    if not raw.strip():
        raise ValueError("Path argument must not be empty.")
    if "\0" in raw:
        raise ValueError("Invalid path: null byte detected.")

    p = Path(raw).expanduser()
    _check_windows_path_hazards(raw, p)

    caller_cwd = os.environ.get("GP_CALLER_CWD", "").strip()
    anchor = Path(caller_cwd).expanduser().resolve() if caller_cwd else Path.cwd().resolve()
    resolved = (anchor / p).resolve() if not p.is_absolute() else p.resolve()

    # Defense-in-depth: never read/write out-of-band human signing keys or grants
    data_base = Path(os.environ.get("GAUSSIAN_DATA_DIR") or settings.data_dir).expanduser().resolve()
    restricted_dirs = {
        (data_base / "approvals").resolve(),
        (settings.data_dir / "approvals").resolve(),
    }
    for restricted in restricted_dirs:
        try:
            resolved.relative_to(restricted)
            raise PermissionError(
                f"Security Boundary Violation: Access to out-of-band human authorization directory '{restricted}' is strictly forbidden."
            )
        except ValueError:
            pass
    if "approvals" in [part.lower() for part in resolved.parts] and (
        resolved.name == ".human_signing_key" or (resolved.parent / ".human_signing_key").exists() or (resolved / ".human_signing_key").exists()
    ):
        raise PermissionError("Security Boundary Violation: Access to approvals signing key directory is strictly forbidden.")

    if write_mode:
        # Block writes into system directories or plugin backend source tree
        repo_backend = (Path(__file__).resolve().parent).resolve()
        try:
            resolved.relative_to(repo_backend)
            raise PermissionError(f"Security Boundary Violation (WRITE mode): Refusing to write inside backend source '{repo_backend}'.")
        except ValueError:
            pass
        win_dir = os.environ.get("WINDIR") or os.environ.get("SystemRoot") or r"C:\Windows"
        sys_roots = [Path(win_dir).resolve()] if os.name == "nt" else [Path("/etc").resolve(), Path("/usr").resolve(), Path("/bin").resolve()]
        for sr in sys_roots:
            try:
                resolved.relative_to(sr)
                raise PermissionError(f"Security Boundary Violation (WRITE mode): Refusing to write inside system path '{sr}'.")
            except ValueError:
                pass

    if must_exist and not resolved.exists():
        raise FileNotFoundError(f"Path does not exist: '{resolved}'")
    if must_exist and expect_dir is True and not resolved.is_dir():
        raise ValueError(f"Expected a directory, got file: '{resolved}'")
    if must_exist and expect_dir is False and not resolved.is_file():
        raise ValueError(f"Expected a file, got directory: '{resolved}'")
    return resolved


def _add_common(p: argparse.ArgumentParser) -> None:
    p.add_argument("--json", action="store_true", default=argparse.SUPPRESS, help="Output strict JSON envelope to stdout.")


def build_parser() -> argparse.ArgumentParser:
    common = argparse.ArgumentParser(add_help=False)
    _add_common(common)

    parser = argparse.ArgumentParser(
        prog="gp-cli",
        description="Pure Agent-First Quantum Chemistry CLI for @yangdw2024/gp (zero MCP schema tax).",
        parents=[common],
    )
    parser.add_argument("--version", action="version", version=f"@yangdw2024/gp {SERVICE_VERSION}")
    sub = parser.add_subparsers(dest="_subcmd", required=False)

    p_scan = sub.add_parser("scan", parents=[common], help="Scan a calculation campaign folder (.log/.out/.gjf).")
    p_scan.add_argument("folder", help="Campaign directory path.")
    p_scan.add_argument("--dry-run", action="store_true", help="Validate folder and boundary without scanning.")

    p_parse = sub.add_parser("parse", parents=[common], help="Inspect a single .log/.out/.gjf/.xyz file.")
    p_parse.add_argument("file_path", help="Target Gaussian log or structure file.")

    p_audit = sub.add_parser("audit", parents=[common], help="Run peer-reviewer consistency audit on a campaign folder.")
    p_audit.add_argument("folder", help="Campaign directory path.")

    p_heal = sub.add_parser("heal", parents=[common], help="Generate a self-healed recovery .gjf from a failed/imag log.")
    p_heal.add_argument("log_path", help="Failed or imaginary-frequency .log/.out path.")
    p_heal.add_argument("--strategy", default="auto", choices=["auto", "l301", "l502", "l9999", "l103", "imag_freq", "add_freq"])
    p_heal.add_argument("--mem", default="8GB")
    p_heal.add_argument("--nproc", type=int, default=8)
    p_heal.add_argument("--heavy-basis", default="SDD")
    p_heal.add_argument("--out", default=None, help="Output .gjf path (only written when --write is passed).")
    p_heal.add_argument("--dry-run", action="store_true", help="Preview only without writing to disk (default).")
    p_heal.add_argument("--write", action="store_true", help="Actually write the healed .gjf to disk.")

    p_si = sub.add_parser("si", parents=[common], help="Build Supporting Information (SI_Bundle) from a campaign folder.")
    p_si.add_argument("folder", help="Campaign directory path.")
    p_si.add_argument("--dry-run", action="store_true", help="Preview SI bundle in memory without writing files (default).")
    p_si.add_argument("--write", action="store_true", help="Write SI_Bundle files under <folder>/SI_Bundle.")

    sub.add_parser("repl", parents=[common], help="Enter lightweight stateful campaign REPL.")

    return parser


def execute_argv(argv: List[str]) -> Tuple[int, Dict[str, Any]]:
    parser = build_parser()
    try:
        args = parser.parse_args(argv)
    except SystemExit as exc:
        code = int(exc.code) if isinstance(exc.code, int) else 2
        if code == 0:
            return 0, _ok_envelope({"help_or_version": True})
        return code, _err_envelope("invalid_args", f"Argument parsing exited with code {code}", "Run 'gp-cli --help'.")

    cmd = getattr(args, "_subcmd", None)
    try:
        if cmd == "scan":
            folder = _resolve_cli_path(args.folder, must_exist=True, expect_dir=True)
            if args.dry_run:
                return 0, _ok_envelope({"dry_run": True, "action": "scan", "folder": str(folder)})
            return 0, _ok_envelope(scan_campaign_folder(str(folder)))

        if cmd == "parse":
            fp = _resolve_cli_path(args.file_path, must_exist=True, expect_dir=False)
            return 0, _ok_envelope(inspect_molecule_detail(str(fp)))

        if cmd == "audit":
            folder = _resolve_cli_path(args.folder, must_exist=True, expect_dir=True)
            campaign = scan_campaign_folder(str(folder))
            audit = audit_campaign(campaign)
            return 0, _ok_envelope({
                "folder": str(folder),
                "summary": campaign.get("summary"),
                "audit": audit,
            })

        if cmd == "heal":
            log_p = _resolve_cli_path(args.log_path, must_exist=True, expect_dir=False)
            res = generate_healed_gjf(
                str(log_p),
                strategy=args.strategy,
                mem=args.mem,
                nproc=args.nproc,
                heavy_basis=args.heavy_basis,
            )
            should_write = bool(args.write and not args.dry_run)
            written_path: Optional[str] = None
            if should_write:
                out_raw = args.out or str(log_p.with_name(f"{log_p.stem}_healed.gjf"))
                out_p = _resolve_cli_path(out_raw, must_exist=False, write_mode=True)
                out_p.parent.mkdir(parents=True, exist_ok=True)
                out_p.write_text(res["content"], encoding="utf-8")
                written_path = str(out_p)
            res["dry_run"] = not should_write
            res["written_path"] = written_path
            return 0, _ok_envelope(res)

        if cmd == "si":
            folder = _resolve_cli_path(args.folder, must_exist=True, expect_dir=True)
            should_write = bool(args.write and not args.dry_run)
            if should_write:
                _resolve_cli_path(str(folder / "SI_Bundle"), must_exist=False, write_mode=True)
            campaign = scan_campaign_folder(str(folder))
            bundle = build_si_bundle(campaign, write_to_disk=should_write)
            bundle["dry_run"] = not should_write
            return 0, _ok_envelope(bundle)

        return 2, _err_envelope("invalid_args", f"Unknown command: {cmd}", "Run 'gp-cli --help'.")

    except PermissionError as exc:
        return 1, _err_envelope("security_blocked", str(exc), "Verify target path is outside restricted approvals/system directories.")
    except FileNotFoundError as exc:
        return 1, _err_envelope("not_found", str(exc), "Check that the file or folder exists.")
    except ValueError as exc:
        return 2, _err_envelope("invalid_args", str(exc), "Check argument syntax and file format.")
    except Exception as exc:
        return 1, _err_envelope("internal_error", str(exc), "Run 'gp-cli doctor --json' to inspect environment.")


def run_repl(*, json_mode: bool = False) -> int:
    ensure_utf8_stdio()
    bound_folder: Optional[str] = None
    history: List[str] = []
    is_tty = bool(getattr(sys.stdin, "isatty", lambda: False)())
    print(
        f"gp-cli v{SERVICE_VERSION} REPL (commands: bind <folder>, unbind, context, scan, audit, parse <file>, heal <log>, si, history, json on|off, exit)",
        file=sys.stderr,
        flush=True,
    )
    while True:
        if is_tty:
            sys.stderr.write(f"gp-cli[{bound_folder or '*'}]> ")
            sys.stderr.flush()
        line = sys.stdin.readline()
        if not line:
            break
        raw = line.strip()
        if not raw or raw.startswith("#"):
            continue
        history.append(raw)
        try:
            tokens = [
                t[1:-1] if len(t) >= 2 and ((t[0] == '"' and t[-1] == '"') or (t[0] == "'" and t[-1] == "'")) else t
                for t in shlex.split(raw, posix=(os.name != "nt"))
            ]
        except ValueError as exc:
            _emit(_err_envelope("parse_error", str(exc), "Check quoting."), as_json=json_mode)
            continue
        if not tokens:
            continue
        head = tokens[0].lower()
        if head in {"exit", "quit", "q"}:
            break
        if head == "history":
            _emit(_ok_envelope({"history": history[:-1]}), as_json=json_mode)
            continue
        if head == "json":
            if len(tokens) > 1 and tokens[1].lower() in {"on", "true", "1"}:
                json_mode = True
            elif len(tokens) > 1 and tokens[1].lower() in {"off", "false", "0"}:
                json_mode = False
            else:
                json_mode = not json_mode
            _emit(_ok_envelope({"json": json_mode}), as_json=json_mode)
            continue
        if head == "bind":
            if len(tokens) < 2:
                _emit(_err_envelope("invalid_args", "Usage: bind <folder>", ""), as_json=json_mode)
                continue
            try:
                resolved = _resolve_cli_path(" ".join(tokens[1:]), must_exist=True, expect_dir=True)
                bound_folder = str(resolved)
                _emit(_ok_envelope({"bound_folder": bound_folder}), as_json=json_mode)
            except Exception as exc:
                _emit(_err_envelope("bind_failed", str(exc), ""), as_json=json_mode)
            continue
        if head == "unbind":
            bound_folder = None
            _emit(_ok_envelope({"bound_folder": None}), as_json=json_mode)
            continue
        if head == "context":
            _emit(_ok_envelope({"bound_folder": bound_folder, "json": json_mode, "real_execution_allowed": os.environ.get("GAUSSIAN_ALLOW_REAL_EXECUTION", "false")}), as_json=json_mode)
            continue

        if bound_folder and head in {"scan", "audit", "si"} and (len(tokens) == 1 or tokens[1].startswith("-")):
            tokens = [tokens[0], bound_folder, *tokens[1:]]

        code, payload = execute_argv(tokens)
        _emit(payload, as_json=json_mode or ("--json" in tokens))
        if code != 0 and is_tty:
            print(f"[exit={code}]", file=sys.stderr, flush=True)
    return 0


def main(argv: Optional[List[str]] = None) -> int:
    ensure_utf8_stdio()
    raw_argv = list(sys.argv[1:] if argv is None else argv)
    as_json = "--json" in raw_argv

    if raw_argv and raw_argv[0] == "repl":
        return run_repl(json_mode=as_json)

    if not [a for a in raw_argv if a != "--json"]:
        return run_repl(json_mode=as_json)

    if "-h" in raw_argv or "--help" in raw_argv or "--version" in raw_argv:
        parser = build_parser()
        try:
            parser.parse_args(raw_argv)
        except SystemExit as exc:
            return int(exc.code) if isinstance(exc.code, int) else 0
        return 0

    code, payload = execute_argv(raw_argv)
    _emit(payload, as_json=as_json)
    return code


if __name__ == "__main__":
    raise SystemExit(main())
