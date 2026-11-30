# 外部证据摘录

## EvidenceFlip

- 标题：EvidenceFlip: Counterfactual Evidence Audits for LLM Judges in Digital Forensics
- 作者：Arash Mahboubi、Yue Wang、Duoyi Zhang、Seyit Camtepe
-  venue：NeurIPS 2026 Workshop, Can We Trust AI Evaluation?
- URL：https://neurips.cc/virtual/2026/loc/sydney/178352
- 摘要要点：789 个冻结的数字取证评估条目，来自 160 个已裁决假设与 76 个来源族；3 个本地 LLM 评审、3 种提示协议，共 21,303 次判断；解析成功率 Qwen 100%、Mistral 50.9%、Llama 28.8%；解析完整评审的基础准确率 0.869–0.931，方向性干预准确率只有 0.600–0.700；保留引用的证据替换准确率 0.213–0.488，决定性证据删除达到 1.000；引用填充几乎不改变分数。
- 与本提案的关系：证明“引用仍在”不等于“评审对证据强度敏感”，直接支撑反事实变体与敏感性指标。

## ForceBench / Relevant Is Not Warranted

- 标题：Relevant Is Not Warranted: Quantifying Citation Laundering in Scientific Claims
- 作者：Qian 等
-  venue：EMNLP 2026 Findings，pp. 33590–33603
- DOI：10.18653/2026.findings-emnlp.1577
- 要点：提出 citation laundering；ForceBench 固定引用段落，把“证据校准主张”与“力度抬高变体”配对，覆盖 relation、modality、scope、temporal validity、numeric specificity 五个轴；198 对；通用支持提示的 monotonicity violation rate 为 47.2%，显式 warrant-strength 提示降到 24.5%。
- 与本提案的关系：支撑五轴力度校准；说明仅提示“请支持”不足，需要显式力度比较。

## LLM Judge Reliability

- 标题：Reliability of LLM Judges for Evaluating Entity Alignment
- 作者：Ravideshik、Kejriwal
- arXiv：2610.09554
- 要点：标签可见时 J-ROC-AUC 降到 0.12–0.87，标签隐藏恢复到 0.98–1.00；反事实标签翻转使 53–99% 的配对分数移动超过 2 分；能力更强的评审反而更受标签影响（frontier model paradox）。
- 与本提案的关系：支撑盲化变体、随机顺序与评审行为审计；说明评审的身份与可见信息会改变判断。

## gate-oriented-sdd

- URL：https://github.com/m0m0i/gate-oriented-sdd
- 许可：Apache-2.0
- 要点：面向 Claude Code 与 Google Antigravity 的 spec-driven 插件；Stop hook 强制审查收据与质量门禁；审查者规则手册哈希固定；`rules-lock.json` 区分 vendored 与 derived；`review-gate.sh` 只在规格全部完成且没有新的干净审查时触发；没有 Codex/DSH 适配，也没有证据替换审计。
- 与本提案的关系：证明哈希门禁与收据门禁已经存在，不能作为主要创新。

## specgate-cli

- URL：https://pypi.org/project/specgate-cli/0.2.0/
- 许可：MIT；Python >=3.11
- 要点：从规格生成验收工具并在 Claude Code 的 Stop hook 中强制执行；`specgate init` 写 `.specgate/` 与 `.claude/settings.json`；`generate` 调用 `claude -p` 生成 pytest 检查；人工 `freeze` 后对 harness 目录取 SHA-256，agent 改动哈希即硬阻止；连续 5 次 block 后要求人工介入；只支持 Claude Code，不处理设计主张与证据。
- 与本提案的关系：同上，说明冻结哈希的门禁已有实现。

## ftl-reasons

- URL：https://pypi.org/project/ftl-reasons/0.2.0/
- 许可：MIT；Python >=3.10
- 要点：Doyle 1979 真值维护系统实现；节点 IN/OUT，SL justification，多 justification 取或，retraction cascade，restoration，nogood 与 dependency-directed backtracking，outlist 支持非单调推理；`check-stale` 按源文件哈希判过期；211 个测试。
- 与本提案的关系：为主张依赖图与失效传播提供语义参考；本设计仍用 TypeScript 实现，不复用其 Python 运行时。
