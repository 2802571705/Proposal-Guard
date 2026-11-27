# Research canon

## Literature facts

- Claude Code 的 hook 事件包含 SessionStart、UserPromptSubmit、PreToolUse、PostToolUse、Stop、SubagentStart、SubagentStop 等。command 类型的 hook 从标准输入读取 JSON；退出码 0 表示正常，退出码 2 表示阻止；标准输出可以返回 `decision: "block"`、`hookSpecificOutput.additionalContext` 或 `hookSpecificOutput.permissionDecision`。来源：https://code.claude.com/docs/en/hooks.md ，读取日期 2026-11-27。
- Claude Code 的 hook 配置位于 `~/.claude/settings.json`、项目的 `.claude/settings.json`、`.claude/settings.local.json` 或插件的 `hooks/hooks.json`。条目结构为 `hooks.<Event>[{matcher, hooks:[{type:"command", command, timeout, onFailure, shell}]}]`。来源同上。
- Codex 的 hook 配置使用 `hooks.json`，事件名与 Claude Code 同为 CamelCase；本机 `C:\Users\LENOVO\.codex\plugins\cache\stop-that-shit\stop-that-shit\0.2.1\hooks\codex-hooks.json` 是直接证据。该文件使用 `UserPromptSubmit`、`PreToolUse`，条目结构为 `{matcher?, hooks:[{type:"command", command, timeout, statusMessage?}]}`。
- Codex 插件清单 `.codex-plugin/plugin.json` 用 `"hooks": "./hooks/codex-hooks.json"` 指向 hook 配置，用 `"skills": "./skills/"` 指向技能目录。来源：本机 stop-that-shit 插件缓存。
- Codex 在 `~/.codex/config.toml` 中以 `[hooks.state."<plugin>:<hooks-file>:<event>:<index>:<hook-index>"]` 记录 `trusted_hash` 与 `trusted_content_hash`。hook 定义被修改后，需要在 Codex 中运行 `/hooks` 重新审查并信任。来源：本机 `~/.codex/config.toml`。
- DSH 的插件系统使用 cordis 上下文。工具调用前事件为 `tools/pre-execute`，是 Waterfall，返回 `{kind:"allow"}`、`{kind:"deny", reason}` 或 `{kind:"ask"}`；工具调用后事件为 `tools/post-execute`，返回 `{kind:"accept"}` 或可替换结果的决策。来源：`E:\Proposal-Assistant\.scratch\dsh-src\dsh-tools\index.js` 第 3321 行、第 3600 行。
- DSH 的每轮开始前事件为 `agent/pre-step`，是 Waterfall，参数包含 `messages`、`turn`、`step`、`signal`；可以返回 `{kind:"reject"}` 或追加消息。来源：`E:\Proposal-Assistant\.scratch\dsh-src\agent-loop\index.js` 第 909 行。
- DSH 的停止前事件为 `agent/turn-stopping`，是 serial；`agent.steer(input)` 把消息放入 `next-step` 并唤醒驱动，从而在停止前继续一轮。来源：`E:\Proposal-Assistant\.scratch\dsh-src\agent-loop\index.js` 第 809 行、第 1001 行。
- DSH 的会话开始事件为 `agent/session-start`，是 emit；系统提示装配事件为 `system-prompt/assemble`，是 Waterfall。来源：`.scratch/dsh-src/agent-loop/index.js` 与 `.scratch/dsh-src/dsh-system-prompt/index.js`。
- DSH 官方桥接包 `@deepseek-ai/dsh-hooks-claude-code` 0.0.1-rc.5 与 `@deepseek-ai/dsh-hooks-codex` 0.0.1-rc.1 把原生 hook 配置转换为 DSH 事件；只运行 `type:"command"` 的 hook，配置在加载时解析一次。来源：`.scratch/dsh-src` 与已装配插件清单。
- 开源项目 stop-that-shit 0.2.1（MIT）把五个宿主的 hook 归一化为 `ControlEvent v1`，字段包含 `protocolVersion`、`kind`、`sessionId`、`action.name`、`action.input`、`action.mutability`、`action.affectedPaths`。它支持 Codex、Claude Code、OpenCode、Hermes Agent CLI、Pi，没有 DSH 适配。来源：https://github.com/lennney/stop-that-shit ，读取日期 2026-11-27。
- 开源项目 harness-hooks 0.2.0（MIT，PyPI）从 JSON 配置安装或移除 Claude Code 与 Codex 的 hooks 和 settings，默认写入 `~/.claude/settings.json` 与 `~/.codex/hooks.json`，支持 `--project`、`CLAUDE_CONFIG_DIR`、`CODEX_HOME`，只修改自己设置且未被用户编辑的值。来源：https://pypi.org/project/harness-hooks/ 与 https://github.com/a-pertsev/harness-hooks ，读取日期 2026-11-27。
- 开源包 `@pivanov/agent-hooks-bridge` 0.1.2（MIT）统一 SessionStart、PreToolUse、PostToolUse、UserPromptSubmit、Stop 五个事件，支持 Claude、Cursor、Codex；其 README 声称 Codex 使用 `.codex/hooks.toml`，与本机 Codex 真实 `hooks.json` 证据冲突，按过期资料处理。来源：https://www.npmjs.com/package/@pivanov/agent-hooks-bridge ，读取日期 2026-11-27。
- nature-skills 的 `researchwrite`（目录名 nature-proposal-writer）要求证据先于文字、论证先于章节、契约先于段落；proposal 挡位的 QA 顺序为 Gate 2 内容审查、Gate 1 语言清理、Gate 3 自动校验、Gate 4 评分，阈值 7.0，低分定向回退不超过 3 轮。来源：本机 `C:\Users\LENOVO\.dsh\skills\researchwrite\SKILL.md` 与 https://github.com/Yuan1z0825/nature-skills 。
- idea-review 的流程为拆分检索词、检索、初筛、下载全文、逐篇精读、版图与空白、新方向、proposal、别家模型元评审、最强模型综合元评审、HTML 报告；全文少于 3 篇或全部低质量时必须停止。来源：本机 `C:\Users\LENOVO\.dsh\skills\idea-review\SKILL.md` 与 https://github.com/saideao/research-idea-review 。

