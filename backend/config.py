"""Gaussian DSH 插件后端配置（跨平台自动探测，零硬编码本机路径）。"""
from __future__ import annotations

import os
import shutil
import string
import sys
from pathlib import Path
from typing import Iterable, Optional

SERVICE_VERSION: str = "0.9.2"


def _env_bool(name: str, default: bool) -> bool:
    val = os.environ.get(name)
    if val is None:
        return default
    return val.strip().lower() in {"1", "true", "yes", "on"}


def _env_path(name: str, default: Optional[str] = None) -> Optional[Path]:
    val = os.environ.get(name)
    if val is None or val.strip() == "":
        return Path(default) if default else None
    return Path(val.strip())


def _which_any(names: Iterable[str]) -> Optional[Path]:
    for name in names:
        hit = shutil.which(name)
        if hit:
            return Path(hit)
    return None


def _iter_existing_drive_roots() -> list[Path]:
    """Enumerate available fixed/removable drive roots on Windows without probing A:/B:."""
    if os.name != "nt":
        return []
    try:
        import ctypes

        bitmask = ctypes.windll.kernel32.GetLogicalDrives()
        roots: list[Path] = []
        for idx, letter in enumerate(string.ascii_uppercase):
            if idx < 2:  # Skip legacy floppy A:/B:
                continue
            if bitmask & (1 << idx):
                roots.append(Path(f"{letter}:/"))
        return roots
    except Exception:
        return [Path(f"{letter}:/") for letter in "CDEFGHIJKLMNOPQRSTUVWXYZ" if Path(f"{letter}:/").exists()]


def _discover_gaussian_exe() -> str:
    env_val = os.environ.get("GAUSSIAN_EXE", "").strip()
    if env_val:
        return env_val

    for root_var in ("g16root", "GAUSS_EXEDIR"):
        root_val = os.environ.get(root_var, "").strip()
        if root_val:
            base = Path(root_val)
            names = ("g16.exe", "g16", "g09.exe", "g09") if os.name == "nt" else ("g16", "g09")
            for sub in (base, base / "g16", base / "g09"):
                for n in names:
                    cand = sub / n
                    if cand.is_file():
                        return str(cand)

    path_names = ("g16.exe", "g16", "g09.exe", "g09") if os.name == "nt" else ("g16", "g09")
    hit = _which_any(path_names)
    if hit:
        return str(hit)

    if os.name == "nt":
        for drive in _iter_existing_drive_roots():
            for rel in ("G16W/g16.exe", "g16w/g16.exe", "Gaussian/G16W/g16.exe", "G09W/g09.exe"):
                cand = drive / rel
                if cand.is_file():
                    return str(cand)
        return "g16.exe"

    for posix_dir in ("/usr/local/g16", "/opt/gaussian/g16", "/opt/g16", "/usr/local/gaussian/g16"):
        cand = Path(posix_dir) / "g16"
        if cand.is_file():
            return str(cand)
    return "g16"


def _discover_formchk_exe(gaussian_exe: str) -> Optional[Path]:
    env_val = os.environ.get("FORMCHK_EXE", "").strip()
    if env_val:
        return Path(env_val)

    fname = "formchk.exe" if os.name == "nt" else "formchk"
    if gaussian_exe:
        g_path = Path(gaussian_exe)
        sibling = g_path.parent / fname
        if sibling.is_file():
            return sibling

    hit = _which_any(("formchk.exe", "formchk") if os.name == "nt" else ("formchk",))
    if hit:
        return hit

    if os.name == "nt":
        for drive in _iter_existing_drive_roots():
            for rel in ("G16W/formchk.exe", "g16w/formchk.exe", "G09W/formchk.exe"):
                cand = drive / rel
                if cand.is_file():
                    return cand
    return Path(fname)


def _discover_multiwfn_exe() -> Optional[Path]:
    env_val = os.environ.get("MULTIWFN_EXE", "").strip()
    if env_val:
        return Path(env_val)

    mw_root = os.environ.get("Multiwfnpath", "").strip() or os.environ.get("MULTIWFN_DIR", "").strip()
    if mw_root:
        for name in ("Multiwfn_noGUI", "Multiwfn", "Multiwfn.exe"):
            cand = Path(mw_root) / name
            if cand.is_file():
                return cand

    names = ("Multiwfn.exe", "Multiwfn_noGUI.exe", "Multiwfn_noGUI", "Multiwfn") if os.name == "nt" else ("Multiwfn_noGUI", "Multiwfn")
    hit = _which_any(names)
    if hit:
        return hit

    if os.name == "nt":
        for drive in _iter_existing_drive_roots():
            mw_dir = drive / "Multiwfn"
            if mw_dir.is_dir():
                for cand in sorted(mw_dir.glob("Multiwfn*/Multiwfn.exe")):
                    if cand.is_file():
                        return cand
                if (mw_dir / "Multiwfn.exe").is_file():
                    return mw_dir / "Multiwfn.exe"
        return Path("Multiwfn.exe")

    for posix_cand in (
        Path("/opt/Multiwfn/Multiwfn_noGUI"),
        Path("/opt/Multiwfn/Multiwfn"),
        Path("/usr/local/bin/Multiwfn_noGUI"),
    ):
        if posix_cand.is_file():
            return posix_cand
    return Path("Multiwfn_noGUI")


