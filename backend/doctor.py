"""Environment & Security Diagnostics Tool (`gp doctor`).

Probes cross-platform readiness for Gaussian 16, formchk, Multiwfn, VMD,
Open Babel, and RDKit; checks directory writability, POSIX/Windows permissions,
spaces and non-ASCII/Chinese path compatibility, GBK/UTF-8 encoding safety,
and the 3-layer execution authorization gate. Emits copy-pasteable fixes.
"""
from __future__ import annotations

import argparse
import json
import locale
import os
import platform
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

if not __package__:
    _repo_root = str(Path(__file__).resolve().parent.parent)
    if _repo_root not in sys.path:
        sys.path.insert(0, _repo_root)
    __package__ = "backend"

from .audit_log import get_audit_log_path, read_audit_entries
from .config import SERVICE_VERSION, settings
from .encoding_utils import decode_bytes_smart, ensure_utf8_stdio, inspect_path_compatibility
from .execution_policy import is_real_execution_authorized
from .postprocess.multiwfn import probe_version as probe_multiwfn_version
from .security import get_allowed_cache_roots, get_allowed_read_roots, get_allowed_write_roots


def _env_cmd(var_name: str, example_win: str, example_posix: str) -> str:
    if os.name == "nt":
        return f'$env:{var_name} = "{example_win}"'
    return f'export {var_name}="{example_posix}"'


def _is_executable(path: Optional[Path]) -> bool:
    if not path or not path.exists() or not path.is_file():
        return False
    if os.name == "nt":
        return path.suffix.lower() in {".exe", ".bat", ".cmd", ".com", ""} or os.access(path, os.X_OK)
    return os.access(path, os.X_OK)


