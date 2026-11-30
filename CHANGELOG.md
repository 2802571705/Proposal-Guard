# 更新记录 / Changelog

## 0.2.0

- 研究准入要求三份不同来源的比较，证据抓取、导入、全文读取和设计标注绑定到当前提案。
- 裁决绑定冻结的设计、研究、证据和有效评审。提交前核对 Git HEAD、工作树、暂存树及账本中的最终对账凭证。
- Codex 使用原生阻断输出，识别多文件补丁。DSH 接入启动、提示与续行。Doctor 通过现场写入挑战登记宿主。
- 账本以摘要记录新事件并串行追加。新提案清理旧审批关联，连续三次评审失败进入阻塞。
- 项目级 Codex 安装使用 `.codex/hooks.json`。安装保留原有配置，卸载只移除归属明确的改动。
- 历史研究材料集中在 `research/archive/`。新版命令和数据格式见[工作流与 CLI](docs/workflow.md)。

Existing 0.1.0 approvals are historical. Start a new proposal to generate version-bound reviews and a final receipt. Statistical calibration and independent identity attestation remain open.
