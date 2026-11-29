<div align="center">
  <img src="assets/proposal-guard-banner.png" alt="Proposal Guard: a cross-host gate for design proposals" width="100%" />
</div>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f6f4e.svg" alt="License" /></a>
  <a href="#model-one-click-install"><img src="https://img.shields.io/badge/install-Claude%20Code%20%7C%20Codex%20%7C%20DSH-3f7d5a.svg" alt="Install" /></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/node-%E2%89%A522-339933.svg" alt="Node" /></a>
  <a href="README.md"><img src="https://img.shields.io/badge/language-English%20%7C%20%E4%B8%AD%E6%96%87-2f6f4e.svg" alt="Language" /></a>
</p>

<p align="center">
  <a href="#model-one-click-install">One-click install</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#what-it-does">What it does</a> ·
  <a href="#command-line">Command line</a> ·
  <a href="#design-pack">Design pack</a> ·
  <a href="#limitations">Limitations</a> ·
  <a href="README.md">中文</a>
</p>

<p align="center"><strong>Search before you design. Claims may not exceed the evidence. Nothing ships without a verdict.</strong></p>

## Model one-click install

Hand the whole prompt below to Claude Code, Codex, or any agent that can run commands. It checks the runtime, clones the repository, builds it, installs the host hooks, and runs a self-check. It shows the entries it is about to add to your user configuration and waits for your confirmation before writing.

```text
You are installing Proposal Guard on this machine. Proposal Guard is a gate for design proposals: when the user asks for a design proposal, research plan, or similar work, it requires a live search for existing open-source options, then a structured design pack whose claims are checked against evidence by two independent reviewers.

Repository: https://github.com/2802571705/Proposal-Guard

Follow these steps in order. If any step fails, stop and paste the full error to me. Do not skip steps and do not invent a fix.

1. Run node --version and confirm the major version is 22 or higher. If it is lower, stop and tell me that Node 22 or newer is required.
2. Pick an install directory, defaulting to ~/tools/Proposal-Guard. If it already exists, run git -C <dir> status --short first. If there are uncommitted changes, stop and ask me; do not overwrite.
3. Run git clone https://github.com/2802571705/Proposal-Guard.git <dir>, then enter the directory and run npm install and npm run build.
4. Ask which hosts I want: claude, codex, dsh, or all. Read the matching target file (~/.claude/settings.json, ~/.codex/hooks.json, or ~/.dsh/proposal-guard/), show me the hook entries that will be added, and wait for my confirmation before running node dist/cli.js install --host <choice>.
5. Run node dist/cli.js doctor --host <choice> and report every check. capability_verified only means the hook command can execute; it does not mean the host has loaded the hook.
6. Report the result and list the steps I still need to take:
   - Codex: run /hooks in Codex, review and trust the new entries.
   - DSH: add @proposal-assistant/dsh-gate to dsh.profile.bundles in my profile, link the plugin directory into the profile's node_modules/@proposal-assistant/dsh-gate, then restart DSH.
   - Claude Code: open a new session.
7. Give me the uninstall command: node dist/cli.js uninstall --host <choice>.

Constraints:
- Do not change global git config, shell config, or host config unrelated to Proposal Guard.
- Do not commit, push, rewrite git history, or roll back any file.
- Do not install global npm packages and do not use sudo.
- On permission, network, or build errors, stop and report. Do not work around them with an alternative approach.
```

## Contents