def _probe_obabel_version(exe: Optional[Path]) -> Optional[str]:
    if not exe or not exe.exists():
        return None
    try:
        proc = subprocess.run(
            [str(exe), "-V"],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            timeout=8,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        txt, _ = decode_bytes_smart((proc.stdout or b"") + (proc.stderr or b""))
        first = next((ln.strip() for ln in txt.splitlines() if ln.strip()), "")
        return first[:120] if first else None
    except Exception:
        return None


def _probe_vmd_hint(exe: Optional[Path]) -> Optional[str]:
    if not exe or not exe.exists():
        return None
    # VMD GUI launches if invoked without -dispdev text -e; inspect parent folder name / binary size safely
    parent_name = exe.resolve().parent.name
    return f"detected ({parent_name})" if parent_name else "detected"


def _probe_gaussian_hint(exe: Optional[Path]) -> Optional[str]:
    if not exe or not exe.exists():
        return None
    # Never invoke g16 without arguments (it blocks waiting on stdin). Inspect resolved path & g16root safely.
    resolved = exe.resolve()
    g16root = os.environ.get("g16root") or os.environ.get("GAUSS_EXEDIR")
    if g16root:
        return f"resolved={resolved.name} (g16root={g16root})"
    return f"resolved={resolved.name} ({resolved.stat().st_size // 1024} KB)"


def _probe_dir_writable(path: Path) -> tuple[bool, Optional[str]]:
    try:
        path.mkdir(parents=True, exist_ok=True)
        fd, tmp_name = tempfile.mkstemp(prefix=".doctor_probe_", dir=str(path))
        os.close(fd)
        Path(tmp_name).unlink(missing_ok=True)
        return True, None
    except Exception as exc:
        return False, str(exc)


def _detect_hpc_scheduler() -> Optional[str]:
    if os.environ.get("SLURM_JOB_ID"):
        return f"slurm (SLURM_JOB_ID={os.environ.get('SLURM_JOB_ID')})"
    if os.environ.get("PBS_JOBID"):
        return f"pbs (PBS_JOBID={os.environ.get('PBS_JOBID')})"
    if os.environ.get("JOB_ID") and os.environ.get("SGE_ROOT"):
        return f"sge (JOB_ID={os.environ.get('JOB_ID')})"
    if shutil.which("sbatch"):
        return "slurm (sbatch available)"
    if shutil.which("qsub"):
        return "pbs/sge (qsub available)"
    return None


def _check_approvals_acl(approvals_dir: Path, key_file: Path) -> Dict[str, Any]:
    """Inspect OS-level isolation of `.human_signing_key` and `approvals/`."""
    info: Dict[str, Any] = {
        "approvals_dir": str(approvals_dir),
        "key_exists": key_file.exists(),
        "env_secret_override": bool(os.environ.get("GAUSSIAN_HUMAN_APPROVAL_SECRET")),
        "posix_mode_dir": None,
        "posix_mode_key": None,
        "acl_hardened": False,
        "warnings": [],
    }
    if os.name != "nt":
        if approvals_dir.exists():
            mode_d = stat.S_IMODE(approvals_dir.stat().st_mode)
            info["posix_mode_dir"] = oct(mode_d)
            if mode_d & 0o077:
                info["warnings"].append(
                    f"approvals 目录权限过宽 ({oct(mode_d)})，建议改为 0o700 防止同组/其他用户读取。"
                )
        if key_file.exists():
            mode_k = stat.S_IMODE(key_file.stat().st_mode)
            info["posix_mode_key"] = oct(mode_k)
            if mode_k & 0o077:
                info["warnings"].append(
                    f".human_signing_key 权限过宽 ({oct(mode_k)})，建议改为 0o600。"
                )
            else:
                info["acl_hardened"] = True
    else:
        if info["env_secret_override"]:
            info["acl_hardened"] = True
        else:
            info["warnings"].append(
                "Windows 同账户 Shell 边界提示：若 Agent 拥有同 OS 用户的 PowerShell/cmd 执行权限，"
                "建议运行 scripts/harden_windows_acl.ps1 或将服务端运行在独立受限本地用户下，"
                "或通过独立进程环境注入 GAUSSIAN_HUMAN_APPROVAL_SECRET。"
            )
    return info


def run_doctor(check_path: Optional[str] = None) -> Dict[str, Any]:
    """Execute full cross-platform environment, encoding, path, and security diagnostics."""
    checks: List[Dict[str, Any]] = []

    def add_check(
        cid: str,
        category: str,
        status: str,
        summary: str,
        detail: str = "",
        remediation_cmd: Optional[str] = None,
    ) -> None:
        checks.append(
            {
                "id": cid,
                "category": category,
                "status": status,  # "pass" | "warn" | "fail"
                "summary": summary,
                "detail": detail,
                "remediation_cmd": remediation_cmd,
            }
        )

    # 1. Platform & Encoding diagnostics
    fs_enc = sys.getfilesystemencoding()
    pref_enc = locale.getpreferredencoding(False)
    stdout_enc = getattr(sys.stdout, "encoding", None) or "unknown"
    utf8_mode = bool(getattr(sys.flags, "utf8_mode", 0))
    py_utf8_env = os.environ.get("PYTHONUTF8", "")
    gbk_risk = os.name == "nt" and pref_enc.lower() in {"cp936", "gbk", "gb2312"} and not utf8_mode

    encoding_info = {
        "default_encoding": sys.getdefaultencoding(),
        "filesystem_encoding": fs_enc,
        "preferred_encoding": pref_enc,
        "stdout_encoding": stdout_enc,
        "python_utf8_mode": utf8_mode,
        "PYTHONUTF8": py_utf8_env or None,
        "PYTHONIOENCODING": os.environ.get("PYTHONIOENCODING") or None,
        "gbk_utf8_risk": gbk_risk,
    }
    if gbk_risk:
        add_check(
            "encoding_utf8_mode",
            "encoding",
            "warn",
            f"Windows 系统代码页为 {pref_enc} 且未启用 PYTHONUTF8=1（外部进程与中文路径建议开启 UTF-8 模式）",
            "后端已内置 UTF-8/GB18030 自适应解码；若其他脚本或 CLI 遇到 GBK 解码报错，建议显式设置 PYTHONUTF8=1。",
            "$env:PYTHONUTF8 = '1'; $env:PYTHONIOENCODING = 'utf-8'",
        )
    else:
        add_check(
            "encoding_utf8_mode",
            "encoding",
            "pass",
            f"编码环境兼容良好 (fs={fs_enc}, pref={pref_enc}, stdout={stdout_enc}, utf8_mode={utf8_mode})",
        )

    # 2. Python dependencies
    py_pkgs: Dict[str, Any] = {}
    for pkg_name, import_name, required in (
        ("mcp", "mcp", True),
        ("rdkit", "rdkit", True),
        ("psutil", "psutil", True),
        ("pydantic", "pydantic", True),
        ("requests", "requests", True),
        ("fastapi", "fastapi", False),
        ("uvicorn", "uvicorn", False),
        ("pillow", "PIL", False),
        ("numpy", "numpy", False),
    ):
        try:
            mod = __import__(import_name)
            ver = getattr(mod, "__version__", "installed")
            py_pkgs[pkg_name] = {"installed": True, "version": str(ver)}
        except Exception as exc:
            py_pkgs[pkg_name] = {"installed": False, "error": str(exc)}
            if required:
                add_check(
                    f"pkg_{pkg_name}",
                    "python",
                    "fail",
                    f"缺少必需 Python 依赖：{pkg_name}",
                    str(exc),
                    "pip install -r requirements-mcp.txt",
                )
            else:
                add_check(
                    f"pkg_{pkg_name}",
                    "python",
                    "warn",
                    f"缺少可选 Python 依赖：{pkg_name}",
                    str(exc),
                    "pip install -r requirements-mcp.txt",
                )
    if all(py_pkgs[p]["installed"] for p in ("mcp", "rdkit", "psutil", "pydantic", "requests")):
        add_check("python_core_deps", "python", "pass", "核心 Python/MCP/RDKit 依赖全部就绪")

    # 3. External executables
    executables: Dict[str, Any] = {}
    g16_path = Path(settings.gaussian_exe) if settings.gaussian_exe else None
    g16_found = bool(g16_path and g16_path.exists())
    g16_exec = _is_executable(g16_path)
    g16_compat = inspect_path_compatibility(g16_path) if g16_path else {}
    executables["gaussian"] = {
        "path": str(g16_path) if g16_path else None,
        "found": g16_found,
        "executable": g16_exec,
        "version_hint": _probe_gaussian_hint(g16_path) if g16_found else None,
        "path_compat": g16_compat,
    }
    if not g16_found:
        add_check(
            "exe_gaussian",
            "executables",
            "warn",
            "未检测到 Gaussian 16 (g16) 可执行文件（输入生成/日志解析/Mock 仍可离线运行）",
            f"当前探测路径: {settings.gaussian_exe}",
            _env_cmd("GAUSSIAN_EXE", r"<PATH_TO_G16>\g16.exe", "/opt/gaussian/g16/g16"),
        )
    elif not g16_exec:
        add_check(
            "exe_gaussian",
            "executables",
            "fail",
            f"检测到 g16 文件但缺少可执行权限：{g16_path}",
            "",
            f'chmod +x "{g16_path}"' if os.name != "nt" else None,
        )
    elif g16_compat.get("has_spaces") or g16_compat.get("has_non_ascii"):
        add_check(
            "exe_gaussian",
            "executables",
            "warn",
            f"Gaussian 可执行路径包含空格或非 ASCII 字符：{g16_path}",
            "; ".join(g16_compat.get("warnings", [])),
            _env_cmd("GAUSSIAN_EXE", r"<ASCII_NO_SPACE_PATH>\g16.exe", "/opt/g16/g16"),
        )
    else:
        add_check("exe_gaussian", "executables", "pass", f"Gaussian 16 就绪：{g16_path}")

    fchk_path = settings.formchk_exe
    fchk_found = bool(fchk_path and Path(fchk_path).exists())
    fchk_exec = _is_executable(Path(fchk_path)) if fchk_found else False
    executables["formchk"] = {
        "path": str(fchk_path) if fchk_path else None,
        "found": fchk_found,
        "executable": fchk_exec,
    }
    if not fchk_found:
        add_check(
            "exe_formchk",
            "executables",
            "warn",
            "未检测到 formchk 工具（仅影响 .chk -> .fchk 自动转换，直接传入 .fchk 不受影响）",
            f"当前探测路径: {fchk_path}",
            _env_cmd("FORMCHK_EXE", r"<PATH_TO_G16>\formchk.exe", "/opt/gaussian/g16/formchk"),
        )
    else:
        add_check("exe_formchk", "executables", "pass", f"formchk 就绪：{fchk_path}")

    mwfn_path = settings.multiwfn_exe
    mwfn_found = bool(mwfn_path and Path(mwfn_path).exists())
    mwfn_exec = _is_executable(Path(mwfn_path)) if mwfn_found else False
    mwfn_ver = probe_multiwfn_version() if mwfn_found and mwfn_exec else None
    mwfn_compat = inspect_path_compatibility(mwfn_path) if mwfn_path else {}
    executables["multiwfn"] = {
        "path": str(mwfn_path) if mwfn_path else None,
        "found": mwfn_found,
        "executable": mwfn_exec,
        "version": mwfn_ver,
        "expected_version": settings.expected_multiwfn_version,
        "path_compat": mwfn_compat,
    }
    if not mwfn_found:
        add_check(
            "exe_multiwfn",
            "executables",
            "warn",
            "未检测到 Multiwfn（仅影响轨道/ESP/RDG 格点生成，mo_levels 直接读 .fchk 不受影响）",
            f"当前探测路径: {mwfn_path}",
            _env_cmd("MULTIWFN_EXE", r"<PATH_TO_MULTIWFN>\Multiwfn.exe", "/opt/Multiwfn/Multiwfn_noGUI"),
        )
    else:
        add_check(
            "exe_multiwfn",
            "executables",
            "pass",
            f"Multiwfn 就绪：{mwfn_path} (version={mwfn_ver or 'unknown'})",
        )

    vmd_path = settings.vmd_exe
    vmd_found = bool(vmd_path and Path(vmd_path).exists())
    vmd_exec = _is_executable(Path(vmd_path)) if vmd_found else False
    executables["vmd"] = {
        "path": str(vmd_path) if vmd_path else None,
        "found": vmd_found,
        "executable": vmd_exec,
        "hint": _probe_vmd_hint(Path(vmd_path)) if vmd_found else None,
    }
    if not vmd_found:
        add_check(
            "exe_vmd",
            "executables",
            "warn",
            "未检测到 VMD（可使用 render=False 仅导出 .cub 与 Tcl 脚本）",
            f"当前探测路径: {vmd_path}",
            _env_cmd("VMD_EXE", r"<PATH_TO_VMD>\vmd.exe", "/usr/local/bin/vmd"),
        )
    else:
        add_check("exe_vmd", "executables", "pass", f"VMD 就绪：{vmd_path}")

    ob_path = settings.obabel_exe
    ob_found = bool(ob_path and Path(ob_path).exists())
    ob_ver = _probe_obabel_version(Path(ob_path)) if ob_found else None
    executables["openbabel"] = {
        "path": str(ob_path) if ob_path else None,
        "found": ob_found,
        "executable": _is_executable(Path(ob_path)) if ob_found else False,
        "version": ob_ver,
    }
    if not ob_found:
        add_check(
            "exe_openbabel",
            "executables",
            "warn",
            "未检测到 Open Babel (obabel)，结构提取将自动使用 RDKit 兜底（仅 .cdxml 等特殊格式受限）",
            f"当前探测路径: {ob_path}",
            _env_cmd("OBABEL_EXE", r"<PATH_TO_OPENBABEL>\obabel.exe", "/usr/bin/obabel"),
        )
    else:
        add_check("exe_openbabel", "executables", "pass", f"Open Babel 就绪：{ob_path} ({ob_ver or 'ok'})")

    # 4. Directories & space/Chinese compatibility
    env_work = os.environ.get("GAUSSIAN_WORK_DIR", "").strip()
    env_data = os.environ.get("GAUSSIAN_DATA_DIR", "").strip()
    work_dir = Path(env_work) if env_work else settings.work_dir
    data_dir = Path(env_data) if env_data else settings.data_dir
    basis_cache_dir = get_allowed_cache_roots()[0] if get_allowed_cache_roots() else (data_dir / "basis_cache")
    approvals_dir = data_dir / "approvals"

    directories: Dict[str, Any] = {}
    for label, dpath, critical in (
        ("work_dir", work_dir, True),
        ("data_dir", data_dir, True),
        ("basis_cache", basis_cache_dir, False),
    ):
        writable, werr = _probe_dir_writable(dpath)
        compat = inspect_path_compatibility(dpath)
        directories[label] = {
            "path": str(dpath),
            "exists": dpath.exists(),
            "writable": writable,
            "write_error": werr,
            "path_compat": compat,
        }
        if not writable:
            add_check(
                f"dir_{label}_writable",
                "directories",
                "fail" if critical else "warn",
                f"目录不可写：{dpath}",
                werr or "",
                _env_cmd(
                    "GAUSSIAN_WORK_DIR" if label == "work_dir" else "GAUSSIAN_DATA_DIR",
                    r"<WRITABLE_ASCII_DIR>",
                    "/tmp/gaussian_work",
                ),
            )
        elif compat["has_spaces"] or compat["has_non_ascii"] or compat["windows_max_path_risk"]:
            add_check(
                f"dir_{label}_compat",
                "directories",
                "warn",
                f"工作目录存在空格/中文/超长路径兼容风险：{dpath}",
                "; ".join(compat["warnings"]),
                _env_cmd(
                    "GAUSSIAN_WORK_DIR" if label == "work_dir" else "GAUSSIAN_DATA_DIR",
                    r"D:\qc_work" if label == "work_dir" else r"D:\qc_data",
                    "/scratch/$USER/gaussian_work",
                ),
            )
        else:
            add_check(
                f"dir_{label}_compat",
                "directories",
                "pass",
                f"目录可写且纯 ASCII 无空格：{dpath}",
            )

    if check_path:
        target_compat = inspect_path_compatibility(check_path)
        directories["checked_target"] = target_compat
        if target_compat["warnings"]:
            add_check(
                "checked_target_path",
                "directories",
                "warn",
                f"目标路径含空格/中文或超长风险：{check_path}",
                "; ".join(target_compat["warnings"]),
            )
        else:
            add_check("checked_target_path", "directories", "pass", f"目标路径兼容检查通过：{check_path}")

    # 5. Three-layer Security Gate & Audit Trail
    key_file = approvals_dir / ".human_signing_key"
    acl_info = _check_approvals_acl(approvals_dir, key_file)
    real_exec = is_real_execution_authorized()
    policy_secret_set = bool(os.environ.get("GAUSSIAN_POLICY_SECRET"))
    audit_report = read_audit_entries(limit=5, verify_chain=True)

    security_gates = {
        "layer_1_file_integrity": {
            "policy_secret_env_configured": policy_secret_set,
            "mode": "env_persistent" if policy_secret_set else "process_ephemeral",
        },
        "layer_2_host_execution_gate": {
            "GAUSSIAN_ALLOW_REAL_EXECUTION": real_exec,
            "safe_default": not real_exec,
        },
        "layer_3_human_authorization": acl_info,
        "allowed_read_roots": [str(p) for p in get_allowed_read_roots()],
        "allowed_write_roots": [str(p) for p in get_allowed_write_roots()],
        "audit_trail": {
            "path": str(get_audit_log_path()),
            "exists": get_audit_log_path().exists(),
            "total_entries": audit_report["total_entries"],
            "chain_valid": audit_report["chain_valid"],
        },
    }

    if real_exec:
        add_check(
            "gate_host_execution",
            "security",
            "warn",
            "GAUSSIAN_ALLOW_REAL_EXECUTION=true 已开启真实计算宿主机开关（仍受人工 HMAC 令牌约束）",
            "日常开发/CI 推荐设为 false。",
            _env_cmd("GAUSSIAN_ALLOW_REAL_EXECUTION", "false", "false"),
        )
    else:
        add_check(
            "gate_host_execution",
            "security",
            "pass",
            "宿主机真实执行门禁处于安全默认关闭状态 (GAUSSIAN_ALLOW_REAL_EXECUTION=false)",
        )

    if acl_info["warnings"]:
        rem = (
            r'powershell -ExecutionPolicy Bypass -File .\scripts\harden_windows_acl.ps1'
            if os.name == "nt"
            else f'chmod 700 "{approvals_dir}" && ([ ! -f "{key_file}" ] || chmod 600 "{key_file}")'
        )
        add_check(
            "gate_same_user_isolation",
            "security",
            "warn",
            "人工授权密钥同用户隔离建议：" + acl_info["warnings"][0],
            "详见 SECURITY.md §1.3 同用户 Shell 隔离加固建议。",
            rem,
        )
    else:
        add_check(
            "gate_same_user_isolation",
            "security",
            "pass",
            "人工授权密钥隔离配置符合最小权限要求",
        )

    if not audit_report["chain_valid"]:
        add_check(
            "audit_chain_integrity",
            "security",
            "fail",
            "执行审计日志哈希链校验失败（检测到篡改或损坏）",
            "; ".join(audit_report["chain_errors"][:3]),
            "python -m backend.audit_log --format json",
        )
    else:
        add_check(
            "audit_chain_integrity",
            "security",
            "pass",
            f"执行审计日志校验正常 (entries={audit_report['total_entries']})",
        )

    fail_count = sum(1 for c in checks if c["status"] == "fail")
    warn_count = sum(1 for c in checks if c["status"] == "warn")
    pass_count = sum(1 for c in checks if c["status"] == "pass")

    if fail_count > 0:
        overall = "action_required"
    elif warn_count > 0:
        overall = "warnings"
    else:
        overall = "healthy"

    return {
        "ok": fail_count == 0,
        "overall_status": overall,
        "summary": {
            "pass": pass_count,
            "warn": warn_count,
            "fail": fail_count,
        },
        "server_version": SERVICE_VERSION,
        "timestamp": round(time.time(), 3),
        "platform": {
            "system": platform.system(),
            "release": platform.release(),
            "machine": platform.machine(),
            "python_version": platform.python_version(),
            "is_frozen": getattr(sys, "frozen", False),
            "hpc_scheduler": _detect_hpc_scheduler(),
        },
        "encoding": encoding_info,
        "executables": executables,
        "python_packages": py_pkgs,
        "directories": directories,
        "security_gates": security_gates,
        "checks": checks,
    }


def format_doctor_text(report: Dict[str, Any]) -> str:
    """Render human-readable terminal output for `gp doctor`."""
    lines: List[str] = []
    plat = report["platform"]
    enc = report["encoding"]
    lines.append(
        f"=== Gaussian DSH / MCP Environment Doctor (v{report['server_version']}) ==="
    )
    lines.append(
        f"Platform : {plat['system']} {plat['release']} ({plat['machine']}) | Python {plat['python_version']}"
        + (f" | HPC: {plat['hpc_scheduler']}" if plat.get("hpc_scheduler") else "")
    )
    lines.append(
        f"Encoding : fs={enc['filesystem_encoding']} | pref={enc['preferred_encoding']} | "
        f"stdout={enc['stdout_encoding']} | utf8_mode={enc['python_utf8_mode']}"
    )
    lines.append("")
    for item in report["checks"]:
        badge = {"pass": "[PASS]", "warn": "[WARN]", "fail": "[FAIL]"}.get(item["status"], "[INFO]")
        lines.append(f"{badge} [{item['category']}] {item['summary']}")
        if item.get("detail"):
            lines.append(f"       detail: {item['detail']}")
        if item.get("remediation_cmd"):
            lines.append(f"       fix   : {item['remediation_cmd']}")
    s = report["summary"]
    lines.append("")
    lines.append(
        f"Overall: {report['overall_status'].upper()} (pass={s['pass']}, warn={s['warn']}, fail={s['fail']})"
    )
    return "\n".join(lines)


def main(argv: Optional[List[str]] = None) -> int:
    ensure_utf8_stdio()
    parser = argparse.ArgumentParser(description="Diagnose Gaussian, Multiwfn, VMD, encoding, path, and security readiness.")
    parser.add_argument("--json", action="store_true", dest="as_json", help="Print JSON diagnostic report")
    parser.add_argument("--strict", action="store_true", help="Exit non-zero on WARN as well as FAIL")
    parser.add_argument("--check-path", default=None, help="Inspect an extra target file/directory path for space/CJK compatibility")
    args = parser.parse_args(argv)

    report = run_doctor(check_path=args.check_path)
    if args.as_json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(format_doctor_text(report))

    if report["summary"]["fail"] > 0:
        return 1
    if args.strict and report["summary"]["warn"] > 0:
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
