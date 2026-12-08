"""进程工具函数：子进程启动、日志落盘、进程树管理。

所有子进程统一用参数数组（shell=False），避免路径带空格时手工拼 shell 命令。
长输出全部落文件，不 PIPE 到内存。
"""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path
from typing import List, Optional

from .encoding_utils import decode_bytes_smart


def is_frozen() -> bool:
    """判断是否在 PyInstaller 冻结模式下运行。"""
    return getattr(sys, "frozen", False)


def get_sobko_python_exe() -> Path:
    """获取 Sobko 子进程使用的 Python 可执行文件路径。

    非冻结模式：直接用 sys.executable（当前 Python）。
    冻结模式：必须通过 SOBKO_PYTHON_EXE 环境变量指定，因为 sys.executable
              此时指向 gaussian-backend.exe 自己，不再是 python.exe。
    """
    if not is_frozen():
        return Path(sys.executable)

    env_val = os.environ.get("SOBKO_PYTHON_EXE", "")
    if not env_val:
        raise RuntimeError(
            "冻结模式下必须设置 SOBKO_PYTHON_EXE 环境变量，"
            "指向用于运行 Sobko MCP server 的 Python 解释器。"
        )
    path = Path(env_val)
    if not path.is_file():
        raise RuntimeError(f"SOBKO_PYTHON_EXE 指定的文件不存在：{path}")
    return path


def spawn_subprocess(
    cmd: List[str],
    cwd: Optional[Path] = None,
    stdout_file: Optional[Path] = None,
    stderr_file: Optional[Path] = None,
    env: Optional[dict] = None,
) -> subprocess.Popen:
    """启动子进程，长输出落文件，不 PIPE 到内存。

    Args:
        cmd: 命令参数数组（不要拼 shell 字符串）
        cwd: 工作目录
        stdout_file: stdout 重定向到的文件路径
        stderr_file: stderr 重定向到的文件路径
        env: 环境变量（默认继承当前进程）

    Returns:
        subprocess.Popen 对象
    """
    stdout_handle: object = subprocess.DEVNULL
    stderr_handle: object = subprocess.DEVNULL
    # R9: 统一收集父进程自己打开的文件句柄，Popen 后全部关闭副本（含独立 stderr 日志），
    # 避免父进程文件句柄泄漏；句柄由子进程继承持有。
    opened_handles: list = []

    # N10: stdout_file 与 stderr_file 指向同一文件时，绝不能各开一个 "w" 句柄——
    # 两句柄位置独立，会互相截断覆盖、交错写坏诊断日志。只开一次，stderr 并入 STDOUT。
    same_path = (
        stdout_file is not None and stderr_file is not None
        and Path(stdout_file).resolve() == Path(stderr_file).resolve()
    )

    # R9: 打开日志句柄与 Popen 放进同一个 try/finally——任一 open/mkdir 抛异常时，
    # 已打开的句柄也会被 finally 关闭，避免 stdout 已开、stderr 打开失败时泄漏父进程句柄。
    try:
        if stdout_file:
            stdout_file.parent.mkdir(parents=True, exist_ok=True)
            h = open(stdout_file, "w", encoding="utf-8", errors="ignore")
            opened_handles.append(h)
            stdout_handle = h

        if stderr_file and not same_path:
            stderr_file.parent.mkdir(parents=True, exist_ok=True)
            h = open(stderr_file, "w", encoding="utf-8", errors="ignore")
            opened_handles.append(h)
            stderr_handle = h
        elif same_path:
            # 同一文件：stderr 重定向到 stdout 句柄，不再二次打开
            stderr_handle = subprocess.STDOUT
        elif stdout_file:
            stderr_handle = subprocess.STDOUT

        creationflags = 0
        if os.name == "nt":
            creationflags = subprocess.CREATE_NO_WINDOW

        proc = subprocess.Popen(
            cmd,
            cwd=str(cwd) if cwd else None,
            stdin=subprocess.DEVNULL,
            stdout=stdout_handle,
            stderr=stderr_handle,
            env=env or os.environ.copy(),
            close_fds=True,
            creationflags=creationflags,
            shell=False,
        )
    finally:
        # 父进程关闭自己持有的全部副本句柄（stdout + 独立 stderr）
        for h in opened_handles:
            try:
                h.close()
            except Exception:
                pass
    return proc


