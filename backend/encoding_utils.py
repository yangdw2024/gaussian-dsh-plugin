"""Cross-platform text decoding and path compatibility utilities.

Handles GBK/UTF-8 mixed outputs commonly produced by Gaussian 16, Multiwfn,
and Open Babel on Chinese Windows and Linux HPC environments, and inspects paths
for spaces, non-ASCII characters, and Windows MAX_PATH hazards.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


def ensure_utf8_stdio() -> None:
    """Force stdout/stderr to UTF-8 (with safe replacement) so CLI JSON never hits cp1252 encode errors."""
    for stream in (sys.stdout, sys.stderr):
        reconf = getattr(stream, "reconfigure", None)
        if callable(reconf):
            try:
                reconf(encoding="utf-8", errors="replace")
            except Exception:
                pass

_ENCODINGS_PRIORITY: Tuple[str, ...] = ("utf-8-sig", "utf-8", "gb18030", "cp1252")


def decode_bytes_smart(blob: bytes) -> Tuple[str, str]:
    """Decode raw bytes trying UTF-8 first, then GB18030/CP1252, never raising UnicodeDecodeError."""
    if not blob:
        return "", "utf-8"
    for enc in _ENCODINGS_PRIORITY:
        try:
            return blob.decode(enc), enc
        except UnicodeDecodeError:
            continue
    return blob.decode("utf-8", errors="replace"), "utf-8(replace)"


def read_text_smart(path: str | Path, max_bytes: Optional[int] = None) -> Tuple[str, str]:
    """Read a text file with automatic UTF-8 / GB18030 decoding and universal-newline normalization."""
    p = Path(path)
    with open(p, "rb") as f:
        blob = f.read(max_bytes) if max_bytes is not None else f.read()
    text, enc = decode_bytes_smart(blob)
    if "\r" in text:
        text = text.replace("\r\n", "\n").replace("\r", "\n")
    return text, enc


def inspect_path_compatibility(path: str | Path) -> Dict[str, Any]:
    """Inspect a path for spaces, non-ASCII characters, and Windows MAX_PATH pressure."""
    raw = str(path)
    has_spaces = " " in raw
    non_ascii_chars: List[str] = sorted({ch for ch in raw if ord(ch) > 127})
    has_non_ascii = len(non_ascii_chars) > 0
    length = len(raw)
    win_max_path_risk = (os.name == "nt" and length >= 240) or length >= 245

    warnings: List[str] = []
    if has_spaces:
        warnings.append(
            f"路径包含空格 ('{raw}')：Python 后端已使用参数数组安全转义，但部分外部 Fortran/Tcl 程序"
            "（如旧版 Gaussian Link / Multiwfn / VMD）在读取带空格的 %chk 或脚本路径时仍可能失败。"
        )
    if has_non_ascii:
        sample = "".join(non_ascii_chars[:6])
        warnings.append(
            f"路径包含非 ASCII/中文字符 ({sample})：Gaussian 16（尤其 %chk=）与 VMD Tcl 在部分 GBK/UTF-8 "
            "混合环境下可能出现乱码或无法打开文件，建议使用纯英文无空格路径作为计算工作目录。"
        )
    if win_max_path_risk:
        warnings.append(
            f"路径长度 ({length} 字符) 接近或超过 Windows MAX_PATH=260 限制，可能导致文件创建或动态库加载失败。"
        )

    return {
        "path": raw,
        "length": length,
        "has_spaces": has_spaces,
        "has_non_ascii": has_non_ascii,
        "non_ascii_sample": "".join(non_ascii_chars[:8]),
        "is_ascii_no_spaces": not has_spaces and not has_non_ascii,
        "windows_max_path_risk": win_max_path_risk,
        "warnings": warnings,
    }
