<div align="center">
  <img src="assets/proposal-guard-banner.png" alt="Proposal Guard：跨宿主事件的提案门禁" width="100%" />
</div>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f6f4e.svg" alt="License" /></a>
  <a href="#模型一键安装"><img src="https://img.shields.io/badge/install-Claude%20Code%20%7C%20Codex%20%7C%20DSH-3f7d5a.svg" alt="Install" /></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/node-%E2%89%A522-339933.svg" alt="Node" /></a>
  <a href="README_EN.md"><img src="https://img.shields.io/badge/language-%E4%B8%AD%E6%96%87%20%7C%20English-2f6f4e.svg" alt="Language" /></a>
</p>

<p align="center">
  <a href="#模型一键安装">一键安装</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#能做什么">能做什么</a> ·
  <a href="#命令行">命令行</a> ·
  <a href="#设计包">设计包</a> ·
  <a href="#限制">限制</a> ·
  <a href="README_EN.md">English</a>
</p>

<p align="center"><strong>设计方案之前先检索，主张不得超出证据。未通过门禁，提交不会放行。</strong></p>

## 模型一键安装

把下面整段提示词交给 Claude Code、Codex 或任何能执行命令的智能体。它会检查运行环境、克隆仓库、构建、安装宿主钩子并运行自检；写入用户配置文件之前先展示将要新增的条目，等你确认。

```text
你要在本机安装 Proposal Guard。它是一个设计提案门禁：当用户提出「设计方案」「研究计划」「开题报告」等请求时，它要求先检索现有开源方案，再把设计整理成带证据的设计包，由两名独立评审检查主张是否超出证据。

仓库地址：https://github.com/2802571705/Proposal-Guard

按顺序执行。任何一步失败就停下，把完整错误贴给我，不要跳过，也不要自行猜测修复。

1. 运行 node --version，确认主版本不低于 22。低于 22 时停止，告诉我需要 Node 22 或更高版本。
2. 选定安装目录，默认 ~/tools/Proposal-Guard。目录已存在时先运行 git -C <目录> status --short；有未提交改动就停止并询问我，不要覆盖。
3. 运行 git clone https://github.com/2802571705/Proposal-Guard.git <目录>，然后进入目录执行 npm install 与 npm run build。
4. 询问我要接入哪些宿主：claude、codex、dsh 或 all。读取对应的目标配置文件（~/.claude/settings.json、~/.codex/proposal-guard/ 或 ~/.dsh/proposal-guard/ 与当前 profile），把将要新增的钩子条目贴给我，等我确认后再运行 node dist/cli.js install --host <选择>。
5. 运行 node dist/cli.js doctor --host <选择>，逐项报告结果。capability_verified 说明钩子命令能够执行，blocking_verified 说明探针写入确实被拒绝。
6. 把安装结果告诉我，并列出我还需要手动完成的步骤：
   - Codex：在 Codex 中运行 /hooks，检查并信任新增条目。
   - DSH：重启 DSH，让 profile 的 bundles 装配插件。
   - Claude Code：新开会话后生效。
7. 最后给出卸载命令 node dist/cli.js uninstall --host <选择>。

约束：
- 不要修改与 Proposal Guard 无关的全局 git 配置、shell 配置或宿主配置。
- 不要提交、推送或改写 git 历史，不要回滚任何文件。
- 不要安装全局 npm 包，不要使用 sudo。
- 遇到权限错误、网络错误或构建错误就停止并报告，不要用替代方案绕过。
```

## 目录