- [What it is](#what-it-is)
- [Manual installation](#manual-installation)
- [Quick start](#quick-start)
- [What it does](#what-it-does)
- [How it works](#how-it-works)
- [Command line](#command-line)
- [Design pack](#design-pack)
- [Limitations](#limitations)
- [Repository layout](#repository-layout)
- [Development](#development)
- [License](#license)

## What it is

Proposal Guard is a cross-host gate for design proposals, serving Claude Code, Codex, and DSH. It steps in when an agent is about to write a design proposal and requires a live search for existing open-source models, frameworks, and products, so reusable parts can be folded into the design. The design is then written as a structured pack: every key claim carries evidence, a warrant, and a force rating on five dimensions (relation, modality, scope, temporality, numeric). Two independent annotators and two cold-session reviewers check whether claims stay within the evidence ceiling. A verdict of `approved` or `limited` lets the work proceed; any other verdict sends it back to design.

The project is a working prototype. Tests cover installation and removal, validator rejection of bad packs, ledger detection of unsynchronized rewrites, state transitions, and verdict persistence. The trust root of the evidence chain sits inside the same user boundary as the governed process, so it cannot resist that user rewriting snapshots, the ledger, or the anchor.

## Manual installation

Node 22 or newer is required.

```bash
git clone https://github.com/2802571705/Proposal-Guard.git
cd Proposal-Guard
npm install
npm run build
node dist/cli.js install --host all
```

| Host | `--host` value | Writes to | Manual step after install |
| --- | --- | --- | --- |
| Claude Code | `claude` | `~/.claude/settings.json` | Takes effect in a new session |
| Codex | `codex` | `~/.codex/hooks.json` | Run `/hooks` in Codex, review and trust the new entries |
| DSH | `dsh` | `~/.dsh/proposal-guard/` | Add the plugin to the profile bundles, link it, restart DSH |

`--host all` writes all three hosts in one pass. `--project` writes only the current repository's `.claude/settings.json` or `.codex/hooks.json`, which is useful for trying the gate in a single project. The installer adds and removes only tagged entries and keeps your existing hooks.

Codex records trust by the hash of each hook definition. After you change a hook command, its arguments, or its path, run `/hooks` again and trust the new definition.

DSH takes two steps. The installer writes `~/.dsh/proposal-guard/hooks.json` and `config.json` and copies the adapter plugin to `~/.dsh/proposal-guard/plugin`. DSH does not scan that directory: add `@proposal-assistant/dsh-gate` to `dsh.profile.bundles` in your profile, link the plugin directory into the profile's `node_modules/@proposal-assistant/dsh-gate`, and restart. The installer leaves your profile untouched so it cannot break an existing setup. The plugin reads `hookPath` from `config.json`; the `PROPOSAL_GUARD_HOOK` environment variable overrides it. The adapter currently registers `tools/pre-execute`, `tools/post-execute`, and `agent/turn-stopping`.

Uninstall:

```bash
node dist/cli.js uninstall --host all
```

Claude Code and Codex lose only entries whose command contains `--host <host>`. DSH loses the whole `~/.dsh/proposal-guard` directory.

## Quick start

Open a new host session after installation and ask for design work, for example:

> Design proposal: add plugin loading to the command-line tool.

When the request matches a trigger, the gate moves the stage to `research` and injects the search requirement. The flow from there:

1. **research**: search for existing options. Once you have a source, run `node dist/cli.js evidence read --fetch-id <fetch-event>` to record the read event and snapshot hash.
2. **design**: write `.proposal-guard/design.yaml` and run `node dist/cli.js review --design .proposal-guard/design.yaml`. The stage moves to `audit`; a failed validation exits with code 1.
3. **review**: hand the pack to two independent cold sessions; each writes its review JSON under `.proposal-guard/reviews/<design-hash>/`.
4. **verdict**: run `node dist/cli.js verdict --status approved`. The verdict stands only when the pack passes validation and at least two reviews exist; otherwise the recorded verdict is `revise` and the stage returns to `design`.

If the request does not match a trigger, run `node dist/cli.js start` manually and check the stage with `node dist/cli.js status`.

## What it does

- **Cross-host interception**: registers `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, and `Stop` for Claude Code and Codex; registers `tools/pre-execute`, `tools/post-execute`, and `agent/turn-stopping` for DSH.
- **Trigger detection**: matches design proposals, research plans, research proposals, and related phrasing in Chinese and English, including architecture design and system design.
- **Pack validation**: checks the top-level shape, evidence snapshot hash, context hash, quote offsets, whether each quote is a substring of its context window, how many dimensions one evidence item serves, and whether the two annotators are independent.
- **Core-only scope**: the pack must declare `review_contract.core_only: true`; proposals keep only the changes required by the goal and add no defensive tests, smoke tests, or extra gates.
- **Force calibration**: compares claim force against the evidence ceiling on relation, modality, scope, temporality, and numeric. Both annotators over the ceiling, or one annotator at least two levels over, is a hard violation.
- **Verdicts and transitions**: produces `approved`, `limited`, `revise`, or `blocked`. Any verdict other than `approved` or `limited` returns to design.
- **Evidence ledger**: appends search, fetch, read, review, and verdict events to a JSONL hash chain. `verify` recomputes workspace file hashes and writes them together with the ledger result to `verification.json`; a rewritten ledger exits with code 1.
- **Audit trail**: `status` reports the current stage, ledger result, ledger head, design hash, and host probe results.

## How it works

1. **Intercept**: `SessionStart` injects the gate instructions; `UserPromptSubmit` moves the stage to `research` when a trigger matches; `PreToolUse` checks the host probe result and current stage before a design file is written; `Stop` blocks the end of a turn during `research`, `audit`, and `review`.
2. **Search**: a live search for existing open-source options is mandatory before design. Sources go into `sources`; fetched text is stored as a snapshot, and the read event plus snapshot hash go into the ledger.
3. **Structure**: the design becomes `.proposal-guard/design.yaml`. Every claim binds evidence, quotes, a warrant, and a falsifier.
4. **Validate**: `review` validates the pack and writes `reviews/<design-hash>/design.json`; a failed validation exits with code 1.
5. **Review**: two independent cold sessions review the pack and write their records under the same `reviews/<design-hash>/` directory.
6. **Verdict**: `verdict` checks pack validation, the number of reviews, and the presence of the design file, writes `verdicts/<design-hash>.json`, and advances the stage.
7. **Reconcile**: `verify` recomputes workspace file hashes and writes them with the ledger head to `verification.json`.

The stage order is `idle → research → design → audit → review → commit → approved / limited`. `blocked` is a separate state. `review` moves `design` to `audit`; `verdict` moves `audit` to `review`.

## Command line

| Command | Purpose |
| --- | --- |
| `install --host <claude\|codex\|dsh\|all>` | Write host hooks; add `--project` to write into the current repository |
| `uninstall --host <claude\|codex\|dsh\|all>` | Remove hook entries; DSH removes the whole directory |
| `doctor --host <claude\|codex\|dsh>` | Probe whether the hook command executes and report each check |
| `start` | Move the stage from `idle` to `research` |
| `status` | Show the stage, ledger result, design hash, and host probe results |
| `advance --to <stage>` | Move the stage manually |
| `review --design <file>` | Validate a design pack and write the review record |
| `verdict --status <verdict> [--external-family]` | Write the verdict and advance the stage |
| `verify` | Recompute workspace file hashes and verify the ledger hash chain |
| `evidence read --fetch-id <id>` | Record a read event and snapshot hash |
| `pause` / `resume` | Pause or resume the gate |
| `reset --reason <reason>` | Clear the state and record the reason |

`--status` is the requested verdict. When pack validation fails or fewer than two reviews exist, the recorded verdict is `revise`. `--external-family` marks the review as using an external model family.

## Design pack

The design pack is `.proposal-guard/design.yaml` and contains these fields:

| Field | Content |
| --- | --- |
| `design` | Title, version, problem, method, scope, non-goals |
| `sources` | Retrieved sources, each with `id` and `url` |
| `evidence` | Evidence items with the fetch event id, snapshot path, snapshot hash, context window, context hash, and two labels |
| `claims` | Claims with text, author, author force, two annotations, per-dimension evidence, per-dimension quotes, per-dimension warrants, a falsifier, and dependencies |
| `artifacts` | Files produced by the design |
| `review_contract` | Review requirements: two independent reviews and `core_only: true` |

Validation rules:

- Every evidence item has exactly two labels from two different annotators.
- Every claim has exactly two annotations whose annotators are not the claim author; each annotation cites two read events.
- Every dimension needs a quote. The quote must be an exact substring of `context_window`, and `quote_start` and `quote_end` must match its position.
- One evidence item serves at most two dimensions.
- Both annotators over the evidence ceiling, or one annotator at least two levels over, is a hard violation. One annotator one level over, or a gap of at least two levels between annotators, is a soft violation.
- Any hard violation or structural issue fails validation.
- `review_contract` must declare `core_only: true`; the proposal stays on the core path and adds no defensive tests, smoke tests, or extra gates.

A complete runnable example lives in `makeFixture` in `src/tests/core.test.ts`.

## Limitations

- The trust root of the evidence chain sits inside the same user boundary as the governed process. The gate cannot detect that user rewriting snapshots, the ledger, or the anchor.
- Pack validation checks form and quote consistency. It does not judge whether a source is reliable or whether a design is feasible to build.
- Force ratings are annotator judgments. The project has no calibration data and claims no inter-rater consistency, validity, or statistical power.
- `doctor`'s `capability_verified` only proves the hook command executes. It does not prove the host loaded the hook or that the hook fires on the expected event.
- Hooks see only host-mediated tool events. Shell redirection, `python -c`, MCP filesystem tools, independent subagent sessions, IDE saves, and symlinks can bypass the gate.
- The DSH adapter registers three events; `agent/session-start` and `agent/pre-step` are not registered yet. DSH event semantics are not fully equivalent to the two native hosts, so cross-host conclusions need per-host verification.
- Triggers are a fixed list. Design requests outside the list do not enter the gate automatically.

## Repository layout

- `assets/`: introductory banner.
- `docs/`: design notes and review records.
- `hosts/dsh/`: DSH adapter plugin.
- `src/adapters/`: host event conversion and output formats.
- `src/core/`: pack validation, ledger, state machine, trigger detection, gate decisions.
- `src/install/`: installation for three hosts and for a single project.
- `src/tests/`: tests.
- `src/cli.ts`: command-line entry.
- `src/hook.ts`: hook entry.
- `idea-review-runs/`: search and review records from before the project started.

## Development

```bash
npm install
npm run build
npm test
```

`npm run build` compiles to `dist/`. `npm test` runs the tests under `src/tests`, covering pack validation, the ledger, the state machine, trigger detection, and hook output.

## License

MIT License. See [LICENSE](LICENSE).
