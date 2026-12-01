# Case 1: 基态几何优化与频率消虚频闭环 (`Ground-State Opt+Freq`)

## 科研场景与目标
演示一个典型的基态结构优化 + 频率验证闭环：
1. 对脱敏真实 **Gaussian 16 Rev A.03** 苯分子优化日志（`B3LYP/6-31G(d,p)`，[benzene_opt_sanitized_real.log](./logs/benzene_opt_sanitized_real.log)）解析电子能量、四项力/位移收敛指标与前线轨道（HOMO/LUMO）能级；
2. 识别初始 `opt freq` 算例中的数值小虚频（`-42.85 cm^-1`，[imag_freq_before_reopt.log](./logs/imag_freq_before_reopt.log)），调用错误诊断给出消虚频方案（`opt=(tight,calcfc) int=ultrafine`）；
3. 验证重优化收敛后的局域极小点（0 虚频，[h2o_freq_converged.log](./logs/h2o_freq_converged.log)），提取 ZPE 与 Gibbs 自由能热力学修正，并导出前沿分子轨道能级图。

## 数据来源标注
- `logs/benzene_opt_sanitized_real.log`: **[CLASS A - 脱敏真实 Gaussian 16 日志]**（由真实商业版 `EM64W-G16RevA.03` 执行生成，已清除宿主机路径与用户名）。
- `logs/imag_freq_before_reopt.log` / `logs/h2o_freq_converged.log`: **[CLASS C - 标准化回归参考样例]**。

## 一键运行复现
```bash
python examples/scientific_workflows/01_ground_state_opt_freq/run_case.py
```

## 可视化产出
![Benzene Frontier MO Energy Levels](./artifacts/mo_levels.png)
