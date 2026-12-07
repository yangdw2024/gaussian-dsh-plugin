#!/usr/bin/env python3
"""Stateless JSON-over-stdio bridge for QuantChem Suite Antigravity Sidecar (v0.8.1).

Zero dead code, zero hardcoded machine paths:
- Live OS PATH refresh (reads Windows User+Machine Registry PATH so newly added env vars sync immediately)
- Persistent user-local app path overrides (`~/.gaussian-dsh/apps.json`, preserved across all upgrades)
- 19-tool Open-Source & Pro Computational Chemistry Ecosystem Hub (strictly separates GUI vs CLI)
- Batch campaign scanning + peer-reviewer consistency audit + self-healing .gjf + SI_Bundle exporter
"""
from __future__ import annotations

import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


def _ensure_repo_on_path() -> Path:
    env_root = os.environ.get("QUANTCHEM_REPO_ROOT", "").strip()
    candidates: List[Path] = []
    if env_root:
        candidates.append(Path(env_root))
    here = Path(__file__).resolve()
    candidates.extend([
        here.parent.parent.parent.parent.parent,
        here.parent.parent.parent,
        Path.cwd(),
    ])
    for cand in candidates:
        if (cand / "backend" / "__init__.py").exists():
            root_str = str(cand)
            if root_str not in sys.path:
                sys.path.insert(0, root_str)
            return cand
    raise RuntimeError(
        "Cannot locate gaussian-dsh-plugin backend package. "
        "Set QUANTCHEM_REPO_ROOT or re-run install.ps1 / install.sh."
    )


ALLOWED_WAVEFUNCTION_SUFFIXES = {".fchk", ".fch", ".wfn", ".wfx", ".molden"}
MAX_CUBE_GRID_POINTS = 16_000_000

GRID_PRESETS: Dict[str, Dict[str, Any]] = {
    "coarse": {"code": 1, "axis": 80, "total": 512_000},
    "medium": {"code": 2, "axis": 150, "total": 3_375_000},
    "fine": {"code": 3, "axis": 240, "total": 13_824_000},
}

