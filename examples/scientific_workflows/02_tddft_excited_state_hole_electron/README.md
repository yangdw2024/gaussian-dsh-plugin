# Case 2: TD-DFT 垂直激发态与电子-空穴 / 轨道分析 (`TD-DFT & Hole-Electron`)

## 科研场景与目标
演示有机光电分子（OPV 给受体骨架）从 TD-DFT 激发态计算到 Multiwfn 电子-空穴分析的完整链条：
1. 生成带 `CAM-B3LYP/6-31G(d) td=(nstates=6) scrf=(smd,solvent=chloroform) iop(9/40=4)` 的输入文件（[donor_acceptor_td.gjf](./inputs/donor_acceptor_td.gjf)，`IOp(9/40=4)` 确保输出满足 Multiwfn 电子-空穴分析的组态系数精度）；
2. 解析垂直激发态 $S_1 \sim S_6$ 的激发能（eV）、波长（nm）与振子强度 $f$，明确对比 **$S_0 \to S_1$ 光学带隙 (`2.481 eV`)** 与 **基态 KS HOMO-LUMO 轨道能隙 (`8.177 eV`)**，防止两者混用；
3. 自动导出 Multiwfn 3.8 电子-空穴分析（`18 -> 1`）与 HOMO/LUMO Cube 批处理脚本，并渲染展宽 UV-Vis 吸收光谱图。

## 数据来源标注
- `logs/tddft_vertical_reference.log`: **[CLASS C - 标准化 TD-DFT 回归参考样例]**（含规范 `Excited State` 与 `IOp(9/40=4)` 输出结构）。

## 一键运行复现
```bash
python examples/scientific_workflows/02_tddft_excited_state_hole_electron/run_case.py
```

## 可视化产出
![Broadened TD-DFT UV-Vis Spectrum](./artifacts/uv_vis_spectrum.png)
