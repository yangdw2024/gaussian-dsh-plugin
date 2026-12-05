"""Peer-reviewer-grade scientific consistency auditor for Gaussian calculation campaigns.

Analyzes a scanned campaign (output of `scan_campaign_folder`) and flags real
computational-chemistry publication pitfalls that standalone GUIs never catch:
1. Level-of-theory drift across molecules (functional / basis / solvent / dispersion)
2. Missing frequency verification (unconfirmed local minimum) & imaginary frequency classification
3. Heavy-element basis/ECP incompatibilities (e.g., I/Pd/Pt on 6-311G(d,p) -> l301)
4. Link-error failures with concrete self-healing eligibility
5. TD-DFT / post-processing gaps (missing IOp(9/40=4), missing .fchk)
"""
from __future__ import annotations

import re
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List, Optional

from .encoding_utils import read_text_smart

# Heavy elements beyond Kr (Z > 36) typically needing ECP or def2/SDD/LANL2DZ
_HEAVY_ELEMENTS = {
    "Rb", "Sr", "Y", "Zr", "Nb", "Mo", "Tc", "Ru", "Rh", "Pd", "Ag", "Cd",
    "In", "Sn", "Sb", "Te", "I", "Xe", "Cs", "Ba", "La", "Hf", "Ta", "W",
    "Re", "Os", "Ir", "Pt", "Au", "Hg", "Tl", "Pb", "Bi",
}

_POPLE_LIGHT_BASES = ("6-31g", "6-31+g", "6-31++g", "6-311g", "6-311+g", "6-311++g", "3-21g")


def _extract_route_flags(log_path: str) -> Dict[str, Any]:
    """Read the route section of a Gaussian log quickly to detect solvent, dispersion, freq, td, iop."""
    flags = {
        "has_freq": False,
        "has_td": False,
        "has_iop_9_40": False,
        "solvent": "gas",
        "dispersion": "none",
        "route_line": "",
        "gaussian_version": "",
    }
    try:
        p = Path(log_path)
        if not p.exists():
            return flags
        # Read first 32 KiB for header + route section (fast even for 50MB logs)
        raw = p.read_bytes()[:32768]
        text = raw.decode("utf-8", errors="replace")
        m_ver = re.search(r"(Gaussian\s+\d+[^\r\n]{0,60})", text)
        if m_ver:
            flags["gaussian_version"] = m_ver.group(1).strip()

        lines = text.splitlines()
        route_parts: List[str] = []
        in_route = False
        for ln in lines:
            s = ln.strip()
            if not in_route and s.startswith("#"):
                in_route = True
                route_parts.append(s)
                continue
            if in_route:
                if s.startswith("-----") or not s:
                    break
                route_parts.append(s)
        route = " ".join(route_parts)
        rlow = route.lower()
        flags["route_line"] = route
        flags["has_freq"] = bool(re.search(r"\bfreq\b", rlow))
        flags["has_td"] = bool(re.search(r"\btd(?:=|\s|\()", rlow))
        flags["has_iop_9_40"] = "9/40=" in rlow
        m_scrf = re.search(r"scrf=\(([^)]+)\)", rlow)
        if m_scrf:
            flags["solvent"] = m_scrf.group(1).strip()
        elif "scrf" in rlow:
            flags["solvent"] = "scrf"
        if "wb97xd" in rlow or "wb97x-d" in rlow:
            flags["dispersion"] = "built-in(wB97XD)"
        elif "gd3bj" in rlow:
            flags["dispersion"] = "GD3BJ"
        elif "gd3" in rlow:
            flags["dispersion"] = "GD3"
    except Exception:
        pass
    return flags


def _infer_error_code(err_msg: str) -> str:
    low = (err_msg or "").lower()
    for code in ("l301", "l502", "l9999", "l103", "l101", "l913", "l202"):
        if code in low:
            return code
    if "convergence failure" in low:
        return "l502"
    if "number of steps exceeded" in low or "optimization stopped" in low:
        return "l9999"
    if "formbx" in low:
        return "l103"
    if "basis" in low:
        return "l301"
    return "unknown"


