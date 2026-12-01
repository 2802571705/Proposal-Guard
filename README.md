<div align="center">
  <img src="assets/proposal-guard-banner.png" alt="Proposal Guard：跨宿主事件的提案门禁" width="100%" />
</div>


# Proposal Guard

Proposal Guard 用研究证据和独立评审支持设计决策。设计裁决记录获准的提案版本。需要交付代码时，再核对 Git 暂存树和实际提交。

## 安装

需要 Node.js 22 或更新版本。Git 只用于实施提案的交付核对。在源码目录运行：

```sh
npm ci
npm run build
node dist/cli.js install --host claude
```

项目级安装可在目标项目中用已构建 CLI 的绝对路径运行。Codex 需要在受信任的工作区使用 `/hooks` 审阅并信任新 Hook。

| 宿主 | 全局 | 项目级 |
| --- | --- | --- |
| Claude Code | Claude 用户设置 | 仓库根目录的 `.claude/settings.json` |
| Codex | 本地 marketplace 和插件 | 仓库根目录的 `.codex/hooks.json` |
| DeepSeek Harness | 由 `--profile`、`DSH_PROFILE` 或 `desktop` 选择 | 项目级安装跳过 DSH 用户 profile |

卸载使用安装时的范围和宿主参数。归属不明或已被修改的配置会保留。安装响应分开报告配置、插件注册及待信任状态。

## 使用

1. 运行 `start --kind design` 创建纯设计提案，或用 `--kind implementation` 创建实施提案。在宿主中可以发送 `proposal-guard: start design` 或 `proposal-guard: attach <id>`，把当前轮次明确纳入流程。
2. 按关键不确定性选择调研深度，在返回路径记录研究材料。研究空白要逐条引用证据、最近似工作和补查检索式。写设计包并运行 `review`。评审者使用冻结目录中的材料和评审说明。
3. 用 `verdict` 记录设计裁决。纯设计到此完成。实施提案在实现后暂存文件，运行 `verify --final`，再从实际 Git 提交收取并核对提交凭证。
4. 用 `review-report` 导出含原始材料、评审意见和处置的 JSON。对已取消或完成的提案可运行 `archive`。

普通会话和普通提交保持原工作流。设计裁决、Git 交付和宿主探针分别报告。Doctor 只验证实际观察到的宿主写入路径。DSH 插件的配置或 Hook 进程不可用时会记录诊断并放行当前调用，该次工具调用不受门禁检查。五轴用于识别主张扩张风险，来源可靠性、评审者信息隔离和统计校准需要外部证据。

[工作流与 CLI](docs/workflow.md) · [Agent Skill](skills/proposal-guard/SKILL.md) · [更新记录](CHANGELOG.md) · [目标设计与实现状态](docs/design.md) · [English](README_EN.md) · [MIT](LICENSE)
