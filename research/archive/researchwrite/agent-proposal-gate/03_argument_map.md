# Argument map

## Scientific tension

- What is known: 编码智能体已经能够独立完成检索、写作与代码修改；Claude Code、Codex、DSH 都提供原生 hook 或插件事件；stop-that-shit 与 harness-hooks 已经证明跨宿主 hook 运行和安装可行；gate-oriented-sdd 与 specgate-cli 已经证明审查收据和验收工具哈希可以被宿主强制。
- What is unknown: 这些门禁检查的是流程是否走完、收据是否存在、工具是否被改动。它们没有检查设计主张与引用证据之间的力度关系，也没有检查评审是否真的会对决定性证据的变化作出反应。
- Why the gap matters: 一段相关引用可以被用来担保一个远强于它所能支持的主张。ForceBench 在固定引用的条件下报告 47.2% 的力度违规；EvidenceFlip 报告保留引用的证据替换会把评审准确率压到 0.213–0.488。流程齐全无法排除这两种失效。

## Central research question

在 Claude Code、Codex、DSH 三类异构智能体中，能否用一个设计阶段门禁，把「真实检索、技能调用、主张与证据的力度校准、成对反事实审计、审查失败后的依赖失效」变成可执行、可核对、可复现的流程？

## Central thesis

可以把门禁拆成四个可以分别检验的机制：结构化设计包把主张、证据、担保与证伪条件写成可检查的字段；五轴力度校准在不调用评审模型时标出过强主张；成对反事实审计用同一引用的强弱两个版本测试评审是否改变判断；依赖失效把失败结论传播到派生工件。四个机制共同决定设计能否进入实现。

## Supporting arguments

### Argument 1

- Claim: 三类宿主都提供足够的拦截点，能够覆盖研究、设计、审计、审查与提交五个阶段。
- Evidence: Claude Code 的 UserPromptSubmit、PreToolUse、PostToolUse、Stop；Codex 的同名事件；DSH 的 agent/pre-step、tools/pre-execute、tools/post-execute、agent/turn-stopping。
- Limitation: Codex 官方文档不可读，事件全集依据本机配置与桥接包推断；DSH 事件名可能随版本变化。

### Argument 2

- Claim: 引用存在性检查无法排除过强主张，五轴力度校准可以补上这一层。
- Evidence: ForceBench 在引用固定的条件下配对「证据校准主张」与「力度抬高变体」，通用支持提示的 violation 为 47.2%，显式 warrant-strength 提示降到 24.5%。五个轴分别是 relation、modality、scope、temporal validity、numeric specificity。
- Limitation: 力度标注仍有主观性；校准只能发现声明层面的过强，不能证明证据本身真实。

### Argument 3

- Claim: 成对反事实审计比独立判断更能暴露评审对决定性证据的不敏感。
- Evidence: EvidenceFlip 的独立判断在保留引用的证据替换下只有 0.213–0.488 准确率，直接删除决定性证据反而达到 1.000；说明评审依赖显式缺失线索。把原件与变体放在同一对里，要求评审指出哪一处证据改变了结论，可以把「是否注意到变化」变成可观测行为。
- Limitation: 成对呈现可能引入新的表层线索；需要随机顺序、盲化与无关扰动对照。

### Argument 4

- Claim: 审查失败后的依赖失效可以把错误限制在设计层，并阻止派生工件继续被使用。
- Evidence: P28 的 change contract 已经要求写明修改组件、失败模式、预测改进、不变量、能否证的评估与回滚方式；ftl-reasons 的 retraction cascade 与 stale 检查提供了可借用的语义。
- Limitation: 依赖图由设计者声明，可能漏边；失效只能标记设计工件与其派生记录，不能恢复代码执行状态。

### Argument 5

- Claim: 安装器可以复用现有配置合并经验，同时为 DSH 增加 profile 装配路径。
- Evidence: harness-hooks 已经验证 Claude 与 Codex 的 JSON 合并、幂等安装与卸载；gate-oriented-sdd 与 specgate-cli 已经验证插件市场与 Stop hook 的安装路径；DSH 的 profile bundles 列表提供明确入口。
- Limitation: 用户手工修改配置、不同 DSH profile 名称、Codex 的信任哈希都会影响安装结果。

## Counterarguments / alternative explanations

- 反方观点一：力度校准只是把主观判断换成字段填写，智能体可以填一个较低的力度来绕过。回应：校准把每条主张与它引用的原句绑定，审查者检查原句是否支持该力度；填低力度会让主张与设计目标不一致，审查阶段会暴露。校准提高伪造成本，不能消除伪造。
- 反方观点二：成对反事实审计仍然依赖模型评审，模型可能只看表面措辞。回应：设计把「指出哪一处证据改变结论」作为必答项，并加入无关扰动对照；如果评审在无关扰动上也改变判断， invariance 指标会下降，门禁拒绝该评审。
- 反方观点三：构造强弱配对会引入人工痕迹，评审可能靠格式而不是内容判断。回应：配对文本使用同一来源的真实段落，随机化顺序，统一长度与格式，并在实验中加入格式对照。
- 反方观点四：门禁会增加误拒，用户会关闭它。回应：门禁只在设计阶段激活，提供 `pause` 与人工复核通道；实验把误拒率作为主要指标之一，超过阈值就判定设计不成立。
- 反方观点五：智能体可以直接调用 API 绕过宿主 hook。回应：门禁的承诺范围是宿主内的文件与工具调用；直接 API 调用不在覆盖范围内，设计在限制一节明确写出。

## Final move

实现一个 Node 包 `proposal-guard`，提供设计包校验、五轴力度校准、成对反事实审计、依赖失效、三类宿主适配器与幂等安装器；用真实的 Claude Code、Codex、DSH 配置格式验证安装与拦截；用 P0 40 条证据单元、P1 40 条主张×四版×两条件与 P2 20 份简报做三段实验；用 idea-review 审查设计本身，未通过时回到设计阶段，通过后提交到远端仓库。