def audit_campaign(campaign: Dict[str, Any]) -> Dict[str, Any]:
    """Run peer-reviewer consistency and readiness audit over a scanned campaign."""
    molecules: List[Dict[str, Any]] = list(campaign.get("molecules") or [])
    findings: List[Dict[str, Any]] = []
    mol_audits: Dict[str, Dict[str, Any]] = {}

    if not molecules:
        return {
            "score": 100,
            "grade": "N/A",
            "counts": {"critical": 0, "warning": 0, "info": 0},
            "dominant_level": None,
            "findings": [],
            "per_molecule": {},
        }

    level_counter: Counter[str] = Counter()
    solvent_counter: Counter[str] = Counter()
    disp_counter: Counter[str] = Counter()
    enriched: List[Dict[str, Any]] = []

    for m in molecules:
        rf = _extract_route_flags(m.get("log_path", ""))
        method_norm = (m.get("method") or "").strip().lower().lstrip("ru")
        basis_norm = (m.get("basis") or "").strip().lower()
        level_key = f"{method_norm}/{basis_norm}" if (method_norm and basis_norm) else ""
        if level_key:
            level_counter[level_key] += 1
        solvent_counter[rf["solvent"]] += 1
        disp_counter[rf["dispersion"]] += 1
        enriched.append({**m, "route_flags": rf, "level_key": level_key})
        mol_audits[m["stem"]] = {
            "status": "pass",
            "issues": [],
            "healable": False,
            "heal_reason": None,
            "has_freq": rf["has_freq"],
            "has_td": rf["has_td"],
            "solvent": rf["solvent"],
            "dispersion": rf["dispersion"],
            "gaussian_version": rf["gaussian_version"],
        }

    dominant_level = level_counter.most_common(1)[0][0] if level_counter else None
    dominant_solvent = solvent_counter.most_common(1)[0][0] if solvent_counter else "gas"

    # 1. Level-of-theory drift check (critical for comparative paper tables!)
    if len(level_counter) > 1 and dominant_level:
        outliers = [e for e in enriched if e["level_key"] and e["level_key"] != dominant_level]
        if outliers:
            findings.append({
                "id": "level_of_theory_drift",
                "severity": "critical",
                "category": "consistency",
                "title": f"理论水平不统一：检测到 {len(level_counter)} 种泛函/基组组合",
                "detail": (
                    f"主流水平为 `{dominant_level}`（{level_counter[dominant_level]} 个分子），"
                    f"但有 {len(outliers)} 个分子偏离："
                    + ", ".join(f"{o['stem']} ({o['level_key']})" for o in outliers[:8])
                    + ("..." if len(outliers) > 8 else "")
                    + "。不同基组/泛函下的能级与能量不可直接并入同一论文对比表。"
                ),
                "affected": [o["stem"] for o in outliers],
                "recommendation": f"统一重算偏离分子至 `{dominant_level}`（或若含重元素如 I，全系列改用 def2-SVP/def2-TZVP 或规范 mixed genecp）。",
            })
            for o in outliers:
                ma = mol_audits[o["stem"]]
                ma["status"] = "critical"
                ma["issues"].append(f"理论水平偏离主流 ({o['level_key']} vs {dominant_level})")

    # 2. Solvent consistency check
    if len(solvent_counter) > 1:
        solv_outliers = [e for e in enriched if e["route_flags"]["solvent"] != dominant_solvent]
        if solv_outliers:
            findings.append({
                "id": "solvent_model_drift",
                "severity": "warning",
                "category": "consistency",
                "title": f"溶剂环境不一致（主流: {dominant_solvent}）",
                "detail": "部分分子溶剂设置不同：" + ", ".join(
                    f"{o['stem']} ({o['route_flags']['solvent']})" for o in solv_outliers[:8]
                ),
                "affected": [o["stem"] for o in solv_outliers],
                "recommendation": "确保同组对比分子使用一致的隐式溶剂（如全部 Gas 或全部 SMD Chloroform）。",
            })

    # 3. Failed calculations + auto-heal eligibility
    failed_mols = [e for e in enriched if not e.get("normal_termination")]
    for fm in failed_mols:
        err_code = _infer_error_code(fm.get("error_message") or "")
        basis_low = (fm.get("basis") or "").lower()
        is_pople = any(b in basis_low for b in _POPLE_LIGHT_BASES)
        extra_hint = ""
        if err_code == "l301" and is_pople:
            extra_hint = "（高概率原因：含重原子如 I/Pd/Pt 但 Pople 基组不支持，建议自动转为 genecp + SDD/def2-TZVP）"
        findings.append({
            "id": f"failed_{fm['stem']}",
            "severity": "critical",
            "category": "failure",
            "title": f"计算异常终止：{fm['stem']} ({err_code.upper()})",
            "detail": (fm.get("error_message") or "Abnormal termination") + extra_hint,
            "affected": [fm["stem"]],
            "log_path": fm["log_path"],
            "healable": True,
            "heal_code": err_code,
            "recommendation": "点击「一键自愈生成修复 .gjf」自动提取末步坐标并注入对应修复关键词。",
        })
        ma = mol_audits[fm["stem"]]
        ma["status"] = "critical"
        ma["issues"].append(f"异常终止 ({err_code.upper()})")
        ma["healable"] = True
        ma["heal_reason"] = err_code

    # 4. Imaginary frequency & missing Freq verification
    no_freq_mols: List[str] = []
    for e in enriched:
        if not e.get("normal_termination"):
            continue
        imags = e.get("imaginary_frequencies") or []
        rf = e["route_flags"]
        if imags:
            max_abs = max(abs(float(x)) for x in imags)
            is_small_noise = max_abs < 50.0
            findings.append({
                "id": f"imag_{e['stem']}",
                "severity": "warning" if is_small_noise else "critical",
                "category": "frequency",
                "title": f"{'小虚频噪声' if is_small_noise else '显著虚频警告'}：{e['stem']} ({len(imags)} 个虚频: {', '.join(f'{x:.1f}' for x in imags[:3])} cm⁻¹)",
                "detail": (
                    "小于 50 cm⁻¹ 通常为数值积分格点/甲基旋转噪声，建议 int=ultrafine opt=tight 重优。"
                    if is_small_noise
                    else "存在较大虚频，当前结构不是局域极小值（若是过渡态请接 IRC 验证，若是基态请沿虚频模式微调坐标重优）。"
                ),
                "affected": [e["stem"]],
                "log_path": e["log_path"],
                "healable": True,
                "heal_code": "imag_freq",
                "recommendation": "一键生成 opt=(tight,calcfc) int=ultrafine freq 自愈输入。",
            })
            ma = mol_audits[e["stem"]]
            ma["status"] = "critical" if not is_small_noise else ("warning" if ma["status"] == "pass" else ma["status"])
            ma["issues"].append(f"含 {len(imags)} 个虚频")
            ma["healable"] = True
            ma["heal_reason"] = "imag_freq"
        elif not rf["has_freq"] and e.get("gibbs_energy") is None and not rf["has_td"]:
            no_freq_mols.append(e["stem"])
            ma = mol_audits[e["stem"]]
            if ma["status"] == "pass":
                ma["status"] = "warning"
            ma["issues"].append("未做 Freq 频率验证")

    if no_freq_mols:
        findings.append({
            "id": "missing_freq_verification",
            "severity": "warning",
            "category": "frequency",
            "title": f"{len(no_freq_mols)} 个优化分子未执行 Freq 频率验证",
            "detail": (
                "未检测到频率分析/Gibbs 自由能："
                + ", ".join(no_freq_mols[:10])
                + ("..." if len(no_freq_mols) > 10 else "")
                + "。投稿前需确认所有优化结构无虚频（Number of imaginary frequencies = 0）。"
            ),
            "affected": no_freq_mols,
            "recommendation": "对需写入论文 SI 的关键分子补跑 freq（可从 .chk 续算 geom=check guess=read freq）。",
        })

    # 5. TD-DFT missing IOp(9/40=4) check
    td_no_iop = [e["stem"] for e in enriched if e["route_flags"]["has_td"] and not e["route_flags"]["has_iop_9_40"]]
    if td_no_iop:
        findings.append({
            "id": "tddft_missing_iop940",
            "severity": "info",
            "category": "postprocess",
            "title": f"{len(td_no_iop)} 个 TD-DFT 日志未设置 IOp(9/40=4)",
            "detail": "缺少 IOp(9/40=4) 会导致 Multiwfn 空穴-电子分析与跃迁密度矩阵截断精度偏低：" + ", ".join(td_no_iop[:8]),
            "affected": td_no_iop,
            "recommendation": "后续 TD-DFT 计算请统一加入 `IOp(9/40=4)`。",
        })

    # 6. Post-processing .fchk readiness
    missing_fchk = [e["stem"] for e in enriched if e.get("normal_termination") and not e.get("has_fchk")]
    has_chk_only = [e["stem"] for e in enriched if e.get("has_chk") and not e.get("has_fchk")]
    if has_chk_only:
        findings.append({
            "id": "chk_pending_formchk",
            "severity": "info",
            "category": "postprocess",
            "title": f"{len(has_chk_only)} 个分子已有 .chk 但尚未转换为 .fchk",
            "detail": "可在「SI 与批量后处理」页一键执行批量 formchk：" + ", ".join(has_chk_only[:8]),
            "affected": has_chk_only,
            "recommendation": "点击「一键批量 formchk」立即生成全部 .fchk，随后即可送入 WaveCraft / Multiwfn 分析。",
        })
    elif missing_fchk:
        findings.append({
            "id": "missing_fchk_files",
            "severity": "info",
            "category": "postprocess",
            "title": f"{len(missing_fchk)} 个正常收敛分子当前目录缺少 .fchk 波函数文件",
            "detail": "只有 .log 文件可做能级/偶极汇总与 SI 坐标导出，若要做 ESP / HOMO-LUMO 轨道 / RDG / MPP 需配套 .fchk。",
            "affected": missing_fchk[:12],
            "recommendation": "从超算同步 .fchk（或同步 .chk 后在本机一键 formchk）。",
        })

    crit = sum(1 for f in findings if f["severity"] == "critical")
    warn = sum(1 for f in findings if f["severity"] == "warning")
    info = sum(1 for f in findings if f["severity"] == "info")
    score = max(0, 100 - crit * 18 - warn * 7 - info * 2)
    grade = "A" if score >= 90 else ("B" if score >= 75 else ("C" if score >= 60 else "D"))

    return {
        "score": score,
        "grade": grade,
        "counts": {"critical": crit, "warning": warn, "info": info},
        "dominant_level": dominant_level,
        "dominant_solvent": dominant_solvent,
        "levels_detected": dict(level_counter),
        "findings": findings,
        "per_molecule": mol_audits,
    }