# Curated Open-Source & Pro Computational Chemistry Ecosystem Catalog (zero hardcoded paths)
ECOSYSTEM_CATALOG: List[Dict[str, Any]] = [
    # --- QC / DFT Engines (CLI) ---
    {
        "id": "gaussian", "name": "Gaussian 16", "category": "qc_engine", "kind": "cli",
        "license": "Commercial", "envVar": "GAUSSIAN_EXE", "bins": ["g16", "g16.exe", "g09"],
        "desc": "主流 DFT / TD-DFT / 频率与热力学量化计算引擎",
        "homepage": "https://gaussian.com/", "installCmd": "",
    },
    {
        "id": "orca", "name": "ORCA", "category": "qc_engine", "kind": "cli",
        "license": "Academic Free", "envVar": "QUANTCHEM_ORCA_EXE", "bins": ["orca", "orca.exe"],
        "desc": "德国马普所顶尖量化引擎（DLPNO-CCSD(T)、高效并行 DFT/TD-DFT）",
        "homepage": "https://orcaforum.kofo.mpg.de/", "installCmd": "",
    },
    {
        "id": "xtb", "name": "xTB (Grimme)", "category": "qc_engine", "kind": "cli",
        "license": "LGPL-3.0", "envVar": "QUANTCHEM_XTB_EXE", "bins": ["xtb", "xtb.exe"],
        "desc": "GFN2-xTB 半经验紧束缚引擎，大分子构象筛选与预优化神器",
        "homepage": "https://github.com/grimme-lab/xtb", "installCmd": "conda install -c conda-forge xtb",
    },
    {
        "id": "pyscf", "name": "PySCF", "category": "qc_engine", "kind": "cli",
        "license": "Apache-2.0", "envVar": "", "pyPkg": "pyscf", "bins": [],
        "desc": "顶级开源 Python 量子化学库（DFT / CASSCF / CCSD / 周期体系）",
        "homepage": "https://github.com/pyscf/pyscf", "installCmd": "pip install pyscf",
    },
    {
        "id": "psi4", "name": "Psi4", "category": "qc_engine", "kind": "cli",
        "license": "LGPL-3.0", "envVar": "QUANTCHEM_PSI4_EXE", "pyPkg": "psi4", "bins": ["psi4"],
        "desc": "开源高精度从头算量化软件（SAPT 弱相互作用分解王牌）",
        "homepage": "https://github.com/psi4/psi4", "installCmd": "conda install -c conda-forge psi4",
    },
    {
        "id": "calchem", "name": "CalChem", "category": "qc_engine", "kind": "cli",
        "license": "MIT", "envVar": "QUANTCHEM_CALCHEM_EXE", "bins": ["calchem", "calchem-cli"],
        "desc": "Rust 原生量子化学计算内核 + Gaussian/ORCA/PySCF 适配器",
        "homepage": "https://github.com/yangdw2024/CalChem", "installCmd": "pip install calchem",
    },
    # --- Wavefunction & 3D Visualizers (GUI) ---
    {
        "id": "gaussview", "name": "GaussView", "category": "visualizer", "kind": "gui",
        "license": "Commercial", "envVar": "QUANTCHEM_GAUSSVIEW_EXE", "bins": ["gview.exe", "gview", "gv"],
        "desc": "Gaussian 官方建模、振动模式查看与二面角量测桌面软件",
        "homepage": "https://gaussian.com/gaussview6/", "installCmd": "",
    },
    {
        "id": "multiwfn", "name": "Multiwfn 3.8", "category": "visualizer", "kind": "gui",
        "license": "Academic Free", "envVar": "MULTIWFN_EXE", "bins": ["Multiwfn.exe", "Multiwfn", "Multiwfn_noGUI"],
        "desc": "波函数分析瑞士军刀（ESP、HOMO/LUMO、RDG/IGMH、MPP、空穴-电子）",
        "homepage": "http://sobereva.com/multiwfn/", "installCmd": "",
    },
    {
        "id": "vmd", "name": "VMD", "category": "visualizer", "kind": "gui",
        "license": "Academic Free", "envVar": "VMD_EXE", "bins": ["vmd.exe", "vmd"],
        "desc": "出版级分子轨道、ESP 等值面与 MD 轨迹离线 Tachyon 渲染器",
        "homepage": "https://www.ks.uiuc.edu/Research/vmd/", "installCmd": "",
    },
    {
        "id": "avogadro2", "name": "Avogadro 2", "category": "visualizer", "kind": "gui",
        "license": "BSD-3-Clause", "envVar": "QUANTCHEM_AVOGADRO2_EXE", "bins": ["avogadro2.exe", "avogadro2"],
        "desc": "跨平台开源 3D 分子编辑器与轨道可视化工具",
        "homepage": "https://github.com/OpenChemistry/avogadrolibs", "installCmd": "winget install OpenChemistry.Avogadro2",
    },
    {
        "id": "pymol", "name": "PyMOL", "category": "visualizer", "kind": "gui",
        "license": "Open-Source", "envVar": "QUANTCHEM_PYMOL_EXE", "bins": ["pymol.exe", "pymol"],
        "desc": "高质量开源生物大分子与有机分子光线追踪渲染软件",
        "homepage": "https://github.com/schrodinger/pymol-open-source", "installCmd": "conda install -c conda-forge pymol-open-source",
    },
    {
        "id": "molnova", "name": "MolNova", "category": "visualizer", "kind": "gui",
        "license": "MIT", "envVar": "QUANTCHEM_MOLNOVA_EXE", "bins": ["molnova.exe", "molnova"],
        "desc": "Rust + wgpu/WGSL 原生高性能分子、轨迹与体积等值面桌面端",
        "homepage": "https://github.com/yangdw2024/MolNova", "installCmd": "git clone https://github.com/yangdw2024/MolNova.git",
    },
    {
        "id": "wavecraft", "name": "WaveCraft", "category": "visualizer", "kind": "gui",
        "license": "MIT", "envVar": "QUANTCHEM_WAVECRAFT_EXE", "bins": ["wavecraft.exe", "wavecraft", "WaveCraft.exe"],
        "desc": "Rust + React 19 / Three.js WebGL Multiwfn 3.8 现代波函数工作台",
        "homepage": "https://github.com/yangdw2024/WaveCraft", "installCmd": "git clone https://github.com/yangdw2024/WaveCraft.git",
    },
    {
        "id": "molforge", "name": "MolForge Studio", "category": "visualizer", "kind": "gui",
        "license": "MIT", "envVar": "QUANTCHEM_MOLFORGE_EXE", "bins": ["MolForge Studio.exe", "molforge-studio.exe", "molforge.exe", "molforge"],
        "desc": "AI 辅助 2D/3D 分子构筑、检查与本地 QC/MD 引擎编排工作台",
        "homepage": "https://github.com/yangdw2024/MolForge", "installCmd": "git clone https://github.com/yangdw2024/MolForge.git",
    },
    # --- MD & Structure Prep (CLI) ---
    {
        "id": "gromacs", "name": "GROMACS", "category": "md_prep", "kind": "cli",
        "license": "LGPL-2.1", "envVar": "QUANTCHEM_GROMACS_EXE", "bins": ["gmx", "gmx.exe", "gmx_mpi", "gmx_d"],
        "desc": "GPU 加速全原子分子动力学引擎（OPV 退火形貌/共混相分离主力）",
        "homepage": "https://www.gromacs.org/", "installCmd": "conda install -c conda-forge gromacs",
    },
    {
        "id": "lammps", "name": "LAMMPS", "category": "md_prep", "kind": "cli",
        "license": "GPL-2.0", "envVar": "QUANTCHEM_LAMMPS_EXE", "bins": ["lmp", "lmp.exe", "lmp_serial", "lmp_mpi"],
        "desc": "大规模经典/反应力场（ReaxFF）分子动力学模拟器",
        "homepage": "https://github.com/lammps/lammps", "installCmd": "conda install -c conda-forge lammps",
    },
    {
        "id": "packmol", "name": "Packmol", "category": "md_prep", "kind": "cli",
        "license": "MIT", "envVar": "QUANTCHEM_PACKMOL_EXE", "bins": ["packmol", "packmol.exe"],
        "desc": "分子动力学初始随机混合盒子构建工具",
        "homepage": "https://github.com/m3g/packmol", "installCmd": "conda install -c conda-forge packmol",
    },
    {
        "id": "openbabel", "name": "Open Babel", "category": "md_prep", "kind": "cli",
        "license": "GPL-2.0", "envVar": "OBABEL_EXE", "bins": ["obabel", "obabel.exe"],
        "desc": "百余种化学文件格式互转与力场构象生成工具",
        "homepage": "https://github.com/openbabel/openbabel", "installCmd": "conda install -c conda-forge openbabel",
    },
    # --- Plotting (GUI) ---
    {
        "id": "origin", "name": "Origin / OriginPro", "category": "plotting", "kind": "gui",
        "license": "Commercial", "envVar": "QUANTCHEM_ORIGIN_EXE", "bins": ["Origin64.exe", "Origin964.exe", "Origin.exe"],
        "desc": "科研论文级数据分析与可编辑多图排版软件",
        "homepage": "https://www.originlab.com/", "installCmd": "",
    },
]


