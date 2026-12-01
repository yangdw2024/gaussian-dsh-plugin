"""Gaussian DSH 插件后端配置。"""
from __future__ import annotations

import os
import shutil
from pathlib import Path
from typing import Optional, Sequence

SERVICE_VERSION: str = "0.3.0"


def _env_bool(name: str, default: bool) -> bool:
    val = os.environ.get(name)
    if val is None:
        return default
    return val.strip().lower() in {"1", "true", "yes", "on"}


def _env_path(name: str, default: Optional[str] = None) -> Optional[Path]:
    val = os.environ.get(name)
    if val is None or val.strip() == "":
        return Path(default) if default else None
    return Path(val)


def _detect_executable(env_name: str, candidates: Sequence[str]) -> Optional[Path]:
    """Resolve an executable path via environment variable first, then PATH lookup."""
    env_val = os.environ.get(env_name)
    if env_val and env_val.strip():
        return Path(env_val.strip())
    for cmd in candidates:
        found = shutil.which(cmd)
        if found:
            return Path(found)
    return None


def _detect_gaussian_exe() -> str:
    found = _detect_executable("GAUSSIAN_EXE", ("g16", "g16.exe", "g09", "g09.exe"))
    return str(found) if found else "g16"


def _detect_formchk_exe(gaussian_exe: str) -> Optional[Path]:
    found = _detect_executable("FORMCHK_EXE", ("formchk", "formchk.exe"))
    if found:
        return found
    if gaussian_exe:
        g_path = Path(gaussian_exe)
        if g_path.is_file():
            for name in ("formchk.exe", "formchk"):
                sibling = g_path.parent / name
                if sibling.is_file():
                    return sibling
    return None


def _default_data_dir() -> Path:
    val = os.environ.get("GAUSSIAN_DATA_DIR")
    return Path(val) if val else (Path.home() / ".gaussian-dsh")


def _default_work_dir(data_dir: Path) -> Path:
    val = os.environ.get("GAUSSIAN_WORK_DIR")
    if val and val.strip():
        return Path(val.strip())
    return data_dir / "gjf"


