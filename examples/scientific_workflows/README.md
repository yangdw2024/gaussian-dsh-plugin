# 端到端科研算例闭环示例 (`examples/scientific_workflows/`)

本目录包含 3 个覆盖日常量子化学与有机光电核心场景的可复现工作流案例，全部遵循 `GAUSSIAN_ALLOW_REAL_EXECUTION=false` 离线可验证原则（可直接验证输入合法性、结构化解析、异常诊断、Multiwfn 脚本生成与 SVG/PNG 科研图表导出）：

1. **[Case 1 · 基态 Opt+Freq 与消虚频闭环](./01_ground_state_opt_freq/README.md)**  
   含脱敏真实 Gaussian 16 Rev A.03 苯优化日志、数值小虚频自动诊断（`opt=(tight,calcfc) int=ultrafine`）、零虚频极小点与前沿轨道能级图。
2. **[Case 2 · TD-DFT 垂直激发态与电子-空穴后处理](./02_tddft_excited_state_hole_electron/README.md)**  
   `CAM-B3LYP` + `SMD(chloroform)` + `IOp(9/40=4)` 激发态解析、光学带隙 vs 基态 KS 能隙严格区分、Multiwfn 电子-空穴脚本及展宽 UV-Vis 吸收光谱图。
3. **[Case 3 · 四点法内重组能与 Marcus 电荷传输评估](./03_four_point_reorganization_energy/README.md)**  
   中性/阳离子四态自旋多重度校验、$\lambda_h$ 精确计算与 Marcus 双势阱示意图生成。

## 一键全部复现运行
```bash
python examples/scientific_workflows/verify_all.py
```