def _apps_override_file() -> Path:
    return Path.home() / ".gaussian-dsh" / "apps.json"


def _load_app_overrides() -> Dict[str, str]:
    p = _apps_override_file()
    if not p.exists():
        return {}
    try:
        raw = p.read_text(encoding="utf-8-sig")
        data = json.loads(raw)
        if isinstance(data, dict):
            return {str(k).lower(): str(v).strip() for k, v in data.items() if str(v).strip()}
    except Exception:
        pass
    return {}


def _save_app_override(app_id: str, exe_path: Optional[str]) -> Dict[str, str]:
    overrides = _load_app_overrides()
    key = app_id.strip().lower()
    if exe_path and exe_path.strip():
        overrides[key] = str(Path(exe_path.strip()).expanduser().resolve())
    else:
        overrides.pop(key, None)
    p = _apps_override_file()
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(overrides, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return overrides


def _get_live_search_path() -> str:
    """Combine process PATH with live Windows Registry User+Machine PATH so env updates sync without IDE restart."""
    parts: List[str] = []
    seen: set[str] = set()

    def add_path_str(raw: Optional[str]) -> None:
        if not raw:
            return
        for item in raw.split(os.pathsep):
            t = item.strip()
            key = t.lower() if os.name == "nt" else t
            if t and key not in seen:
                seen.add(key)
                parts.append(t)

    if os.name == "nt":
        try:
            import winreg
            for hive, subkey in (
                (winreg.HKEY_CURRENT_USER, r"Environment"),
                (winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
            ):
                try:
                    with winreg.OpenKey(hive, subkey) as k:
                        val, _ = winreg.QueryValueEx(k, "Path")
                        add_path_str(os.path.expandvars(str(val)))
                except OSError:
                    pass
        except Exception:
            pass

    add_path_str(os.environ.get("PATH", ""))
    return os.pathsep.join(parts)


def _probe_ecosystem() -> List[Dict[str, Any]]:
    from backend.config import settings

    live_path = _get_live_search_path()
    overrides = _load_app_overrides()
    results: List[Dict[str, Any]] = []

    core_settings_map = {
        "gaussian": getattr(settings, "gaussian_exe", None),
        "multiwfn": getattr(settings, "multiwfn_exe", None),
        "vmd": getattr(settings, "vmd_exe", None),
        "openbabel": getattr(settings, "obabel_exe", None),
    }

    for spec in ECOSYSTEM_CATALOG:
        aid = spec["id"]
        hit: Optional[str] = None
        source = "none"

        # 1. User-local persistent override (~/.gaussian-dsh/apps.json)
        ov = overrides.get(aid)
        if ov and Path(ov).exists():
            hit = ov
            source = "custom"

        # 2. Explicit environment variable
        if not hit and spec.get("envVar"):
            ev = os.environ.get(spec["envVar"], "").strip()
            if ev and Path(ev).exists():
                hit = ev
                source = "env"

        # 3. Live OS PATH (including Windows Registry User PATH)
        if not hit:
            for b in spec.get("bins", []):
                found = shutil.which(b, path=live_path)
                if found:
                    hit = found
                    source = "path"
                    break

        # 4. Backend auto-detected settings (Gaussian / Multiwfn / VMD / Open Babel / sibling GaussView)
        if not hit and aid in core_settings_map:
            cand = core_settings_map[aid]
            if cand and Path(cand).exists():
                hit = str(cand)
                source = "auto"

        if not hit and aid == "gaussview":
            g16_exe = core_settings_map.get("gaussian")
            if g16_exe:
                gv_cand = Path(g16_exe).resolve().parent / ("gview.exe" if os.name == "nt" else "gview")
                if gv_cand.exists():
                    hit = str(gv_cand)
                    source = "auto"

        # 5. Python package probe (PySCF / Psi4)
        if not hit and spec.get("pyPkg"):
            try:
                pspec = importlib.util.find_spec(spec["pyPkg"])
                if pspec and pspec.origin:
                    hit = str(Path(pspec.origin).parent)
                    source = "python"
            except Exception:
                pass

        results.append({
            "id": aid,
            "name": spec["name"],
            "category": spec["category"],
            "kind": spec["kind"],
            "license": spec["license"],
            "desc": spec["desc"],
            "homepage": spec["homepage"],
            "installCmd": spec["installCmd"],
            "found": bool(hit),
            "path": hit,
            "source": source,
        })

    return results


def handle_campaign_scan(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.campaign_scanner import scan_campaign_folder
    from backend.scientific_auditor import audit_campaign

    folder_path = str(payload.get("folderPath") or "").strip()
    if not folder_path:
        return {"ok": False, "error": "Please select or provide a folder containing Gaussian .log/.out files."}
    recursive = bool(payload.get("recursive", True))
    max_files = max(1, min(int(payload.get("maxFiles", 120)), 300))
    data = scan_campaign_folder(folder_path, recursive=recursive, max_files=max_files)
    audit = audit_campaign(data)
    return {"ok": True, **data, "audit": audit}


def handle_auto_heal(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.auto_healer import generate_healed_gjf

    log_path = str(payload.get("logPath") or "").strip()
    if not log_path:
        return {"ok": False, "error": "Missing logPath for auto-heal."}
    res = generate_healed_gjf(
        log_path,
        strategy=str(payload.get("strategy") or "auto").strip(),
        mem=str(payload.get("mem") or "8GB").strip() or "8GB",
        nproc=int(payload.get("nproc", 8)),
        heavy_basis=str(payload.get("heavyBasis") or "SDD").strip() or "SDD",
    )
    if payload.get("saveToDisk"):
        out_path = Path(str(payload.get("outputPath") or res["suggestedPath"])).expanduser().resolve()
        if out_path.suffix.lower() not in {".gjf", ".com"}:
            return {"ok": False, "error": "Healed output path must end with .gjf or .com."}
        out_path.write_text(res["content"], encoding="utf-8")
        res["savedPath"] = str(out_path)
    return res


def handle_export_si(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.campaign_scanner import scan_campaign_folder
    from backend.si_exporter import build_si_bundle

    folder_path = str(payload.get("folderPath") or "").strip()
    if not folder_path:
        return {"ok": False, "error": "Please select a campaign folder first."}
    recursive = bool(payload.get("recursive", True))
    write_to_disk = bool(payload.get("writeToDisk", False))
    camp = scan_campaign_folder(folder_path, recursive=recursive, max_files=200)
    return build_si_bundle(camp, write_to_disk=write_to_disk)


def handle_doctor(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.doctor import run_doctor

    check_path = (payload.get("checkPath") or "").strip() or None
    report = run_doctor(check_path=check_path)
    report["ecosystem"] = _probe_ecosystem()
    report["overrideFile"] = str(_apps_override_file())
    return {"ok": True, "report": report}


def handle_set_app_path(payload: Dict[str, Any]) -> Dict[str, Any]:
    app_id = str(payload.get("appId") or "").strip().lower()
    valid_ids = {s["id"] for s in ECOSYSTEM_CATALOG}
    if app_id not in valid_ids:
        return {"ok": False, "error": f"Unknown appId: {app_id}"}
    exe_path = payload.get("exePath")
    if exe_path is not None and str(exe_path).strip():
        target = Path(str(exe_path).strip()).expanduser().resolve()
        if not target.exists():
            return {"ok": False, "error": f"Executable not found: {target}"}
        _save_app_override(app_id, str(target))
    else:
        _save_app_override(app_id, None)
    return {"ok": True, "ecosystem": _probe_ecosystem(), "overrideFile": str(_apps_override_file())}


def handle_run_formchk(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.config import settings
    from backend.encoding_utils import decode_bytes_smart

    chk_raw = str(payload.get("chkPath") or "").strip()
    if not chk_raw:
        return {"ok": False, "error": "Missing chkPath."}
    chk_path = Path(chk_raw).expanduser().resolve()
    if not chk_path.exists() or not chk_path.is_file() or chk_path.suffix.lower() != ".chk":
        return {"ok": False, "error": f"Valid .chk file not found: {chk_path}"}
    formchk_exe = getattr(settings, "formchk_exe", None)
    if not formchk_exe or not Path(formchk_exe).exists():
        return {"ok": False, "error": "formchk executable not found on this machine."}

    fchk_path = chk_path.with_suffix(".fchk")
    t0 = time.time()
    proc = subprocess.run(
        [str(formchk_exe), str(chk_path), str(fchk_path)],
        cwd=str(chk_path.parent),
        stdin=subprocess.DEVNULL,
        capture_output=True,
        timeout=90,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    out_txt, _ = decode_bytes_smart((proc.stdout or b"") + (proc.stderr or b""))
    if proc.returncode != 0 or not fchk_path.exists():
        return {"ok": False, "error": f"formchk failed (exit={proc.returncode}): {out_txt.strip()[:400]}"}
    return {
        "ok": True,
        "fchkPath": str(fchk_path),
        "sizeBytes": fchk_path.stat().st_size,
        "elapsedSec": round(time.time() - t0, 2),
    }


def handle_batch_formchk(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.config import settings

    folder_raw = str(payload.get("folderPath") or "").strip()
    if not folder_raw:
        return {"ok": False, "error": "Please select a campaign folder first."}
    root = Path(folder_raw).expanduser().resolve()
    if not root.is_dir():
        return {"ok": False, "error": f"Folder not found: {root}"}
    formchk_exe = getattr(settings, "formchk_exe", None)
    if not formchk_exe or not Path(formchk_exe).exists():
        return {"ok": False, "error": "formchk executable not found on this machine."}

    recursive = bool(payload.get("recursive", True))
    chk_files = sorted(
        (p for p in (root.rglob("*.chk") if recursive else root.glob("*.chk")) if p.is_file()),
        key=lambda x: str(x).lower(),
    )
    converted: List[str] = []
    skipped: List[str] = []
    failed: List[Dict[str, str]] = []
    for cf in chk_files:
        if cf.with_suffix(".fchk").exists() or cf.with_suffix(".fch").exists():
            skipped.append(cf.name)
            continue
        r = handle_run_formchk({"chkPath": str(cf)})
        if r.get("ok"):
            converted.append(r["fchkPath"])
        else:
            failed.append({"file": cf.name, "error": str(r.get("error", "failed"))})

    return {
        "ok": True,
        "totalChk": len(chk_files),
        "convertedCount": len(converted),
        "skippedCount": len(skipped),
        "failedCount": len(failed),
        "converted": converted,
        "failed": failed,
    }


def _parse_multiwfn_metrics(stdout_text: str) -> Dict[str, Any]:
    metrics: Dict[str, Any] = {}
    m_homo = re.search(r"Orbital\s+\d+\s+is HOMO,\s*energy:\s*(-?[\d.]+)\s*a\.u\.\s*(-?[\d.]+)\s*eV", stdout_text)
    if m_homo:
        metrics["homo_ev"] = float(m_homo.group(2))
    m_lumo = re.search(r"Orbital\s+\d+\s+is LUMO,\s*energy:\s*(-?[\d.]+)\s*a\.u\.\s*(-?[\d.]+)\s*eV", stdout_text)
    if m_lumo:
        metrics["lumo_ev"] = float(m_lumo.group(2))
    m_gap = re.search(r"HOMO-LUMO gap:\s*[\d.]+\s*a\.u\.\s*([\d.]+)\s*eV", stdout_text)
    if m_gap:
        metrics["gap_ev"] = float(m_gap.group(1))
    m_mpp = re.search(r"Molecular planarity parameter \(MPP\)\s*:\s*([\d.]+)\s*Angstrom", stdout_text)
    if m_mpp:
        metrics["mpp_angstrom"] = float(m_mpp.group(1))
    m_sdp = re.search(r"Span of deviation from plane \(SDP\)\s*:\s*([\d.]+)\s*Angstrom", stdout_text)
    if m_sdp:
        metrics["sdp_angstrom"] = float(m_sdp.group(1))
    m_vmin = re.search(r"Minimal value:\s*(-?[\d.]+)\s*kcal/mol\s+Maximal value:\s*(-?[\d.]+)\s*kcal/mol", stdout_text)
    if m_vmin:
        metrics["esp_min_kcal"] = float(m_vmin.group(1))
        metrics["esp_max_kcal"] = float(m_vmin.group(2))
    m_mpi = re.search(r"Molecular polarity index \(MPI\):\s*([\d.]+)\s*eV\s*\(\s*([\d.]+)\s*kcal/mol\)", stdout_text)
    if m_mpi:
        metrics["mpi_kcal"] = float(m_mpi.group(2))
    return metrics


def _build_mw_recipe(payload: Dict[str, Any]) -> Dict[str, Any]:
    kind = str(payload.get("kind") or "esp").strip().lower()
    grid = str(payload.get("grid") or "medium").strip().lower()
    if grid not in GRID_PRESETS:
        grid = "medium"
    nx, ny, nz = payload.get("nx"), payload.get("ny"), payload.get("nz")
    if nx is not None and ny is not None and nz is not None:
        nx_i, ny_i, nz_i = int(nx), int(ny), int(nz)
        if nx_i <= 0 or ny_i <= 0 or nz_i <= 0:
            return {"ok": False, "error": "Grid dimensions must be positive integers."}
        total_points = nx_i * ny_i * nz_i
        axis_desc = f"{nx_i} x {ny_i} x {nz_i}"
    else:
        axis = GRID_PRESETS[grid]["axis"]
        total_points = GRID_PRESETS[grid]["total"]
        axis_desc = f"{axis} x {axis} x {axis}"

    within_limit = total_points <= MAX_CUBE_GRID_POINTS
    grid_guard = {
        "preset": grid,
        "dimensions": axis_desc,
        "total_points": total_points,
        "max_grid_points": MAX_CUBE_GRID_POINTS,
        "within_limit": within_limit,
        "estimated_ascii_cube_mb": round((total_points * 14.0) / (1024 * 1024), 2),
        "recommendation": (
            "Within 16M cube grid safety budget."
            if within_limit
            else f"Blocked: {total_points:,} pts exceeds 16,000,000-point safety guard."
        ),
    }
    gcode = GRID_PRESETS[grid]["code"]
    mo_index = str(payload.get("moIndex") or "h").strip() or "h"
    if kind == "mo_levels":
        mw_input = "0\nq\n"
    elif kind == "mpp":
        mw_input = "100\n21\nMPP\nh\ny\n\nq\n"
    elif kind == "esp":
        mw_input = "12\n0\n-1\nq\n"
    elif kind == "orbitals":
        mw_input = f"5\n4\n{mo_index}\n{gcode}\n2\n0\nq\n"
    elif kind == "rdg":
        mw_input = f"20\n1\n{gcode}\n3\n0\nq\n"
    else:
        return {"ok": False, "error": f"Unsupported postprocess kind: {kind!r}"}

    return {"ok": True, "kind": kind, "grid_guard": grid_guard, "multiwfn_input": mw_input if within_limit else ""}


def handle_postprocess_run(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.config import settings
    from backend.encoding_utils import decode_bytes_smart

    recipe = _build_mw_recipe(payload)
    if not recipe.get("ok"):
        return recipe
    if not recipe["grid_guard"]["within_limit"]:
        return {"ok": False, "error": recipe["grid_guard"]["recommendation"], "grid_guard": recipe["grid_guard"]}

    if payload.get("dryRun"):
        return recipe

    wf_raw = str(payload.get("filePath") or "").strip()
    if not wf_raw:
        return {"ok": False, "error": "Missing wavefunction file path (.fchk/.fch/.wfn/.molden)."}
    wf_path = Path(wf_raw).expanduser().resolve()
    if not wf_path.exists() or wf_path.suffix.lower() not in ALLOWED_WAVEFUNCTION_SUFFIXES:
        return {"ok": False, "error": f"Valid wavefunction file not found: {wf_path}"}

    mw_exe = getattr(settings, "multiwfn_exe", None)
    if not mw_exe or not Path(mw_exe).exists():
        return {"ok": False, "error": "Multiwfn executable not detected on this machine."}

    out_dir = wf_path.parent / f"{wf_path.stem}_postprocess"
    out_dir.mkdir(parents=True, exist_ok=True)
    kind = recipe["kind"]
    t0 = time.time()
    proc = subprocess.run(
        [str(mw_exe), str(wf_path)],
        cwd=str(out_dir),
        input=recipe["multiwfn_input"].encode("utf-8"),
        capture_output=True,
        timeout=180,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    mw_out, _ = decode_bytes_smart((proc.stdout or b"") + (proc.stderr or b""))
    (out_dir / f"{wf_path.stem}_{kind}.log").write_text(mw_out, encoding="utf-8")
    return {
        "ok": proc.returncode == 0,
        "exitCode": proc.returncode,
        "elapsedSec": round(time.time() - t0, 2),
        "outDir": str(out_dir),
        "metrics": _parse_multiwfn_metrics(mw_out),
        "stdoutTail": "\n".join(mw_out.splitlines()[-30:]),
        "grid_guard": recipe["grid_guard"],
    }


def handle_audit_list(payload: Dict[str, Any]) -> Dict[str, Any]:
    from backend.audit_log import get_audit_log_path, read_audit_entries

    limit = max(1, min(int(payload.get("limit", 25)), 200))
    try:
        res = read_audit_entries(limit=limit)
    except Exception:
        res = {"entries": [], "chain_valid": True}
    entries = res.get("entries", []) if isinstance(res, dict) else list(res)
    return {
        "ok": True,
        "path": str(res.get("audit_file") if isinstance(res, dict) and res.get("audit_file") else get_audit_log_path()),
        "chain_valid": bool(res.get("chain_valid", True)) if isinstance(res, dict) else True,
        "count": len(entries),
        "entries": entries,
    }


def handle_resolve_app(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Resolve an allowed GUI desktop app executable path for safe launching."""
    app_id = str(payload.get("app") or "").strip().lower()
    eco = {item["id"]: item for item in _probe_ecosystem()}
    item = eco.get(app_id)
    if not item:
        return {"ok": False, "error": f"Unknown app '{app_id}'."}
    if item["kind"] != "gui":
        return {"ok": False, "error": f"'{item['name']}' is a CLI engine (not a desktop GUI); use 'Locate' to open its folder."}
    if not item["found"] or not item["path"]:
        return {"ok": False, "error": f"Desktop app '{item['name']}' is not installed or not in PATH."}
    return {"ok": True, "app": app_id, "name": item["name"], "exe": item["path"]}


HANDLERS = {
    "campaign_scan": handle_campaign_scan,
    "auto_heal": handle_auto_heal,
    "export_si": handle_export_si,
    "doctor": handle_doctor,
    "set_app_path": handle_set_app_path,
    "run_formchk": handle_run_formchk,
    "batch_formchk": handle_batch_formchk,
    "postprocess_run": handle_postprocess_run,
    "audit_list": handle_audit_list,
    "resolve_app": handle_resolve_app,
}


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass

    try:
        _ensure_repo_on_path()
        raw = sys.stdin.read()
        req = json.loads(raw) if raw.strip() else {}
        action = str(req.get("action") or "").strip()
        payload = req.get("payload") if isinstance(req.get("payload"), dict) else {}
        handler = HANDLERS.get(action)
        if not handler:
            out = {"ok": False, "error": f"Unknown action: {action!r}"}
        else:
            out = handler(payload)
    except Exception as exc:
        out = {"ok": False, "error": str(exc)}

    sys.stdout.write(json.dumps(out, ensure_ascii=False))
    sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