class Settings:
    """运行时配置，支持环境变量覆盖与 PATH 自动探测。"""

    # 数据目录（任务数据库、日志）
    data_dir: Path = _default_data_dir()
    # Gaussian 可执行文件（优先读 GAUSSIAN_EXE，其次 PATH 自动探测）
    gaussian_exe: str = _detect_gaussian_exe()
    # formchk 可执行文件（Gaussian 工具，chk → fchk）
    formchk_exe: Optional[Path] = _detect_formchk_exe(gaussian_exe)
    # 默认工作目录（输入/输出/chk 存放；默认回退到 ~/.gaussian-dsh/gjf）
    work_dir: Path = _default_work_dir(data_dir)
    # 默认内存与核数
    default_mem: str = os.environ.get("GAUSSIAN_DEFAULT_MEM", "12GB")
    default_nproc: int = int(os.environ.get("GAUSSIAN_DEFAULT_NPROC", "8"))
    # 后端监听
    host: str = os.environ.get("GAUSSIAN_BACKEND_HOST", "127.0.0.1")
    port: int = int(os.environ.get("GAUSSIAN_BACKEND_PORT", "8765"))
    # 可选 Sobko 知识库项目路径（仅当用户设置 SOBKO_PROJECT_DIR 时启用）
    sobko_project_dir: Optional[Path] = _env_path("SOBKO_PROJECT_DIR", None)
    # Sobko 检索模式：bm25_only（轻量，默认）或 hybrid（需 Ollama embedding + rerank）
    sobko_mode: str = os.environ.get("SOBKO_MODE", "bm25_only")
    # PyInstaller 冻结模式下，运行 Sobko 子进程使用的 Python 解释器
    sobko_python_exe: Optional[Path] = _env_path("SOBKO_PYTHON_EXE", None)
    # BSE 基组库 API
    bse_api_base: str = os.environ.get("BSE_API_BASE", "https://www.basissetexchange.org/api")

    # ===== Multiwfn / VMD 后处理配置（环境变量优先，其次 PATH 自动探测） =====
    multiwfn_exe: Optional[Path] = _detect_executable(
        "MULTIWFN_EXE", ("Multiwfn", "Multiwfn.exe", "Multiwfn_noGUI")
    )
    vmd_exe: Optional[Path] = _detect_executable("VMD_EXE", ("vmd", "vmd.exe"))
    # OpenBabel：用于从 mol/sdf/cdxml/xyz 等文件识别结构并转 SMILES（自动判键）。
    # 优先用插件内嵌 thirdparty/openbabel（便携），找不到再回退环境变量或 PATH。
    obabel_exe: Optional[Path] = None
    multiwfn_threads: int = int(os.environ.get("MULTIWFN_THREADS", "2"))
    postprocess_max_grid_points: int = int(
        os.environ.get("POSTPROCESS_MAX_GRID_POINTS", "16000000")
    )

    # ===== 后端内存监控 =====
    backend_rss_soft_mb: int = int(os.environ.get("BACKEND_RSS_SOFT_MB", "1024"))
    backend_rss_hard_mb: int = int(os.environ.get("BACKEND_RSS_HARD_MB", "1800"))

    # ===== Managed 模式 token（DSH 插件 spawn 时注入） =====
    managed_token: Optional[str] = os.environ.get("GAUSSIAN_MANAGED_TOKEN")

    # ===== M6 加固：大体系预检 =====
    # 原子数硬上限（超过直接拒绝，避免单机内存溢出）
    max_atoms: int = int(os.environ.get("GAUSSIAN_MAX_ATOMS", "300"))

    # ===== M6 加固：Artifact GC（天） =====
    cube_ttl_days: int = int(os.environ.get("GC_CUBE_TTL_DAYS", "7"))
    image_ttl_days: int = int(os.environ.get("GC_IMAGE_TTL_DAYS", "30"))
    log_ttl_days: int = int(os.environ.get("GC_LOG_TTL_DAYS", "30"))
    gc_on_startup: bool = _env_bool("GC_ON_STARTUP", True)

    # ===== M6 加固：Multiwfn 期望版本（profile fail-fast） =====
    expected_multiwfn_version: str = os.environ.get("MULTIWFN_EXPECTED_VERSION", "3.8")

    def __init__(self) -> None:
        self.work_dir.mkdir(parents=True, exist_ok=True)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        (self.data_dir / "logs").mkdir(parents=True, exist_ok=True)
        (self.data_dir / "jobs").mkdir(parents=True, exist_ok=True)
        (self.data_dir / "postprocess").mkdir(parents=True, exist_ok=True)
        self._resolve_obabel()

    def _resolve_obabel(self) -> None:
        """定位 obabel：内嵌 thirdparty > 环境变量 OBABEL_EXE > PATH 自动探测。"""
        import sys

        candidates = []
        if getattr(sys, "frozen", False):
            # exe: runtimes/win32-x64/gaussian-backend/gaussian-backend.exe
            # 内嵌: runtimes/win32-x64/openbabel/bin/obabel.exe
            exe_dir = Path(sys.executable).resolve().parent
            candidates.append(exe_dir.parent / "openbabel" / "bin" / "obabel.exe")
        else:
            # 开发模式：config.py 在 <root>/backend/config.py → root = parent.parent
            candidates.append(
                Path(__file__).resolve().parent.parent
                / "thirdparty" / "openbabel" / "bin" / "obabel.exe"
            )
        env = os.environ.get("OBABEL_EXE")
        if env and env.strip():
            candidates.append(Path(env.strip()))
        which_obabel = shutil.which("obabel") or shutil.which("obabel.exe")
        if which_obabel:
            candidates.append(Path(which_obabel))
        for c in candidates:
            if c.is_file():
                self.obabel_exe = c
                return
        self.obabel_exe = None


settings = Settings()
