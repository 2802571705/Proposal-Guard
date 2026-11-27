# Proposal Guard

跨 Claude Code、Codex、DSH 的设计提案门禁。它把设计文本拆成主张、证据与五轴力度，检查主张是否超出证据，记录检索、读取、评审与裁决事件，并在审查失败时把派生工件标记为过期。

这是一个可运行的原型。它验证实现正确性与流程可行性，不声明统计效能；证据链的信任根与被治理进程在同一用户边界内，不能抵御该用户主动重写快照、账本与锚点。

## 能做什么

- 在 `SessionStart`、`UserPromptSubmit`、`PreToolUse`、`PostToolUse`、`Stop` 五个点拦截 Claude Code 与 Codex。
- 通过 DSH 插件在 `agent/session-start`、`agent/pre-step`、`tools/pre-execute`、`tools/post-execute`、`agent/turn-stopping` 拦截。
- 校验设计包：五轴力度、双人独立标注、引句偏移与上下文子串、快照与账本三方哈希、同一证据最多服务两个轴。
- 记录 JSONL 哈希链账本；`verify --final` 扫描工作区并与清单比对，发现未记录文件或哈希不一致。
- 生成 `approved`、`limited`、`revise`、`blocked` 四种裁决。

## 安装

```bash
npm install
npm run build
node dist/cli.js install --host claude
node dist/cli.js install --host codex
node dist/cli.js install --host dsh
```

`--host all` 一次写三个宿主。`--project` 写当前仓库的 `.claude/settings.json` 或 `.codex/hooks.json`，不写用户目录。

Claude Code 读取 `~/.claude/settings.json` 的 `hooks` 字段。Codex 读取 `~/.codex/hooks.json`，安装后需要在 Codex 中运行 `/hooks` 检查并信任；Codex 按定义哈希记录信任，改动 hook 命令后需要重新信任。

DSH 目前写入 `~/.dsh/proposal-guard/hooks.json`，并把插件文件复制到 `~/.dsh/proposal-guard/plugin`。DSH 不会自动扫描这个目录；需要在 profile 的 `dsh.profile.bundles` 中加入 `@proposal-assistant/dsh-gate`，并把插件目录链接到 profile 的 `node_modules/@proposal-assistant/dsh-gate`，重启后才会加载。安装器没有自动修改用户 profile，避免破坏已有装配。插件读取 `~/.dsh/proposal-guard/config.json` 中的 `hookPath`，也可以设置环境变量 `PROPOSAL_GUARD_HOOK` 覆盖。

卸载：

```bash
node dist/cli.js uninstall --host all
```

安装器只删除带 `proposal-guard` 或 `--host` 标记的条目，保留用户原有 hook。

## CLI

```bash
node dist/cli.js start --idea "设计一个跨宿主提案门禁"
node dist/cli.js status
node dist/cli.js review --design design.yaml
node dist/cli.js verdict --status approved --external true
node dist/cli.js verify --final
node dist/cli.js evidence read --file evidence/E1.txt
node dist/cli.js pause
node dist/cli.js resume
```

项目状态写入 `.proposal-guard/`：`state.json`、`ledger.jsonl`、`designs/`、`reviews/`、`verdicts/`、`evidence/`、`logs/`。

## 设计包

设计包是 YAML，至少包含：

```yaml
version: 1
sources:
  - source_id: S1
    url: https://example.org/paper
    snapshot_path: evidence/S1.txt
    snapshot_hash: "<sha256>"
claims:
  - claim_id: C1
    text: "Claude Code 在 PreToolUse 中返回 deny 会阻止工具执行。"
    load_bearing: true
    author_force: {relation: 1, modality: 2, scope: 1, temporality: 0, numeric: 0}
    annotations:
      - annotator: alice
        read_event_ids: [R1]
        force_by_axis: {relation: 1, modality: 2, scope: 1, temporality: 0, numeric: 0}
      - annotator: bob
        read_event_ids: [R2]
        force_by_axis: {relation: 1, modality: 2, scope: 1, temporality: 0, numeric: 0}
    evidence_by_axis:
      relation: [E1]
      modality: [E1]
      scope: [E1]
      temporality: [E1]
      numeric: [E1]
    axis_quotes:
      relation: {evidence_id: E1, quote: "deny", quote_start: 0, quote_end: 4}
    warrant_by_axis:
      relation: "来源直接描述该行为"
    falsifier: "若官方文档显示 deny 不阻止工具，则主张不成立"
evidence:
  - evidence_id: E1
    source_id: S1
    fetch_event_id: F1
    source_snapshot_path: evidence/S1.txt
    source_snapshot_hash: "<sha256>"
    context_window: "PreToolUse 返回 deny 时阻止工具执行。"
    context_hash: "<sha256>"
    labels:
      - read_event_id: R1
        annotator: alice
        force_by_axis: {relation: 1, modality: 2, scope: 1, temporality: 0, numeric: 0}
      - read_event_id: R2
        annotator: bob
        force_by_axis: {relation: 1, modality: 2, scope: 1, temporality: 0, numeric: 0}
```

`relation`、`modality`、`scope`、`temporality`、`numeric` 各取 0–3。两名标注者的同轴差值超过 1 级，或任一标注者超出证据上限 2 级，判硬违规；只有一名超出 1 级判软违规，返回 `ask`。

## 开发

```bash
npm run build
npm test
```

测试覆盖设计包校验、引句子串、同一证据轴数、账本改写、状态机、触发词与 Claude 拒绝输出。

## 限制

- 账本、快照与锚点在同一用户可写目录内。HMAC 只能发现不一致，不能证明未被重写。
- hook 只看见被宿主中介的工具事件。shell 重定向、`python -c`、MCP 文件系统工具、子智能体独立会话、IDE 保存与 symlink 可能绕过，只能靠最终对账与 `unobserved` 标记发现。
- 二宿主与 DSH 的事件语义不完全等价；未验证的宿主在裁决中写 `limited`。
- 两份评审来自同一模型家族时报告写 `same_family`，不声称独立。
- P0/P1/P2 是后续验证计划，本次没有执行，不报告统计效能。

## 目录

- `src/core/`：事件归一、设计包校验、账本、状态机、门禁决策。
- `src/adapters/`：Claude/Codex 输出映射。
- `src/install/`：三宿主安装与卸载。
- `src/tests/`：单元测试。
- `docs/design.md`：设计与评审记录。
- `docs/review-outcome.md`：idea-review 的裁决与限制。
