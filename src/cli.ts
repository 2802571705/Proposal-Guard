#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { Host, Stage, Verdict } from './types.js';
import { Ledger } from './core/ledger.js';
import { validateDesign } from './core/design.js';
import { loadHealth, markProbe } from './core/health.js';
import { advance, failToDesign, loadState, saveState } from './core/state.js';
import { ensureProjectDirs, now, readJsonIfExists, sha256, uuid, writeJson } from './core/util.js';
import { hookPath, install, uninstall } from './install/install.js';

const argv = process.argv.slice(2);
const command = argv[0] ?? 'status';

function flag(name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function hostArg(): Host | 'all' {
  const value = flag('--host') ?? 'all';
  if (value === 'claude' || value === 'codex' || value === 'dsh' || value === 'all') return value;
  throw new Error(`unknown host: ${value}`);
}

function print(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function scanProject(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const skip = new Set(['node_modules', '.git', '.proposal-guard/logs']);
  function walk(dir: string, rel: string): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (skip.has(childRel) || skip.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, childRel);
      else if (entry.isFile()) out[childRel] = sha256(fs.readFileSync(full));
    }
  }
  walk(root, '');
  return out;
}

function status(): void {
  const paths = ensureProjectDirs(process.cwd());
  const state = loadState(paths.state);
  const ledger = new Ledger(paths.ledger);
  print({ state, ledger: { ...ledger.verify(), records: ledger.records().length }, health: loadHealth(paths.health) });
}

function runHook(host: Host, payload: Record<string, unknown>): Record<string, unknown> {
  const stdout = execFileSync(process.execPath, [hookPath(), '--host', host], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 15_000,
  });
  const parsed = JSON.parse(stdout) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object') throw new Error('hook 输出不是对象');
  return parsed;
}

function deniedBy(host: Host, output: Record<string, unknown>): boolean {
  if (host === 'claude') {
    const specific = output.hookSpecificOutput as { permissionDecision?: string } | undefined;
    return specific?.permissionDecision === 'deny';
  }
  return output.decision === 'block';
}