## Counterfactual evidence facts

- EvidenceFlip 是 NeurIPS 2026 Workshop 的反事实审计协议，作者为 Mahboubi、Wang、Zhang、Camtepe。它用 789 个取证条目、76 个来源族、3 个评审和 21,303 次判断测试评审对证据变化的反应。基础准确率为 0.869–0.931；方向性干预准确率只有 0.600–0.700；保留引用的证据替换准确率为 0.213–0.488；直接删除决定性证据反而达到 1.000；引用填充几乎不改变分数。来源：https://neurips.cc/virtual/2026/loc/sydney/178352 ，读取日期 2026-11-27。
- 《Relevant Is Not Warranted》由 Qian 等发表于 EMNLP 2026 Findings，pp. 33590–33603，DOI 10.18653/2026.findings-emnlp.1577。它把「相关来源被当作过强主张的担保」称为 citation laundering，并用 ForceBench 固定引用段落，配对「证据校准主张」与「力度抬高变体」，覆盖 relation、modality、scope、temporal validity、numeric specificity 五个轴。ForceBench 有 198 对样本；通用支持提示的 monotonicity violation rate 为 47.2%，显式 warrant-strength 提示降到 24.5%，仍未消除。
- 《Reliability of LLM Judges for Evaluating Entity Alignment》由 Ravideshik 与 Kejriwal 撰写，arXiv 编号 2610.09554。它报告标签可见时 J-ROC-AUC 降到 0.12–0.87，标签隐藏可恢复到 0.98–1.00；反事实标签翻转使 53–99% 的配对分数移动超过 2 分；能力更强的评审反而更受标签影响，作者称为 frontier model paradox。
- gate-oriented-sdd 是 Apache-2.0 的 spec-driven 插件，面向 Claude Code 与 Google Antigravity。它把规则按流程、判断、确定性三层组织，用 Stop hook 强制审查收据与质量门禁，用 `rules-lock.json` 固定审查者规则手册，`review-gate.sh` 只在规格全部完成且没有新的干净审查时触发。来源：https://github.com/m0m0i/gate-oriented-sdd ，读取日期 2026-11-27。
- specgate-cli 0.2.0 是 MIT 的 Python 工具，要求 Python >=3.11。它把规格生成 pytest 验收工具，并在 Claude Code 的 Stop hook 中强制执行；人工 `freeze` 后对 harness 目录取 SHA-256，agent 改动哈希即硬阻止；连续 5 次 block 后要求人工介入。来源：https://pypi.org/project/specgate-cli/0.2.0/ ，读取日期 2026-11-27。
- ftl-reasons 0.2.0 是 MIT 的 Python 库，实现 Doyle 1979 的真值维护系统：节点 IN/OUT、SL justification、多 justification 取或、retraction cascade、restoration、nogood、dependency-directed backtracking 与 outlist 非单调推理；`check-stale` 按源文件哈希判过期；带 211 个测试。来源：https://pypi.org/project/ftl-reasons/0.2.0/ ，读取日期 2026-11-27。
- rigorgraph 的 PyPI 页面被 Client Challenge 拦截，内容不可读，按未知处理，不进入设计依据。

## Source index

