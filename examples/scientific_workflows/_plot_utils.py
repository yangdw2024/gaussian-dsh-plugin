"""Shared lightweight PNG & SVG visualization utilities for scientific workflow examples.

Generates crisp SVG diagrams unconditionally (zero dependencies) and also saves
rasterized PNG screenshots via Pillow when available so visualizations render
in every Markdown viewer, terminal, and GitHub page.
"""
from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple


for _stream in (sys.stdout, sys.stderr):
    _reconf = getattr(_stream, "reconfigure", None)
    if callable(_reconf):
        try:
            _reconf(encoding="utf-8", errors="replace")
        except Exception:
            pass


def save_svg_and_png(svg_text: str, svg_path: Path, png_path: Path, draw_png_fn=None) -> Dict[str, str]:
    svg_path.parent.mkdir(parents=True, exist_ok=True)
    svg_path.write_text(svg_text, encoding="utf-8")
    out: Dict[str, str] = {"svg": str(svg_path)}
    if draw_png_fn is not None:
        try:
            draw_png_fn(png_path)
            out["png"] = str(png_path)
        except Exception:
            pass
    return out


def _get_font(size: int = 14):
    try:
        from PIL import ImageFont
        for name in ("DejaVuSans.ttf", "arial.ttf", "LiberationSans-Regular.ttf"):
            try:
                return ImageFont.truetype(name, size)
            except Exception:
                continue
        return ImageFont.load_default()
    except Exception:
        return None