function doctor(): void {
  const paths = ensureProjectDirs(process.cwd());
  const state = loadState(paths.state);
  const hosts: Host[] = hostArg() === 'all' ? ['claude', 'codex', 'dsh'] : [hostArg() as Host];
  const results: Array<Record<string, unknown>> = [];
  for (const host of hosts) {
    const nonce = uuid();
    const sessionId = `doctor-${nonce}`;
    const installHash = sha256(fs.readFileSync(hookPath()));
    const probeDir = path.join(paths.guard, 'probe', nonce);
    const probeFile = path.join(probeDir, '.proposal-guard', 'designs', 'probe.md');
    fs.mkdirSync(path.dirname(probeFile), { recursive: true });
    // 探针工程自带已探测的 health，才能走到「idle 阶段拒绝写入」这一层
    const probeHealth: Record<string, Record<string, unknown>> = {};
    for (const name of ['claude', 'codex', 'dsh']) {
      probeHealth[name] = {
        host: name,
        hook_verified: true,
        capability_verified: true,
        blocking_verified: true,
        session_id: sessionId,
        install_hash: installHash,
        nonce,
        probed_at: now(),
      };
    }
    writeJson(path.join(probeDir, '.proposal-guard', 'health.json'), { version: 1, hosts: probeHealth });
    try {
      const capability = runHook(host, {
        hook_event_name: 'SessionStart',
        session_id: sessionId,
        turn_id: `${sessionId}:0`,
        cwd: probeDir,
        nonce,
        install_hash: installHash,
      });
      // 真实阻断探针：隔离目录里写一个设计目标，必须被拒绝且文件不落地
      const blocking = runHook(host, {
        hook_event_name: 'PreToolUse',
        session_id: sessionId,
        turn_id: `${sessionId}:1`,
        cwd: probeDir,
        tool_name: 'Write',
        tool_input: { file_path: probeFile, content: 'probe' },
        nonce,
        install_hash: installHash,
      });
      const denied = deniedBy(host, blocking);
      const blocked = denied && !fs.existsSync(probeFile);
      markProbe(paths.health, host, sessionId, nonce, installHash, blocked);
      results.push({
        host,
        ok: true,
        capability,
        blocking: { blocked, denied, file_created: fs.existsSync(probeFile) },
      });
    } catch (error) {
      results.push({ host, ok: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      fs.rmSync(probeDir, { recursive: true, force: true });
    }
  }
  print({
    results,
    state: { stage: state.stage, paused: state.blocked_reason === 'paused' },
    note: 'blocking_verified 表示探针写入被拒绝且文件未生成；门禁暂停期间阻断不会生效。',
  });
}

function start(): void {
  const paths = ensureProjectDirs(process.cwd());
  const state = loadState(paths.state);
  state.stage = 'research';
  state.round += 1;
  state.blocked_reason = null;
  saveState(paths.state, state);
  new Ledger(paths.ledger).append('gate.start', { round: state.round });
  print({ state });
}

function advanceStage(): void {
  const target = flag('--to') as Stage | undefined;
  if (!target) throw new Error('advance 需要 --to <stage>');
  const paths = ensureProjectDirs(process.cwd());
  const state = loadState(paths.state);
  const next = advance(state, target);
  saveState(paths.state, next);
  new Ledger(paths.ledger).append('gate.advance', { from: state.stage, to: target });
  print({ state: next });
}

function review(): void {
  const designPath = flag('--design') ?? 'design.yaml';
  const result = validateDesign(path.resolve(process.cwd(), designPath));
  const paths = ensureProjectDirs(process.cwd());
  const state = loadState(paths.state);
  if (state.stage !== 'design' && state.stage !== 'audit') {
    throw new Error(`review 需要 design 或 audit 阶段，当前为 ${state.stage}`);
  }
  const next = state.stage === 'design' ? advance(state, 'audit') : state;
  next.design_hash = result.hash;
  next.design_path = path.resolve(process.cwd(), designPath);
  saveState(paths.state, next);
  const dir = path.join(paths.reviews, result.hash);
  fs.mkdirSync(dir, { recursive: true });
  const record = { design_hash: result.hash, validation: result, created_at: now() };
  writeJson(path.join(dir, 'design.json'), record);
  new Ledger(paths.ledger).append('design.reviewed', { design_hash: result.hash, ok: result.ok });
  print(record);
  if (!result.ok) process.exitCode = 1;
}

function verdict(): void {
  const paths = ensureProjectDirs(process.cwd());
  let state = loadState(paths.state);
  if (!state.design_hash) throw new Error('缺少设计哈希，先运行 review');
  const designHash = state.design_hash;
  const requested = (flag('--status') ?? 'revise') as Verdict['status'];
  const external = argv.includes('--external-family');
  const design = validateDesign(state.design_path ?? 'design.yaml');
  if (state.stage === 'audit') {
    state = advance(state, 'review');
    saveState(paths.state, state);
  }
  if (state.stage !== 'review') {
    throw new Error(`verdict 需要 review 阶段，当前为 ${state.stage}`);
  }
  const reviewDir = path.join(paths.reviews, designHash);
  const reviewers = fs.existsSync(reviewDir)
    ? fs.readdirSync(reviewDir).filter((f) => f.endsWith('.json') && f !== 'design.json')
    : [];
  const checks = [
    { id: 'R1', passed: design.ok, detail: design.ok ? '设计包校验通过' : design.issues.join('; ') },
    { id: 'R6', passed: reviewers.length >= 2, detail: `评审记录 ${reviewers.length} 份` },
    { id: 'R9', passed: fs.existsSync(state.design_path ?? ''), detail: '设计正文存在' },
    { id: 'R10', passed: design.core_only, detail: design.core_only ? '核心改动约束已声明' : 'review_contract 缺少 core_only: true' },
  ];
  const allowed = checks.every((c) => c.passed);
  const status: Verdict['status'] = allowed ? requested : 'revise';
  const result: Verdict = {
    version: 1,
    design_hash: designHash,
    status,
    checks,
    external_family: external,
    created_at: now(),
  };
  writeJson(path.join(paths.verdicts, `${designHash}.json`), result);
  state.stage = status === 'approved' || status === 'limited' ? status : 'design';
  if (status === 'revise') state.blocked_reason = '评审未通过，回到设计阶段';
  saveState(paths.state, state);
  new Ledger(paths.ledger).append('gate.verdict', result);
  print(result);
}

function verifyFinal(): void {
  const paths = ensureProjectDirs(process.cwd());
  const state = loadState(paths.state);
  const ledger = new Ledger(paths.ledger);
  const chain = ledger.verify();
  const files = scanProject(process.cwd());
  const result = {
    design_hash: state.design_hash,
    ledger_ok: chain.ok,
    ledger_head: chain.head,
    files,
    created_at: now(),
  };
  writeJson(path.join(paths.guard, 'verification.json'), result);
  print({ ...result, files: Object.keys(files).length });
  if (!chain.ok) process.exitCode = 1;
}

function evidenceRead(): void {
  const paths = ensureProjectDirs(process.cwd());
  const fetchId = flag('--fetch-id');
  if (!fetchId) throw new Error('evidence read 需要 --fetch-id');
  const file = path.join(paths.evidence, `${fetchId}.txt`);
  if (!fs.existsSync(file)) throw new Error(`证据不存在: ${file}`);
  const content = fs.readFileSync(file, 'utf8');
  const readEvent = new Ledger(paths.ledger).append('evidence.read', {
    fetch_event_id: fetchId,
    session_id: flag('--session-id') ?? 'local',
    parent_session_id: flag('--parent-session-id') ?? null,
    snapshot_hash: sha256(content),
    read_start: 0,
    read_end: Buffer.byteLength(content),
    snapshot_bytes: Buffer.byteLength(content),
    full_read: true,
  });
  print({ event: readEvent, chars: content.length });
}

function pause(): void {
  const paths = ensureProjectDirs(process.cwd());
  const state = loadState(paths.state);
  state.failure_stage = state.stage;
  state.blocked_reason = 'paused';
  saveState(paths.state, state);
  new Ledger(paths.ledger).append('gate.pause', { at: now() });
  print({ state });
}

function resume(): void {
  const paths = ensureProjectDirs(process.cwd());
  const state = loadState(paths.state);
  if (state.blocked_reason === 'paused' && state.failure_stage) {
    state.stage = state.failure_stage;
    state.blocked_reason = null;
    state.failure_stage = null;
    saveState(paths.state, state);
    new Ledger(paths.ledger).append('gate.resume', { at: now() });
  }
  print({ state });
}

switch (command) {
  case 'install': {
    print(
      install({
        host: hostArg(),
        project: argv.includes('--project'),
        profile: flag('--profile'),
        register: !argv.includes('--no-register'),
      }),
    );
    break;
  }
  case 'uninstall': {
    print({ removed: uninstall({ host: hostArg(), project: argv.includes('--project'), profile: flag('--profile') }) });
    break;
  }
  case 'doctor': {
    doctor();
    break;
  }
  case 'start': {
    start();
    break;
  }
  case 'advance': {
    advanceStage();
    break;
  }
  case 'status': {
    status();
    break;
  }
  case 'review': {
    review();
    break;
  }
  case 'verdict': {
    verdict();
    break;
  }
  case 'verify': {
    verifyFinal();
    break;
  }
  case 'evidence': {
    evidenceRead();
    break;
  }
  case 'pause': {
    pause();
    break;
  }
  case 'resume': {
    resume();
    break;
  }
  case 'reset': {
    const paths = ensureProjectDirs(process.cwd());
    const state = failToDesign(loadState(paths.state), flag('--reason') ?? 'manual reset');
    saveState(paths.state, state);
    new Ledger(paths.ledger).append('gate.reset', { reason: state.blocked_reason });
    print({ state });
    break;
  }
  default:
    process.stderr.write(`unknown command: ${command}\n`);
    process.exitCode = 2;
}