def _discover_vmd_exe() -> Optional[Path]:
    env_val = os.environ.get("VMD_EXE", "").strip()
    if env_val:
        return Path(env_val)

    hit = _which_any(("vmd.exe", "vmd") if os.name == "nt" else ("vmd",))
    if hit:
        return hit

    if os.name == "nt":
        for drive in _iter_existing_drive_roots():
            cand = drive / "VMD" / "vmd.exe"
            if cand.is_file():
                return cand
        return Path("vmd.exe")
    return Path("vmd")


def _default_data_dir() -> Path:
    val = os.environ.get("GAUSSIAN_DATA_DIR", "").strip()
    return Path(val) if val else (Path.home() / ".gaussian-dsh")


def _default_work_dir(data_dir: Path) -> Path:
    val = os.environ.get("GAUSSIAN_WORK_DIR", "").strip()
    if val:
        return Path(val)
    return data_dir / "gjf"


def _default_sobko_dir() -> Optional[Path]:
    val = os.environ.get("SOBKO_PROJECT_DIR", "").strip()
    return Path(val) if val else None


class Settings:
    """运行时配置，支持环境变量覆盖与跨平台 PATH/标准目录自动探测。"""

    # 数据目录（任务数据库、日志）
    data_dir: Path = _default_data_dir()
    # Gaussian 可执行文件（Windows g16.exe / Linux g16）
    gaussian_exe: str = _discover_gaussian_exe()
    # formchk 可执行文件（Gaussian 工具，chk → fchk）
    formchk_exe: Optional[Path] = _discover_formchk_exe(gaussian_exe)
    # 默认工作目录（默认 ~/.gaussian-dsh/gjf，可用 GAUSSIAN_WORK_DIR 覆盖）
    work_dir: Path = _default_work_dir(data_dir)
    # 默认内存与核数（可根据宿主机硬件调整环境变量）
    default_mem: str = os.environ.get("GAUSSIAN_DEFAULT_MEM", "12GB")
    default_nproc: int = int(os.environ.get("GAUSSIAN_DEFAULT_NPROC", "8"))
    # 后端监听
    host: str = os.environ.get("GAUSSIAN_BACKEND_HOST", "127.0.0.1")
    port: int = int(os.environ.get("GAUSSIAN_BACKEND_PORT", "8765"))
    # 可选 Sobko 知识库项目路径（未配置则为 None，优雅跳过）
    sobko_project_dir: Optional[Path] = _default_sobko_dir()
    # Sobko 检索模式：bm25_only（轻量，默认）或 hybrid（需 Ollama embedding + rerank）
    sobko_mode: str = os.environ.get("SOBKO_MODE", "bm25_only")
    # PyInstaller 冻结模式下，运行 Sobko 子进程使用的 Python 解释器
    sobko_python_exe: Optional[Path] = _env_path("SOBKO_PYTHON_EXE", None)
    # BSE 基组库 API
    bse_api_base: str = os.environ.get("BSE_API_BASE", "https://www.basissetexchange.org/api")

    # ===== Multiwfn / VMD 后处理配置（环境变量 > PATH > 标准目录探测） =====
    multiwfn_exe: Optional[Path] = _discover_multiwfn_exe()
    vmd_exe: Optional[Path] = _discover_vmd_exe()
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

    # ===== Artifact GC（天） =====
    cube_ttl_days: int = int(os.environ.get("GC_CUBE_TTL_DAYS", "7"))
    image_ttl_days: int = int(os.environ.get("GC_IMAGE_TTL_DAYS", "30"))
    log_ttl_days: int = int(os.environ.get("GC_LOG_TTL_DAYS", "30"))
    gc_on_startup: bool = _env_bool("GC_ON_STARTUP", True)

    # ===== Multiwfn 期望版本（profile fail-fast） =====
    expected_multiwfn_version: str = os.environ.get("MULTIWFN_EXPECTED_VERSION", "3.8")

    def __init__(self) -> None:
        self.work_dir.mkdir(parents=True, exist_ok=True)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        (self.data_dir / "logs").mkdir(parents=True, exist_ok=True)
        (self.data_dir / "jobs").mkdir(parents=True, exist_ok=True)
        (self.data_dir / "postprocess").mkdir(parents=True, exist_ok=True)
        self._resolve_obabel()

    def _resolve_obabel(self) -> None:
        """定位 obabel 可执行文件：内嵌运行时 > 环境变量 OBABEL_EXE > 系统 PATH。"""
        exe_name = "obabel.exe" if os.name == "nt" else "obabel"
        candidates: list[Path] = []
        if getattr(sys, "frozen", False):
            exe_dir = Path(sys.executable).resolve().parent
            candidates.append(exe_dir.parent / "openbabel" / "bin" / exe_name)
        else:
            candidates.append(
                Path(__file__).resolve().parent.parent
                / "thirdparty" / "openbabel" / "bin" / exe_name
            )
        env = os.environ.get("OBABEL_EXE", "").strip()
        if env:
            candidates.append(Path(env))
        which_obabel = _which_any(("obabel.exe", "obabel") if os.name == "nt" else ("obabel",))
        if which_obabel:
            candidates.append(which_obabel)
        for c in candidates:
            if c.is_file():
                self.obabel_exe = c
                return
        self.obabel_exe = None


settings = Settings()
