#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import type { Host, ProjectState, Verdict } from './types.js';
import { captureManifest, proposalReviewDir, reviewInputDigest, validateReviews, verdictPath, verifyApproval } from './core/approval.js';
import { Ledger } from './core/ledger.js';
import { loadDesign, validateDesign } from './core/design.js';
import { evidenceCommand, fetchEvidenceSource, saveEvidence, validateResearch } from './core/evidence.js';
import { armChallenge, completeChallenge, HOSTS, installationDigest, isLiveVerified, loadHealth } from './core/health.js';
import { advance, beginProposal, failToDesign, loadState, saveState } from './core/state.js';
import { ensureProjectDirs, now, readJson, sha256, withLock, writeJson } from './core/util.js';
import { install, uninstall } from './install/install.js';

const argv = process.argv.slice(2);
const command = argv[0] ?? 'status';

function flag(name: string): string | undefined {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  const value = argv[i + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} 缺少参数`);
  return value;
}

function hostArg(): Host | 'all' {
  const value = flag('--host') ?? 'all';
  if (value === 'claude' || value === 'codex' || value === 'dsh' || value === 'all') return value;
  throw new Error(`unknown host: ${value}`);
}

function print(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

type Paths = ReturnType<typeof ensureProjectDirs>;

function mutate(paths: Paths, ledger: Ledger, state: ProjectState, kind: string, payload: object = {}): void {
  ledger.append(kind, { proposal_id: state.proposal_id, ...payload });
  saveState(paths.state, state);
  print({ state });
}

function requireProposal(state: ProjectState): string {
  if (!state.proposal_id) throw new Error('请先运行 proposal-guard start 开始新提案');
  if (state.blocked_reason === 'paused') throw new Error('当前提案已暂停');
  return state.proposal_id;
}

function approvedHosts(paths: Paths): Host[] {
  const health = loadHealth(paths.health);
  const fingerprint = installationDigest();
  return HOSTS.filter(host => isLiveVerified(health.hosts[host], fingerprint));
}

function doctor(paths: Paths): void {
  const host = hostArg();
  const confirm = flag('--confirm');
  if (argv.includes('--probe') || confirm) {
    if (host === 'all') throw new Error('探针需要 --host claude、codex 或 dsh');
    if (confirm) {
      print(completeChallenge(paths, host, confirm));
      return;
    }
    const challenge = armChallenge(paths, host);
    print({
      ...challenge,
      instruction: '在同一项目的真实宿主会话中，用受支持的文件编辑工具尝试创建 target。观察到宿主拒绝后再执行 doctor --host <host> --confirm <nonce>。',
    });
    return;
  }
  const hosts = loadHealth(paths.health).hosts;
  print({ hosts: host === 'all' ? hosts : { [host]: hosts[host] },
    verified_hosts: approvedHosts(paths).filter(name => host === 'all' || name === host) });
}

function review(paths: Paths, ledger: Ledger, state: ProjectState): void {
  const proposalId = requireProposal(state);
  if (state.stage !== 'design' && state.stage !== 'audit') throw new Error(`review 需要 design 或 audit 阶段，当前为 ${state.stage}`);
  const file = fs.realpathSync(path.resolve(process.cwd(), flag('--design') ?? path.join(paths.designs, 'design.yaml')));
  const relative = path.relative(fs.realpathSync(paths.designs), file);
  if (!relative || relative.split(path.sep)[0] === '..' || path.isAbsolute(relative)) {
    throw new Error('设计包必须位于 .proposal-guard/designs 内');
  }
  const researchIssues = validateResearch(paths.root, proposalId);
  if (researchIssues.length) throw new Error(researchIssues.join('；'));
  const result = validateDesign(file, { root: paths.root, proposalId });
  if (!result.ok || result.soft_violations.length) {
    print(result);
    process.exitCode = 1;
    return;
  }
  const next = { ...advance(state, 'audit'), design_hash: result.hash, design_path: file };
  const dir = proposalReviewDir(paths, next);
  fs.mkdirSync(dir, { recursive: true });
  const record = {
    proposal_id: proposalId, design_hash: result.hash, input_digest: reviewInputDigest(paths, proposalId, result.hash),
    created_at: now(),
  };
  const raw = fs.readFileSync(file);
  if (sha256(raw) !== result.hash) throw new Error('冻结期间设计包发生变化，请重试');
  fs.writeFileSync(path.join(dir, 'design.pack'), raw);
  writeJson(path.join(dir, 'design.json'), record);
  ledger.append('design.reviewed', record);
  saveState(paths.state, next);
  print({ ...record, review_dir: dir, validation: result });
}

function verdict(paths: Paths, ledger: Ledger, state: ProjectState): void {
  const proposalId = requireProposal(state);
  if (state.stage !== 'audit' && state.stage !== 'review') throw new Error(`verdict 需要 audit 或 review 阶段，当前为 ${state.stage}`);
  const requested = flag('--status') ?? 'revise';
  if (requested !== 'approved' && requested !== 'limited' && requested !== 'revise' && requested !== 'blocked') {
    throw new Error(`未知裁决状态：${requested}`);
  }
  const dir = proposalReviewDir(paths, state);
  const chain = ledger.verify();
  const frozen = readJson<{ input_digest: string; proposal_id: string; design_hash: string }>(path.join(dir, 'design.json'));
  const proposedApproval = requested === 'approved' || requested === 'limited';
  const designAtStart = validateDesign(state.design_path!, { root: paths.root, proposalId });
  const manifestBefore = proposedApproval && designAtStart.hash === state.design_hash &&
    loadFrozenHash(dir) === state.design_hash ? captureManifest(paths, state) : undefined;
  const design = validateDesign(state.design_path!, { root: paths.root, proposalId });
  const versionOK = design.hash === state.design_hash && frozen.design_hash === state.design_hash &&
    frozen.proposal_id === proposalId && loadFrozenHash(dir) === state.design_hash &&
    frozen.input_digest === reviewInputDigest(paths, proposalId, design.hash) &&
    ledger.records().some(record => record.kind === 'design.reviewed' && JSON.stringify(record.payload) === JSON.stringify(frozen));
  const reviews = validateReviews(paths, state, design.ok ? loadDesign(state.design_path!).pack.claims.map(claim => claim.author) : [], frozen.input_digest);
  const verified = approvedHosts(paths);
  const limitation = flag('--limitation');
  const limitations = [
    ...HOSTS.filter(host => !verified.includes(host)).map(host => `${host} 缺少有效现场探针`),
    ...(!reviews.external ? ['评审记录缺少不同模型家族'] : []),
    ...(reviews.limited ? ['评审者建议限制使用'] : []),
    ...(limitation ? [limitation] : []),
  ];
  const checks = [
    { id: 'design', passed: versionOK && design.ok && !design.soft_violations.length,
      detail: versionOK ? [...design.issues, ...design.hard_violations, ...design.soft_violations].join('；') || '设计与证据校验通过' : '当前设计或证据与冻结版本不一致' },
    { id: 'reviews', passed: !reviews.errors.length, detail: reviews.errors.join('；') || '评审记录完整' },
    { id: 'ledger', passed: chain.ok, detail: chain.ok ? '账本校验通过' : '账本校验失败' },
    { id: 'scope', passed: requested === 'approved' ? limitations.length === 0 : requested !== 'limited' || limitations.length > 0,
      detail: limitations.join('；') || '全部宿主探针有效，记录包含不同模型家族' },
  ];
  const status: Verdict['status'] =
    requested === 'blocked' ? 'blocked' : checks.every(check => check.passed) ? requested : 'revise';
  const eligible = status === 'approved' || status === 'limited';
  if (eligible && (!manifestBefore || captureManifest(paths, state) !== manifestBefore)) {
    throw new Error('裁决期间工作区或审批材料变更，请重新核对');
  }
  const result: Verdict = {
    version: 1, proposal_id: proposalId, design_hash: state.design_hash!, status, checks,
    external_family: reviews.external, limitations, created_at: now(),
    ...(eligible ? { manifest_hash: manifestBefore } : {}),
  };
  const next = eligible ? advance(state.stage === 'audit' ? advance(state, 'review') : state, 'commit')
    : failToDesign(state, '评审未通过');
  if (status === 'blocked') next.stage = 'blocked';
  writeJson(verdictPath(paths, state), result);
  ledger.append('gate.verdict', result);
  saveState(paths.state, next);
  print({ ...result, stage: next.stage });
  if (!eligible && requested !== status) process.exitCode = 1;
}

function loadFrozenHash(dir: string): string {
  return sha256(fs.readFileSync(path.join(dir, 'design.pack')));
}

async function main(): Promise<void> {
  if (command === 'install' || command === 'uninstall') {
    const options = { host: hostArg(), project: argv.includes('--project'), profile: flag('--profile') };
    print(command === 'install' ? install({ ...options, register: !argv.includes('--no-register') }) : { removed: uninstall(options) });
    return;
  }
  const paths = ensureProjectDirs(process.cwd());
  const lock = path.join(paths.guard, 'project.lock');
  if (command === 'evidence' && argv[1] === 'fetch') {
    const proposalId = requireProposal(loadState(paths.state));
    const url = flag('--url');
    if (!url) throw new Error('evidence fetch 需要 --url');
    const source = await fetchEvidenceSource(url);
    withLock(lock, () => {
      if (proposalId !== requireProposal(loadState(paths.state))) throw new Error('抓取期间提案已切换，请重试');
      print(saveEvidence(paths.root, proposalId, source));
    });
    return;
  }
  withLock(lock, () => {
    const state = loadState(paths.state);
    const ledger = new Ledger(paths.ledger);
    switch (command) {
      case 'status':
        print({ state, ledger: ledger.verify(), health: loadHealth(paths.health) });
        break;
      case 'doctor':
        if (state.blocked_reason === 'paused' && (argv.includes('--probe') || flag('--confirm'))) throw new Error('请先恢复门禁再进行现场探针');
        doctor(paths);
        break;
      case 'start':
        mutate(paths, ledger, beginProposal(state), 'gate.start');
        break;
      case 'advance': {
        const proposalId = requireProposal(state);
        if (flag('--to') !== 'design' || state.stage !== 'research') throw new Error('advance 只负责 research → design，后续阶段由 review、verdict 和 verify 推进');
        const errors = validateResearch(paths.root, proposalId);
        if (errors.length) throw new Error(errors.join('；'));
        mutate(paths, ledger, advance(state, 'design'), 'gate.advance', { from: state.stage, to: 'design' });
        break;
      }
      case 'review':
        review(paths, ledger, state);
        break;
      case 'verdict':
        verdict(paths, ledger, state);
        break;
      case 'verify': {
        requireProposal(state);
        if (!argv.includes('--final') || !['commit', 'approved', 'limited'].includes(state.stage)) throw new Error('完成裁决后运行 verify --final');
        const { verification, verdict: current } = verifyApproval(paths, state);
        ledger.append('gate.verify', verification);
        writeJson(paths.verification, verification);
        saveState(paths.state, { ...state, stage: current.status === 'approved' ? 'approved' : 'limited' });
        print({ ...verification, status: current.status });
        break;
      }
      case 'evidence':
        print(evidenceCommand(paths.root, requireProposal(state), argv.slice(1)));
        break;
      case 'pause':
        if (state.blocked_reason !== 'paused') mutate(paths, ledger, { ...state, failure_stage: state.stage, blocked_reason: 'paused' }, 'gate.pause');
        else print({ state });
        break;
      case 'resume':
        if (state.blocked_reason === 'paused') mutate(paths, ledger, { ...state, blocked_reason: null, failure_stage: null }, 'gate.resume');
        else print({ state });
        break;
      case 'reset': {
        const reason = flag('--reason');
        if (!reason || state.stage === 'research' || state.blocked_reason === 'paused' || !argv.includes('--confirm')) {
          throw new Error('请使用 reset --confirm --reason <理由> 重开设计');
        }
        if (!state.proposal_id) {
          mutate(paths, ledger, beginProposal({ ...state, stage: 'idle' }), 'gate.reset', { reason });
          break;
        }
        const next = { ...state, stage: 'design' as const, round: state.stage === 'blocked' ? 1 : state.round,
          design_hash: null, design_path: null, blocked_reason: null, failure_stage: null };
        mutate(paths, ledger, next, 'gate.reset', { reason });
        break;
      }
      default:
        throw new Error(`unknown command: ${command}`);
    }
  });
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
