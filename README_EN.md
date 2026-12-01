<div align="center">
  <img src="assets/proposal-guard-banner.png" alt="Proposal Guard: a cross-host gate for design proposals" width="100%" />
</div>


# Proposal Guard

Proposal Guard connects design decisions to research evidence and independent review. A design verdict identifies the reviewed proposal. Implementation proposals can separately reconcile the staged Git tree and the actual commit.

## Install

Node.js 22 or later is required. Git is needed for implementation delivery. Build the source checkout:

```sh
npm ci
npm run build
node dist/cli.js install --host claude
```

For project installation, run the built CLI by absolute path from the target project. In Codex, trust the project and review the new hooks through `/hooks`.

| Host | Global | Project |
| --- | --- | --- |
| Claude Code | Claude user settings | `.claude/settings.json` at the worktree root |
| Codex | Local marketplace and plugin | `.codex/hooks.json` at the worktree root |
| DeepSeek Harness | Profile selected by `--profile`, `DSH_PROFILE`, then `desktop` | Project installation skips the DSH user profile |

Uninstall with the same host and scope flags. The installer keeps configurations whose ownership is unknown or whose user changes would be lost. The result distinguishes written configuration, registration and hook trust.

## Use

1. Run `start --kind design` for a design or `--kind implementation` for implementation. In a host session, send `proposal-guard: start design` or `proposal-guard: attach <id>` to opt the current turn into the workflow.
2. Choose research depth based on the uncertainties and record material at the returned path. Each research gap must cite evidence, closest work, and check queries. Write the design pack, run `review`, and give reviewers the frozen directory and review instructions.
3. Use `verdict` to record the design decision. For implementation, stage the intended code after implementing, run `verify --final`, then reconcile the actual commit receipt.
4. Use `review-report` to export original materials, assessments and dispositions as JSON. Use `archive` for a completed or cancelled proposal.

Ordinary turns and unrelated commits follow the host's normal flow. Design approval, Git delivery and observed host enforcement have separate results. If the DSH plugin cannot read its configuration or start its hook process, it records a diagnostic and lets the current call proceed, so that tool call is not checked by the gate. The five axes support diagnosis. Source quality, actual reviewer isolation and statistical calibration require external evidence.

[Workflow and CLI](docs/workflow.md) · [Agent Skill](skills/proposal-guard/SKILL.md) · [Changelog](CHANGELOG.md) · [Design status](docs/design.md) · [中文](README.md) · [MIT](LICENSE)
