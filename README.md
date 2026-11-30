<div align="center">
  <img src="assets/proposal-guard-banner.png" alt="Proposal Guard：跨宿主事件的提案门禁" width="100%" />
</div>


# Proposal Guard

Proposal Guard 为 Claude Code、Codex 和 DeepSeek Harness（DSH）提供本地提案流程。它把现有方案调研、设计主张、证据、评审、裁决与 Git 暂存区绑定到同一个提案版本。详细格式和失败处理见[工作流与 CLI](docs/workflow.md)。

## 安装

需要 Node.js 22 或更新版本，以及 Git。在 Proposal Guard 源码目录中构建。

```sh
npm ci
npm run build
node dist/cli.js install --host claude
```

在目标项目中运行项目级安装时，通过绝对路径调用已构建的 CLI。

| 宿主 | 全局安装 | 项目级安装 |
| --- | --- | --- |
| Claude Code | `~/.claude/settings.json` | `--project` 写入 `.claude/settings.json` |
| Codex | `$CODEX_HOME/proposal-guard`，默认 `~/.codex/proposal-guard`，通过本地 marketplace 注册 | `--project` 写入受信任项目的 `.codex/hooks.json` |
| DSH | 当前 profile，选择顺序为 `--profile`、`DSH_PROFILE`、`desktop` | DSH 始终按 profile 安装 |

Codex 在 CLI 的 `/hooks` 或桌面设置中审阅并信任 Hook。`--no-register` 仅跳过全局 Codex marketplace 注册。DSH 重启后装配插件。遇到现有同名 DSH 依赖或模块时，安装器保留原内容并报告跳过的接线。

卸载使用相同的 `--host`、`--project` 和 `--profile` 参数。安装器记录自己添加的配置并保留原始备份。卸载只撤销归属明确且未被修改的项目。旧版未记录归属的全局插件需要人工核对。

## 快速开始

1. 在实际宿主会话中完成 `doctor --host <宿主> --probe` 和 `doctor --host <宿主> --confirm <nonce>` 写入挑战。
2. 运行 `start` 创建提案。用 `evidence fetch`、`evidence import` 和 `evidence read` 保存并交付原文，在 `.proposal-guard/research.json` 比较三个来源。运行 `advance --to design`。
3. 将设计写入 `.proposal-guard/designs/design.yaml`。运行 `review`，请两名评审者针对输出目录中的冻结版本各写一份评审记录。
4. 暂存计划提交的文件，运行 `verdict --status limited` 或 `verdict --status approved`。通过后运行 `verify --final`，再执行独立的 `git commit -m "…"`。
5. 如果设计、评审、证据、工作树或暂存区变更，按 CLI 提示重新评审和对账。

[工作流、命令和数据格式](docs/workflow.md) · [目标设计与实现状态](docs/design.md) · [版本记录](CHANGELOG.md) · [历史研究材料](research/archive/)

## 限制

门禁覆盖宿主交付给 Hook 的文件编辑、Git 命令和结束轮次事件。其他工具链、命令别名、外部进程和人工命令的覆盖取决于宿主。Codex 将内部人工确认请求映射为阻断。DSH 的结束轮次通过宿主续行接口处理。Doctor 的结果只覆盖所探测的宿主、构建和写入路径。

本地账本与参与者处在同一权限边界。来源可靠性、评审者实际独立性和五轴尺度的统计校准需要外部证据。旧版状态和裁决保留供查阅。升级后使用 `start` 创建新提案，或用 CLI 提示的显式恢复命令处理旧版阻塞状态。

## 开发

```sh
npm run check
npm run build
npm test
```

[English](README_EN.md) · [MIT](LICENSE)