- S1：Claude Code hooks 文档，https://code.claude.com/docs/en/hooks.md
- S2：本机 Codex hooks 配置与插件缓存，`C:\Users\LENOVO\.codex\plugins\cache\stop-that-shit\stop-that-shit\0.2.1\hooks\codex-hooks.json` 与 `~/.codex/config.toml`
- S3：DSH 插件源码，`E:\Proposal-Assistant\.scratch\dsh-src\dsh-tools\index.js`、`agent-loop/index.js`、`dsh-system-prompt/index.js`
- S4：stop-that-shit，https://github.com/lennney/stop-that-shit
- S5：harness-hooks，https://pypi.org/project/harness-hooks/ 与 https://github.com/a-pertsev/harness-hooks
- S6：gate-oriented-sdd，https://github.com/m0m0i/gate-oriented-sdd
- S7：specgate-cli，https://pypi.org/project/specgate-cli/0.2.0/
- S8：P10，Authorization Architectures for Tool-Using AI Agents，arXiv 预印本
- S9：P07，Agents All the Way Down，arXiv 预印本
- S10：EvidenceFlip，NeurIPS 2026 Workshop，https://neurips.cc/virtual/2026/loc/sydney/178352
- S11：Relevant Is Not Warranted，EMNLP 2026 Findings，DOI 10.18653/2026.findings-emnlp.1577
- S12：Reliability of LLM Judges for Evaluating Entity Alignment，arXiv 2610.09554
- S13：P28，Code as Agent Harness，arXiv 预印本
- S14：P08，The AI Scientist，Nature 651，2026，DOI 10.1038/s41586-026-10265-5
- S15：ftl-reasons，https://pypi.org/project/ftl-reasons/0.2.0/
- S16：researchwrite，本机 `C:\Users\LENOVO\.dsh\skills\researchwrite\SKILL.md`
- S17：idea-review，本机 `C:\Users\LENOVO\.dsh\skills\idea-review\SKILL.md`
- S18：Authorization Architectures for Tool-Using AI Agents，arXiv 预印本，工具调用授权综述

## Experimental facts

- 本机操作系统为 Windows，Shell 为 PowerShell 与 Git Bash；Node 版本 v24.14.0，Python 版本 3.13.6，git 版本 2.56.0。
- 本机已安装 Codex CLI 0.155.1，默认模型为 `gpt-6.1-sol`，可用 `codex exec` 做独立评审；claude、gemini、codebuddy 命令未安装。
- 本机没有设置 ANTHROPIC、OPENAI、GEMINI、DEEPSEEK、S2 的 API key。
- 本机 DSH 的 desktop profile 使用 `~/.dsh/profiles/desktop/package.json` 的 `dsh.profile.bundles` 列表装配插件；依赖包位于同目录的 `node_modules`。
- E:\Proposal-Assistant 当前为空目录，尚未初始化 Git 仓库；远端为 https://github.com/2802571705/Proposal-Assistant 。

## Thermodynamic / model facts

- 不适用。

## Supervisor constraints

- 设计方案前必须联网检索，确认能否直接基于现有开源模型或框架研发，不允许凭空设计。
- 每次设计方案时必须调用 nature-skills 中相关的 skill。
- 设计之后必须使用 research-idea-review 严格审查；不符合就重新用 nature-skills 设计优化。
- 最终方案必须再次通过 research-idea-review 验证后才能给出。
- 设计完成后提交到 https://github.com/2802571705/Proposal-Assistant 。
- 禁止「不是……而是……」句式；用词至少两个字；禁止「栈」字；禁止使用「落地」「钉死」「对齐」等词；禁止 ASCII Art；禁止使用 mock 或虚假数据通过测试。

## Terminology definitions

- 门禁（gate）：在智能体执行关键动作之前检查证据与阶段状态，并决定允许、询问或拒绝的运行时组件。
- 证据账本（evidence ledger）：由 hook 观测到的真实工具事件组成的追加式记录，每条记录带事件编号、时间、工具名、输入摘要和内容哈希。
- 阶段（stage）：提案生命周期的离散状态，依次为 idle、research、design、review、commit、approved，审查失败时回到 design。
- 设计哈希（design hash）：设计正文的 SHA-256，用于把审查结论绑定到具体版本。
- 宿主适配器（host adapter）：把某个智能体的原生 hook 输入输出转换为统一事件与统一决策的代码层。
- 触发（trigger）：用户提示或文件写入目标表明当前任务属于方案设计，从而激活门禁。

## Forbidden claims

- 不得声称门禁能够验证研究内容的真实性与科学正确性。
- 不得声称门禁能够阻止恶意智能体伪造证据。
- 不得声称已经覆盖所有宿主版本与所有工具名称。
- 不得声称审查结论等同于同行评审或基金评审结论。
- 不得把 idea-review 的综合元评审描述为打分或录用决定，它本身不给出通过或不通过。

## Unresolved claims

- Codex 官方 hook 文档当前返回 403，事件全集只能依据本机配置、插件缓存与 DSH 桥接包推断。
- Codex 的 Skill 工具名称与输入字段尚未从官方文档确认，技能调用证据需要同时支持工具名匹配与技能文件读取匹配。
- DSH 的 profile 热加载行为尚未验证；安装后可能要求重启 DSH。
- Claude Code 的 `Stop` 事件能否在已经产生最终回答后可靠阻断，需要在安装后实测。