- [项目定位](#项目定位)
- [手动安装](#手动安装)
- [快速开始](#快速开始)
- [能做什么](#能做什么)
- [工作方式](#工作方式)
- [命令行](#命令行)
- [设计包](#设计包)
- [限制](#限制)
- [目录结构](#目录结构)
- [开发](#开发)
- [许可协议](#许可协议)

## 项目定位

Proposal Guard 是一个跨宿主的设计提案门禁，服务 Claude Code、Codex 与 DSH。它在智能体准备写设计方案时介入，要求先联网检索现有开源模型、框架与产品，把可复用的部分写进方案；随后把方案整理成结构化设计包，用主张（claim）、证据（evidence）与担保（warrant）描述每一条关键判断，并按关系、模态、范围、时效、数值五个维度标注力度。两名独立标注者与两名冷会话评审检查主张是否超出证据允许的边界。裁决为 `approved` 或 `limited` 时提交放行，其他裁决退回设计阶段。

项目当前处于原型阶段。测试覆盖安装与卸载、校验器拒绝坏例、账本发现非同步改写、状态机推进与裁决写入磁盘。证据链的信任根与被治理进程处于同一用户边界，无法抵御该用户主动重写快照、账本与锚点。

## 手动安装

要求 Node 22 或更高版本。

```bash
git clone https://github.com/2802571705/Proposal-Guard.git
cd Proposal-Guard
npm install
npm run build
node dist/cli.js install --host all
```

| 宿主 | `--host` 取值 | 写入位置 | 安装后还需要做什么 |
| --- | --- | --- | --- |
| Claude Code | `claude` | `~/.claude/settings.json` | 新开会话后生效 |
| Codex | `codex` | `~/.codex/proposal-guard/`（插件包与本地 marketplace） | 安装器自动注册插件；首次运行在 `/hooks` 中确认信任 |
| DSH | `dsh` | `~/.dsh/proposal-guard/` 与当前 profile | 安装器自动接线；重启 DSH 后加载 |

`--host all` 一次写入三个宿主。`--project` 只写当前仓库的 `.claude/settings.json`，适合在单个项目里试用。安装器只增删带标记的条目，保留你原有的钩子。

Codex 按钩子定义的哈希记录信任状态。改动钩子命令、参数或路径之后，需要重新运行 `/hooks` 信任一次。安装器把插件写到 `~/.codex/proposal-guard`（`.codex-plugin/plugin.json`、`hooks/codex-hooks.json`、`.claude-plugin/marketplace.json`），再调用 `codex plugin marketplace add` 与 `codex plugin add proposal-guard@proposal-guard` 完成注册；没有 codex 命令时只落盘文件，并在输出里给出提示。`--no-register` 跳过注册，`--project` 场景不注册。

DSH 的安装由安装器一次完成：写入 `~/.dsh/proposal-guard/hooks.json` 与 `config.json`，把适配插件复制到 `~/.dsh/proposal-guard/plugin`，再向当前 profile（`--profile`，缺省读 `DSH_PROFILE`，最后回退到 `desktop`）的 `package.json` 写入 `"@proposal-assistant/dsh-gate": "link:…"` 依赖、把包名加入 `dsh.profile.bundles`、在 `node_modules` 下建立 junction，重启 DSH 后由 bundles 装配。插件读取 `config.json` 中的 `hookPath`，也可以用环境变量 `PROPOSAL_GUARD_HOOK` 覆盖。适配插件注册 `tools/pre-execute`、`tools/post-execute`、`agent/turn-stopping` 三个事件。

卸载：

```bash
node dist/cli.js uninstall --host all
```

Claude Code 只删除命令中包含 `--host claude` 的条目。Codex 调用 `codex plugin remove` 与 `codex plugin marketplace remove`，并删除 `~/.codex/proposal-guard`。DSH 删除 `~/.dsh/proposal-guard` 整个目录，并从 profile 的依赖、bundles 与 `node_modules` 中移除插件。

## 快速开始

安装完成后新开一个宿主会话，直接提出设计类请求，例如：

> 设计方案：为命令行工具增加插件加载能力。

请求命中触发词后，门禁把阶段推进到 `research`，并注入检索要求。接下来的流程：

1. **research**：联网检索现有方案。查到资料后运行 `node dist/cli.js evidence read --fetch-id <抓取事件>`，记录读取事件与快照哈希。
2. **design**：写 `.proposal-guard/design.yaml`，运行 `node dist/cli.js review --design .proposal-guard/design.yaml` 校验。运行后阶段进入 `audit`；校验失败时退出码为 1。
3. **review**：把设计包交给两个独立冷会话评审，各自把评审 JSON 写入 `.proposal-guard/reviews/<设计哈希>/`。
4. **verdict**：运行 `node dist/cli.js verdict --status approved`。设计包校验通过且评审记录不少于两份时，裁决生效；否则裁决为 `revise`，阶段回到 `design`。

没有命中触发词时，可以手动运行 `node dist/cli.js start`，再运行 `node dist/cli.js status` 查看阶段。

## 能做什么

- **跨宿主拦截**：为 Claude Code 与 Codex 注册 `SessionStart`、`UserPromptSubmit`、`PreToolUse`、`PostToolUse`、`Stop` 五类钩子；为 DSH 注册 `tools/pre-execute`、`tools/post-execute`、`agent/turn-stopping` 三个事件。
- **触发识别**：识别「设计方案」「方案设计」「设计一个」「研究方案」「研究计划」「开题报告」，以及 research proposal、design proposal、proposal design、design a hook、architecture design、system design 等英文表达。
- **设计包校验**：检查顶层结构、证据快照哈希、上下文哈希、引句偏移、引句是否为上下文子串、一条证据服务的维度数量、两名标注者是否独立。
- **核心改动约束**：设计包必须声明 `review_contract.core_only: true`；方案只保留完成目标所需的核心改动，不引入防御性测试、冒烟测试或额外门禁。
- **力度校准**：按关系、模态、范围、时效、数值五个维度比较主张力度与证据上限；两名标注者同时超出上限，或一人超出至少两级，判定为硬违规。
- **裁决与推进**：生成 `approved`、`limited`、`revise`、`blocked` 四种裁决；`approved` 与 `limited` 之外的裁决回到设计阶段。
- **证据账本**：把检索、抓取、读取、评审与裁决事件写入 JSONL 哈希链；`verify` 重新计算工作区文件哈希，与账本校验结果一起写入 `verification.json`，账本被改写时退出码为 1。
- **审计追踪**：`status` 汇总当前阶段、账本校验结果、账本链头、设计包哈希与宿主探测结果。

## 工作方式

1. **拦截**：`SessionStart` 注入门禁指令；`UserPromptSubmit` 命中触发词后把阶段推进到 `research`；`PreToolUse` 在写入设计文件时检查宿主探测结果与当前阶段；`Stop` 在 `research`、`audit`、`review` 阶段阻止结束回合。
2. **检索**：设计之前必须检索现有开源方案，把来源写入 `sources`。抓取到的原文保存为快照，读取事件与快照哈希写入账本。
3. **结构化**：把设计写成 `.proposal-guard/design.yaml`，每条主张绑定证据、引句、担保与可证伪条件。
4. **校验**：`review` 校验设计包，把结果写入 `reviews/<设计哈希>/design.json`；校验失败时退出码为 1。
5. **评审**：两个独立冷会话分别评审，评审记录同样放在 `reviews/<设计哈希>/` 下。
6. **裁决**：`verdict` 检查设计包校验结果、评审记录数量与设计正文是否存在，把裁决写入 `verdicts/<设计哈希>.json`，并推进阶段。
7. **对账**：`verify` 重新计算工作区文件哈希，与账本链头一起写入 `verification.json`。

阶段顺序为 `idle → research → design → audit → review → commit → approved / limited`。`blocked` 是独立状态。`review` 自动把 `design` 推进到 `audit`，`verdict` 自动把 `audit` 推进到 `review`。

## 命令行

| 命令 | 作用 |
| --- | --- |
| `install --host <claude\|codex\|dsh\|all>` | 写入宿主钩子与插件，注册 Codex 插件、接线 DSH profile；配合 `--project` 写入当前仓库 |
| `uninstall --host <claude\|codex\|dsh\|all>` | 删除钩子条目与插件，注销 Codex marketplace、断开 DSH profile |
| `doctor --host <claude\|codex\|dsh>` | 每个宿主发一次能力探针与一次真实阻断探针，写入 `hook_verified` 与 `blocking_verified` |
| `start` | 把阶段从 `idle` 推进到 `research` |
| `status` | 显示阶段、账本校验结果、设计包哈希与宿主探测结果 |
| `advance --to <阶段>` | 手动推进阶段 |
| `review --design <文件>` | 校验设计包，写入评审记录 |
| `verdict --status <裁决> [--external-family]` | 写入裁决并推进阶段 |
| `verify` | 重新计算工作区文件哈希，并校验账本哈希链 |
| `evidence read --fetch-id <编号>` | 记录读取事件与快照哈希 |
| `pause` / `resume` | 暂停与恢复门禁 |
| `reset --reason <原因>` | 清空状态并记录原因 |

`--status` 为期望裁决。设计包校验未通过或评审记录不足两份时，实际写入的裁决为 `revise`。`--external-family` 标记本次评审使用了外部模型家族。

## 设计包

设计包是 `.proposal-guard/design.yaml`，由以下字段组成：

| 字段 | 内容 |
| --- | --- |
| `design` | 标题、版本、问题、方法、范围、非目标 |
| `sources` | 检索到的来源，每条包含 `id` 与 `url` |
| `evidence` | 证据条目，包含抓取事件编号、快照路径、快照哈希、上下文窗口、上下文哈希与两条标签 |
| `claims` | 主张条目，包含正文、作者、作者力度、两条标注、逐维度证据、逐维度引句、逐维度担保、可证伪条件与依赖关系 |
| `artifacts` | 设计产出的文件记录 |
| `review_contract` | 评审要求：两份独立评审，并声明 `core_only: true` |

校验规则：

- 每条证据恰好两条标签，两名标注者不同。
- 每条主张恰好两条标注，标注者不能是主张作者本人；每条标注引用两个读取事件。
- 五个维度都要给出引句。引句必须是 `context_window` 的精确子串，`quote_start` 与 `quote_end` 对应原文位置。
- 一条证据最多服务两个维度。
- 两名标注者同时超出证据上限，或一人超出至少两级，判定为硬违规；一人超出上限但幅度为一级，或两人力度相差至少两级，判定为软违规。
- 硬违规或结构问题存在时，设计包校验不通过。
- `review_contract` 必须声明 `core_only: true`；方案只保留核心改动，不引入防御性测试、冒烟测试或额外门禁。

完整可运行的设计包样例见 `src/tests/core.test.ts` 中的 `makeFixture`。

## 限制

- 证据链的信任根与被治理进程处于同一用户边界。同一用户主动重写快照、账本与锚点时，门禁无法发现。
- 设计包校验只检查形式约束与引句一致性，不判断证据本身是否可靠，也不判断方案在工程上是否可行。
- 力度评分来自标注者的判断。项目没有校准数据，不声明评分的一致性、效度或统计效能。
- `doctor` 的 `capability_verified` 只证明钩子命令能够执行；`blocking_verified` 由隔离探针工程里的一次设计写入核对得出，只覆盖该写入路径与当前阶段，不证明宿主一定加载了钩子。
- 钩子只看见被宿主中介的工具事件。shell 重定向、`python -c`、MCP 文件系统工具、子智能体独立会话、IDE 保存与符号链接都可能绕过门禁。
- DSH 适配插件只接入三个事件，`agent/session-start` 与 `agent/pre-step` 还没有注册。DSH 的事件语义与两个原生宿主不完全等价，跨宿主结论需要分别验证。
- 触发词是固定列表，不在列表内的设计请求不会自动进入门禁。

## 目录结构

- `assets/`：介绍图。
- `docs/`：设计与评审记录。
- `hosts/dsh/`：DSH 适配插件。
- `src/adapters/`：宿主事件转换与输出格式。
- `src/core/`：设计包校验、账本、状态机、触发识别、门禁决策。
- `src/install/`：三个宿主与项目级安装。
- `src/tests/`：测试。
- `src/cli.ts`：命令行入口。
- `src/hook.ts`：钩子入口。
- `idea-review-runs/`：立项前的检索与评审记录。

## 开发

```bash
npm install
npm run build
npm test
```

`npm run build` 编译到 `dist/`。`npm test` 运行 `src/tests` 下的测试，覆盖设计包校验、账本、状态机、触发识别与钩子输出。

## 许可协议

MIT License，见 [LICENSE](LICENSE)。