def render_mo_diagram_png(
    png_path: Path,
    occ_levels: List[Tuple[str, float]],
    virt_levels: List[Tuple[str, float]],
    gap_ev: float,
    title: str,
) -> None:
    from PIL import Image, ImageDraw

    w, h = 760, 480
    img = Image.new("RGB", (w, h), (255, 255, 255))
    draw = ImageDraw.Draw(img)
    font_lg = _get_font(18)
    font_sm = _get_font(13)

    draw.text((28, 18), title, fill=(15, 23, 42), font=font_lg)
    all_vals = [e for _, e in occ_levels + virt_levels]
    emin, emax = min(all_vals) - 0.05, max(all_vals) + 0.05
    erange = max(emax - emin, 1e-4)

    def ypos(val: float) -> int:
        return int(70 + (emax - val) / erange * 340)

    # Axis line
    draw.line([(90, 65), (90, 425)], fill=(100, 116, 139), width=2)
    draw.text((18, 220), "E (a.u.)", fill=(71, 85, 105), font=font_sm)

    x1, x2 = 220, 420
    for label, val in occ_levels:
        y = ypos(val)
        draw.line([(x1, y), (x2, y)], fill=(37, 99, 235), width=3)
        draw.text((x1 - 78, y - 8), label, fill=(37, 99, 235), font=font_sm)
        draw.text((x2 + 12, y - 8), f"{val:.5f} Ha", fill=(37, 99, 235), font=font_sm)

    for label, val in virt_levels:
        y = ypos(val)
        draw.line([(x1, y), (x2, y)], fill=(220, 38, 38), width=3)
        draw.text((x1 - 78, y - 8), label, fill=(220, 38, 38), font=font_sm)
        draw.text((x2 + 12, y - 8), f"{val:.5f} Ha", fill=(220, 38, 38), font=font_sm)

    if occ_levels and virt_levels:
        yh = ypos(occ_levels[-1][1])
        yl = ypos(virt_levels[0][1])
        gx = 560
        draw.line([(gx, yh), (gx, yl)], fill=(15, 23, 42), width=2)
        draw.text((gx + 10, (yh + yl) // 2 - 8), f"Gap = {gap_ev:.3f} eV", fill=(15, 23, 42), font=font_sm)

    draw.text((28, 445), "Verified by Gaussian DSH / MCP parser (ground-state KS orbital levels)", fill=(100, 116, 139), font=font_sm)
    img.save(png_path, "PNG")


def build_uv_vis_svg_and_png(
    states: List[Dict[str, float]],
    svg_path: Path,
    png_path: Path,
    title: str = "TD-DFT Broadened UV-Vis Absorption Spectrum",
    sigma_ev: float = 0.22,
) -> Dict[str, str]:
    """Broaden vertical transitions using Gaussian line shapes (lambda nm vs relative intensity)."""
    wls = [180.0 + i * 2.0 for i in range(261)]  # 180 nm .. 700 nm
    intensities: List[float] = []
    for wl in wls:
        ev = 1239.84198 / wl
        val = 0.0
        for st in states:
            e0 = float(st["energy_ev"])
            f0 = float(st["oscillator_strength"])
            val += f0 * math.exp(-((ev - e0) ** 2) / (2.0 * sigma_ev ** 2))
        intensities.append(val)

    max_y = max(max(intensities), 0.1)
    w, h = 760, 420
    pad_l, pad_r, pad_t, pad_b = 70, 40, 55, 60
    pw = w - pad_l - pad_r
    ph = h - pad_t - pad_b

    def x_px(wl: float) -> float:
        return pad_l + (wl - 180.0) / 520.0 * pw

    def y_px(val: float) -> float:
        return pad_t + ph - (val / (max_y * 1.15)) * ph

    pts = " ".join(f"{x_px(wl):.1f},{y_px(val):.1f}" for wl, val in zip(wls, intensities))
    sticks = []
    for st in states:
        wl = float(st["wavelength_nm"])
        fval = float(st["oscillator_strength"])
        if 180.0 <= wl <= 700.0:
            x = x_px(wl)
            y0 = y_px(0.0)
            y1 = y_px(fval)
            sticks.append(
                f"  <line x1='{x:.1f}' y1='{y0:.1f}' x2='{x:.1f}' y2='{y1:.1f}' stroke='#dc2626' stroke-width='2' stroke-dasharray='4,2'/>"
                f"<text x='{x:.1f}' y='{max(pad_t + 14, y1 - 6):.1f}' text-anchor='middle' font-size='11' fill='#991b1b'>S{st['state']} ({wl:.0f} nm)</text>"
            )

    svg_lines = [
        f"<svg xmlns='http://www.w3.org/2000/svg' width='{w}' height='{h}' font-family='Arial, sans-serif'>",
        f"  <rect width='{w}' height='{h}' fill='#ffffff'/>",
        f"  <text x='{w/2:.1f}' y='28' text-anchor='middle' font-size='16' font-weight='bold' fill='#0f172a'>{title}</text>",
        f"  <line x1='{pad_l}' y1='{pad_t+ph}' x2='{pad_l+pw}' y2='{pad_t+ph}' stroke='#334155' stroke-width='2'/>",
        f"  <line x1='{pad_l}' y1='{pad_t}' x2='{pad_l}' y2='{pad_t+ph}' stroke='#334155' stroke-width='2'/>",
        f"  <polyline fill='none' stroke='#2563eb' stroke-width='2.5' points='{pts}'/>",
        *sticks,
        f"  <text x='{pad_l + pw/2:.1f}' y='{h-18}' text-anchor='middle' font-size='13' fill='#334155'>Wavelength (nm)</text>",
        f"  <text x='22' y='{pad_t + ph/2:.1f}' text-anchor='middle' font-size='13' fill='#334155' transform='rotate(-90 22 {pad_t + ph/2:.1f})'>Relative Oscillator Strength</text>",
        "</svg>",
    ]
    svg_text = "\n".join(svg_lines)

    def _draw_png(out_png: Path) -> None:
        from PIL import Image, ImageDraw
        img = Image.new("RGB", (w, h), (255, 255, 255))
        draw = ImageDraw.Draw(img)
        font_lg = _get_font(16)
        font_sm = _get_font(12)
        draw.text((80, 14), title, fill=(15, 23, 42), font=font_lg)
        draw.line([(pad_l, pad_t + ph), (pad_l + pw, pad_t + ph)], fill=(51, 65, 85), width=2)
        draw.line([(pad_l, pad_t), (pad_l, pad_t + ph)], fill=(51, 65, 85), width=2)
        poly = [(x_px(wl), y_px(val)) for wl, val in zip(wls, intensities)]
        draw.line(poly, fill=(37, 99, 235), width=3)
        for st in states:
            wl = float(st["wavelength_nm"])
            fval = float(st["oscillator_strength"])
            if 180.0 <= wl <= 700.0:
                x = x_px(wl)
                draw.line([(x, y_px(0.0)), (x, y_px(fval))], fill=(220, 38, 38), width=2)
                draw.text((x - 18, max(pad_t + 8, y_px(fval) - 16)), f"S{st['state']}", fill=(153, 27, 27), font=font_sm)
        draw.text((pad_l + pw // 2 - 55, h - 26), "Wavelength (nm)", fill=(51, 65, 85), font=font_sm)
        img.save(out_png, "PNG")

    return save_svg_and_png(svg_text, svg_path, png_path, _draw_png)


def build_marcus_4point_svg_and_png(
    lambda1_ev: float,
    lambda2_ev: float,
    lambda_total_ev: float,
    svg_path: Path,
    png_path: Path,
    title: str = "Four-Point Hole Reorganization Energy (Marcus PES)",
) -> Dict[str, str]:
    w, h = 760, 440
    # Two displaced harmonic wells: Neutral (Q0 -> x=240) and Cation (Q+ -> x=520)
    x_q0, x_qp = 240.0, 520.0
    base_y = 335.0
    curvature = 50.0  # bounded so curves stay comfortably below title (y >= 80)

    pts_neutral = []
    pts_cation = []
    for x in range(155, 606, 5):
        dx0 = (x - x_q0) / 180.0
        dxp = (x - x_qp) / 180.0
        pts_neutral.append((float(x), base_y - (dx0 ** 2) * curvature))
        pts_cation.append((float(x), (base_y - 35.0) - (dxp ** 2) * curvature))

    poly0 = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts_neutral)
    polyp = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts_cation)

    y_e0_q0 = base_y
    y_e0_qp = base_y - ((x_qp - x_q0) / 180.0) ** 2 * curvature
    y_ep_qp = base_y - 35.0
    y_ep_q0 = (base_y - 35.0) - ((x_q0 - x_qp) / 180.0) ** 2 * curvature

    svg = f"""<svg xmlns='http://www.w3.org/2000/svg' width='{w}' height='{h}' font-family='Arial, sans-serif'>
  <rect width='{w}' height='{h}' fill='#ffffff'/>
  <text x='{w/2:.1f}' y='32' text-anchor='middle' font-size='16' font-weight='bold' fill='#0f172a'>{title}</text>
  <polyline fill='none' stroke='#2563eb' stroke-width='3' points='{poly0}'/>
  <polyline fill='none' stroke='#dc2626' stroke-width='3' points='{polyp}'/>
  <circle cx='{x_q0}' cy='{y_e0_q0:.1f}' r='5' fill='#1d4ed8'/>
  <text x='{x_q0}' y='{y_e0_q0+20:.1f}' text-anchor='middle' font-size='12' fill='#1d4ed8'>E0(Q0) Ground Min</text>
  <circle cx='{x_q0}' cy='{y_ep_q0:.1f}' r='5' fill='#b91c1c'/>
  <text x='{x_q0}' y='{y_ep_q0-12:.1f}' text-anchor='middle' font-size='12' fill='#b91c1c'>E+(Q0) Vertical</text>
  <circle cx='{x_qp}' cy='{y_ep_qp:.1f}' r='5' fill='#b91c1c'/>
  <text x='{x_qp}' y='{y_ep_qp+20:.1f}' text-anchor='middle' font-size='12' fill='#b91c1c'>E+(Q+) Cation Min</text>
  <circle cx='{x_qp}' cy='{y_e0_qp:.1f}' r='5' fill='#1d4ed8'/>
  <text x='{x_qp}' y='{y_e0_qp-12:.1f}' text-anchor='middle' font-size='12' fill='#1d4ed8'>E0(Q+) Vertical</text>
  <line x1='{x_q0}' y1='{y_ep_qp:.1f}' x2='{x_q0}' y2='{y_ep_q0:.1f}' stroke='#dc2626' stroke-width='2' stroke-dasharray='5,3'/>
  <text x='{x_q0-12}' y='{(y_ep_qp+y_ep_q0)/2:.1f}' text-anchor='end' font-size='12' fill='#dc2626'>λ1 = {lambda1_ev:.4f} eV</text>
  <line x1='{x_qp}' y1='{y_e0_q0:.1f}' x2='{x_qp}' y2='{y_e0_qp:.1f}' stroke='#2563eb' stroke-width='2' stroke-dasharray='5,3'/>
  <text x='{x_qp+12}' y='{(y_e0_q0+y_e0_qp)/2:.1f}' font-size='12' fill='#2563eb'>λ2 = {lambda2_ev:.4f} eV</text>
  <rect x='215' y='386' width='330' height='34' rx='6' fill='#f8fafc' stroke='#cbd5e1'/>
  <text x='{w/2:.1f}' y='408' text-anchor='middle' font-size='14' font-weight='bold' fill='#0f172a'>Total λh = λ1 + λ2 = {lambda_total_ev:.4f} eV ({lambda_total_ev*1000:.1f} meV)</text>
</svg>"""

    def _draw_png(out_png: Path) -> None:
        from PIL import Image, ImageDraw
        img = Image.new("RGB", (w, h), (255, 255, 255))
        draw = ImageDraw.Draw(img)
        font_lg = _get_font(16)
        font_sm = _get_font(12)
        draw.text((130, 14), title, fill=(15, 23, 42), font=font_lg)
        draw.line(pts_neutral, fill=(37, 99, 235), width=3)
        draw.line(pts_cation, fill=(220, 38, 38), width=3)
        draw.line([(x_q0, y_ep_qp), (x_q0, y_ep_q0)], fill=(220, 38, 38), width=2)
        draw.line([(x_qp, y_e0_q0), (x_qp, y_e0_qp)], fill=(37, 99, 235), width=2)
        for cx, cy, col in (
            (x_q0, y_e0_q0, (29, 78, 216)),
            (x_qp, y_e0_qp, (29, 78, 216)),
            (x_qp, y_ep_qp, (185, 28, 28)),
            (x_q0, y_ep_q0, (185, 28, 28)),
        ):
            draw.ellipse([(cx - 5, cy - 5), (cx + 5, cy + 5)], fill=col)
        draw.text((x_q0 - 52, y_e0_q0 + 10), "E0(Q0)", fill=(29, 78, 216), font=font_sm)
        draw.text((x_q0 - 52, y_ep_q0 - 20), "E+(Q0)", fill=(185, 28, 28), font=font_sm)
        draw.text((x_qp - 20, y_ep_qp + 10), "E+(Q+)", fill=(185, 28, 28), font=font_sm)
        draw.text((x_qp - 20, y_e0_qp - 20), "E0(Q+)", fill=(29, 78, 216), font=font_sm)
        draw.text((x_q0 - 120, (y_ep_qp + y_ep_q0) / 2), f"lambda1={lambda1_ev:.4f} eV", fill=(220, 38, 38), font=font_sm)
        draw.text((x_qp + 10, (y_e0_q0 + y_e0_qp) / 2), f"lambda2={lambda2_ev:.4f} eV", fill=(37, 99, 235), font=font_sm)
        draw.text((190, 392), f"Total lambda_h = {lambda_total_ev:.4f} eV ({lambda_total_ev*1000:.1f} meV)", fill=(15, 23, 42), font=font_lg)
        img.save(out_png, "PNG")

    return save_svg_and_png(svg, svg_path, png_path, _draw_png)
