# Case 3: 四点法内重组能 $\lambda_h$ 与 Marcus 电荷传输评估 (`Four-Point Reorganization Energy`)

## 科研场景与目标
演示有机半导体/OPV 电荷传输研究中最核心的四点法（Nelson Four-Point Method）内重组能计算闭环：
1. 自动生成并校验 4 个自旋/电荷状态一致的 `.gjf`：
   - $E_0(Q_0)$: 中性分子基态优化 (`charge=0, multiplicity=1`, RB3LYP)
   - $E_+(Q_0)$: 中性几何构象下的阳离子单点能 (`charge=1, multiplicity=2`, UB3LYP)
   - $E_+(Q_+)$: 阳离子自由基几何优化 (`charge=1, multiplicity=2`, UB3LYP)
   - $E_0(Q_+)$: 阳离子几何构象下的中性分子单点能 (`charge=0, multiplicity=1`, RB3LYP)
2. 提取全部 4 份计算日志能量，严格计算：
   $$\lambda_h = \big[E_+(Q_0) - E_+(Q_+)\big] + \big[E_0(Q_+) - E_0(Q_0)\big]$$
   并同步换算 Hartree / eV / meV / kcal·mol⁻¹，绘制双势阱 Marcus 四点法示意图。

## 数据来源标注
- `logs/01..04_*.log`: **[CLASS C - 标准化四点法回归参考样例]**（基于真实 `B3LYP/6-31G(d,p)` 苯中性基准能量 `-232.25820185 Hartree` 构建的四态自洽能量标度示例）。

## 一键运行复现
```bash
python examples/scientific_workflows/03_four_point_reorganization_energy/run_case.py
```

## 可视化产出
![Marcus Four-Point PES Diagram](./artifacts/marcus_4point_pes.png)
