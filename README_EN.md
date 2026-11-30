<div align="center">
  <img src="assets/proposal-guard-banner.png" alt="Proposal Guard: a cross-host gate for design proposals" width="100%" />
</div>


# Proposal Guard

Proposal Guard coordinates local proposal reviews across Claude Code, Codex and DeepSeek Harness (DSH). It binds research, claims, evidence, reviews, the verdict and the Git index to a proposal version. See the [workflow and CLI reference](docs/workflow.md) for field names and recovery steps.

## Install

Node.js 22 or later and Git are required. Build from the Proposal Guard source checkout.

```sh
npm ci
npm run build
node dist/cli.js install --host claude
```

For project installation, call the built CLI by absolute path from the target project.

| Host | Global installation | Project installation |
| --- | --- | --- |
| Claude Code | `~/.claude/settings.json` | `--project` writes `.claude/settings.json` |
| Codex | Local marketplace under `$CODEX_HOME/proposal-guard`, defaulting to `~/.codex/proposal-guard` | `--project` writes `.codex/hooks.json` in a trusted project |
| DSH | Profile selected by `--profile`, `DSH_PROFILE`, then `desktop` | DSH installation remains profile-scoped |

Review and trust Codex hooks in `/hooks` or the desktop settings. `--no-register` skips the global Codex marketplace registration. Restart DSH to load the plugin. The installer preserves existing DSH dependencies or modules with the same name and reports when it skips wiring.

Run `uninstall` with the same host, project and profile flags. The installer records its own changes and keeps backups. Uninstallation only reverts unchanged entries that the installer owns. Legacy global registrations without ownership records require manual inspection.

## Quick start

1. Run `doctor --host <host> --probe`. Attempt the indicated write using the real host's file-editing tool, then run `doctor --host <host> --confirm <nonce>` after you see it denied.
2. Run `start`. Capture and read source material using `evidence fetch`, `evidence import` and `evidence read`. Compare three sources in `.proposal-guard/research.json`, then run `advance --to design`.
3. Write `.proposal-guard/designs/design.yaml` and run `review`. Have two reviewers add their records for the frozen version in the returned review directory.
4. Stage the intended files. Run `verdict --status limited` or `verdict --status approved`, then `verify --final` and a standalone `git commit -m "…"`.
5. Follow the CLI instructions to re-review and reconcile changes to the design, reviews, evidence, worktree or index.

[Workflow, commands and data formats](docs/workflow.md) · [Design and implementation status](docs/design.md) · [Changelog](CHANGELOG.md) · [Research archive](research/archive/)

## Limits

Coverage depends on which editing, Git and turn events the host sends to its hooks. Command aliases, other tools, external processes and manual commands have separate coverage. Codex maps internal confirmation requests to a block. DSH requests turn continuation through its host interface. Doctor results apply to the observed host, build and write path.

The ledger and the participants share a local permission boundary. Source reliability, reviewer independence and statistical calibration of the five axes require external evidence. Legacy state and verdict files remain readable as historical records. After upgrading, use `start` for a new proposal or the CLI's explicit recovery command for a blocked legacy proposal.

## Development

```sh
npm run check
npm run build
npm test
```

[中文](README.md) · [MIT](LICENSE)