def kill_process_tree(pid: int) -> None:
    """终止进程树（包括所有子进程）。

    Windows 用 taskkill /F /T /PID，POSIX 先用 psutil 杀子进程再用 SIGTERM/SIGKILL。
    禁止传入 <=0 的 PID，防止 POSIX 误杀进程组。
    """
    if not isinstance(pid, int) or isinstance(pid, bool) or pid <= 0:
        return
    if os.name == "nt":
        try:
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(pid)],
                stdin=subprocess.DEVNULL,
                capture_output=True,
                timeout=10,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            return
        except Exception:
            pass
    else:
        try:
            import psutil
            parent = psutil.Process(pid)
            children = parent.children(recursive=True)
            for child in children:
                try:
                    child.kill()
                except Exception:
                    pass
        except Exception:
            pass
    try:
        os.kill(pid, 9)
    except Exception:
        pass


def pid_alive(pid: int) -> bool:
    """检查进程是否存活（Windows / POSIX 通用，过滤 POSIX 僵尸进程）。

    Windows 下 os.kill(pid, 0) 语义不可靠，用 tasklist 精确查询 PID。
    POSIX 下 os.kill(pid, 0) 会对已退出待回收的僵尸进程 (Z) 返回存活，
    因此进一步检查 psutil.STATUS_ZOMBIE 与 /proc/<pid>/stat。
    """
    if not isinstance(pid, int) or isinstance(pid, bool) or pid <= 0:
        return False
    if os.name == "nt":
        try:
            import re
            result = subprocess.run(
                ["tasklist", "/FI", f"PID eq {pid}", "/NH"],
                stdin=subprocess.DEVNULL,
                capture_output=True,
                timeout=5,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            out_txt, _ = decode_bytes_smart(result.stdout or b"")
            return bool(re.search(rf"\b{pid}\b", out_txt))
        except Exception:
            return False
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    try:
        import psutil
        proc = psutil.Process(pid)
        if not proc.is_running() or proc.status() == psutil.STATUS_ZOMBIE:
            return False
    except Exception:
        pass
    stat_path = Path(f"/proc/{pid}/stat")
    try:
        if stat_path.is_file():
            raw = stat_path.read_text(encoding="ascii", errors="ignore")
            rparen = raw.rfind(")")
            if rparen != -1 and raw[rparen + 2 : rparen + 3] in ("Z", "X", "x"):
                return False
    except Exception:
        pass
    return True


def pid_create_time(pid: int) -> Optional[float]:
    """B9: best-effort 取进程创建时间（epoch 秒），用于识别 PID 复用；取不到返回 None。

    用已安装的 psutil；psutil 不可用或进程消失时返回 None（调用方按"不可判定"放行，
    不因此阻断正常停止）。
    """
    try:
        import psutil
        return psutil.Process(pid).create_time()
    except Exception:
        return None


def pid_is_same_instance(pid: int, expected_create_time: Optional[float]) -> Optional[bool]:
    """B9: 比对当前 PID 的创建时间与提交时记录，防范 PID 复用误杀。

    返回 True=同一实例，False=创建时间不符（PID 已被复用，禁止 taskkill）；
    expected 为空或取不到创建时间时返回 None（不可判定，不阻断）。
    """
    if not expected_create_time:
        return None
    current = pid_create_time(pid)
    if current is None:
        return None
    # 允许 1 秒抖动（时钟/调度误差）
    return abs(current - expected_create_time) <= 1.0
