# Evidence table

| Claim | Evidence/source | Strength | Usable section | Risk | Status |
|---|---|---|---|---|---|
| Claude Code 提供可阻断工具调用与停止动作的原生 hook | S1；退出码 2 与 `permissionDecision: deny`、`decision: block` | evidence-backed | 宿主适配器 | 文档版本变化 | verified |
| Codex 使用与 Claude Code 同形的事件名与 `hooks.json` | S2；`codex-hooks.json` 的 `UserPromptSubmit`、`PreToolUse` 与 `trusted_hash` | evidence-backed | 宿主适配器 | 官方文档不可读 | verified |
| Codex 插件可以携带 hook 配置与技能目录 | S2；`.codex-plugin/plugin.json` 的 `hooks` 与 `skills` 字段 | evidence-backed | 安装器 | 插件市场行为差异 | verified |
| DSH 提供工具调用前、工具调用后、每轮开始前、停止前的可编程事件 | S3；`dsh-tools/index.js` 第 3321、3600 行，`agent-loop/index.js` 第 909、1001 行 | evidence-backed | 宿主适配器 | 版本升级后事件名变化 | verified |
| DSH 可以在停止前通过 `agent.steer()` 继续一步 | S3；`agent-loop/index.js` 第 809 行 | evidence-backed | 宿主适配器 | 需要拿到 agent 实例 | verified |
| DSH 插件通过 profile 的 bundles 列表装配 | `~/.dsh/profiles/desktop/package.json` 的 `dsh.profile.bundles` | evidence-backed | 安装器 | 不同 profile 名称不同 | verified |
| stop-that-shit 已实现五宿主统一事件层，但没有 DSH 与提案流程 | S4 | evidence-backed | 既有方案 | 只解决动作范围控制 | verified |
| harness-hooks 已实现 Claude 与 Codex 的配置合并与卸载 | S5 | evidence-backed | 安装器 | 没有 DSH 支持 | verified |
| gate-oriented-sdd 已实现 Stop hook 审查收据、规则手册哈希与新鲜度门禁 | S6 | evidence-backed | 既有方案 | 没有证据力度校准 | verified |
| specgate-cli 已实现冻结验收工具的 SHA-256 硬阻止 | S7 | evidence-backed | 既有方案 | 只支持 Claude Code | verified |
| 没有现成开源项目实现「检索—设计—独立审查—提交」的跨宿主提案门禁 | S1–S7 与 2026-11-27 的检索结果；现有项目只覆盖 hook 运行、安装、动作范围或验收工具冻结 | plausible-inference | 问题与创新点 | 检索不完备 | open |
| ForceBench 的通用支持提示仍有 47.2% 的 monotonicity violation | S11；198 对样本，五轴配对 | evidence-backed | 问题与空白 | 数据集以英文为主 | verified |
| 显式 warrant-strength 提示把 violation 降到 24.5%，仍未消除 | S11 | evidence-backed | 证据力度校准 | 需要领域适配 | verified |
| 保留引用的证据替换会把评审准确率压到 0.213–0.488 | S10；789 个条目、76 个来源族、21,303 次判断 | evidence-backed | 反事实审计 | 任务与设计评审不完全相同 | verified |
| 直接删除决定性证据反而达到 1.000 准确率 | S10 | evidence-backed | 反事实审计 | 说明评审依赖显式缺失线索 | verified |
| LLM 评审在标签可见时 J-ROC-AUC 降到 0.12–0.87，隐藏标签恢复到 0.98–1.00 | S12 | evidence-backed | 反事实审计 | 任务是实体对齐，不是设计评审 | verified |
| 审查者身份字段不能证明审查独立性 | S8、S10；P10 的 reviewers 字段只记身份，EvidenceFlip 显示评审对证据变化不敏感 | evidence-backed | 审查协议 | 只能降低误信，不能验证独立性 | verified |
| 设计哈希与审查收据已经被现有工具实现 | S6、S7 | evidence-backed | 既有方案 | 不能作为主要创新 | verified |
| 证据账本可以把智能体自述转化为可核对的事件编号 | 由本设计提出；事件来源为宿主 hook 的 PostToolUse 与 tools/post-execute | hypothesis | 架构 | 语义真实性仍无法保证 | to-test |
| 五轴力度比较可以在不调用评审模型时标出过强主张 | 由本设计提出；依据 ForceBench 的五轴与 47.2% 基线 | hypothesis | 证据力度校准 | 标注一致性需要测量 | to-test |
| 成对对比式反事实审计比独立判断更能发现证据替换 | 由本设计提出；EvidenceFlip 的独立判断准确率只有 0.213–0.488 | hypothesis | 反事实审计 | 可能被表层线索利用 | to-test |
| 依赖失效可以把审查失败传播到派生工件 | 由本设计提出；语义参考 S15 的 retraction cascade 与 stale 检查 | hypothesis | 失败回退 | 无法恢复代码执行状态 | to-test |
| 安装器可以幂等合并三类宿主的配置 | 由本设计提出；参考 S5 的合并策略 | hypothesis | 安装器 | 用户手工修改配置后冲突 | to-test |
