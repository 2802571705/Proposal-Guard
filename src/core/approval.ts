import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ProjectState, Verdict } from '../types.js';
import { evidenceRecords, snapshotBytes, snapshotsById } from './evidence.js';
import { HOSTS, installationDigest, isLiveVerified, loadHealth } from './health.js';
import { Ledger } from './ledger.js';
import { projectPaths, readJsonIfExists, sha256 } from './util.js';

type Paths = ReturnType<typeof projectPaths>;
const digest = /^[0-9a-f]{64}$/;

export function proposalReviewDir(paths: Paths, state: ProjectState): string {
  if (!state.proposal_id || !/^[\da-f-]{36}$/.test(state.proposal_id) || !digest.test(state.design_hash ?? '')) {
    throw new Error('缺少当前提案或设计版本，请重新完成研究与评审');
  }
  return path.join(paths.reviews, state.proposal_id, state.design_hash!);
}

interface ReviewRecord {
  proposal_id: string;
  design_hash: string;
  reviewer_id: string;
  provider: string;
  model: string;
  model_family: string;
  session_id: string;
  context_digest: string;
  input_digest: string;
  isolation: 'cold';
  prompt_hash: string;
  response_hash: string;
  summary: string;
  fatal_issues: string[];
  major_issues: string[];
  minor_issues: string[];
  must_verify: string[];
  recommendation: 'approve' | 'limited' | 'revise' | 'blocked';
  created_at: string;
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function validateReviews(paths: Paths, state: ProjectState, authors: string[], inputDigest: string) {
  const dir = proposalReviewDir(paths, state);
  const files = fs.readdirSync(dir).filter(name => name.endsWith('.json') && name !== 'design.json').sort();
  const reviewers = new Set<string>();
  const sessions = new Set<string>();
  const responseHashes = new Set<string>();
  const reviewContents = new Set<string>();
  const families = new Set<string>();
  const errors: string[] = [];
  let limited = false;
  for (const file of files) {
    let review: Partial<ReviewRecord> | null;
    try {
      review = readJsonIfExists<ReviewRecord>(path.join(dir, file));
    } catch {
      errors.push(`${file}: JSON 无法解析`);
      continue;
    }
    if (!review || review.proposal_id !== state.proposal_id || review.design_hash !== state.design_hash ||
        review.input_digest !== inputDigest ||
        review.isolation !== 'cold' || !Number.isFinite(Date.parse(review.created_at ?? '')) ||
        ![review.reviewer_id, review.session_id, review.provider, review.model, review.model_family, review.summary].every(nonempty) ||
        ![review.context_digest, review.prompt_hash, review.response_hash].every(value => digest.test(value ?? '')) ||
        !['approve', 'limited', 'revise', 'blocked'].includes(review.recommendation ?? '') ||
        ![review.fatal_issues, review.major_issues, review.minor_issues, review.must_verify]
          .every(items => Array.isArray(items) && items.every(nonempty))) {
      errors.push(`${file}: 记录结构或版本不符`);
      continue;
    }
    const reviewer = review.reviewer_id!.trim().toLowerCase();
    const session = review.session_id!.trim().toLowerCase();
    const content = sha256(JSON.stringify([review.summary!.trim(), review.fatal_issues, review.major_issues,
      review.minor_issues, review.must_verify, review.recommendation]));
    if (authors.some(author => author.trim().toLowerCase() === reviewer) ||
        reviewers.has(reviewer) || sessions.has(session) || responseHashes.has(review.response_hash!) || reviewContents.has(content)) {
      errors.push(`${file}: 评审者、会话或答复重复，或评审者参与了撰写`);
      continue;
    }
    reviewers.add(reviewer);
    sessions.add(session);
    responseHashes.add(review.response_hash!);
    reviewContents.add(content);
    families.add(review.model_family!.trim().toLowerCase());
    if (review.fatal_issues!.length || review.major_issues!.length || review.must_verify!.length ||
        review.recommendation === 'revise' || review.recommendation === 'blocked') {
      errors.push(`${file}: 存在尚未解决的评审问题`);
    }
    limited ||= review.recommendation === 'limited';
  }
  if (reviewers.size < 2) errors.push('需要至少两份有效、身份和会话不同的评审');
  return { errors, limited, external: families.size >= 2 };
}

function git(root: string, args: string[]): string {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024,
  });
}

function filesAt(root: string): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  function walk(dir: string): void {
    for (const name of fs.readdirSync(dir).sort()) {
      const file = path.join(dir, name);
      const stat = fs.lstatSync(file);
      if (stat.isDirectory()) walk(file);
      else if (stat.isFile()) entries.push([path.relative(root, file), sha256(fs.readFileSync(file))]);
      else throw new Error(`审批材料必须是普通文件：${file}`);
    }
  }
  walk(root);
  return entries;
}

export function reviewInputDigest(paths: Paths, proposalId: string, designHash: string): string {
  const research = sha256(fs.readFileSync(path.join(paths.guard, 'research.json')));
  const evidence = [...snapshotsById(evidenceRecords(paths.root, proposalId))].map(([id, record]) => [
    id, record.hash, sha256(snapshotBytes(paths.root, record)),
  ]);
  return sha256(JSON.stringify([proposalId, designHash, research, evidence]));
}

export function captureManifest(paths: Paths, state: ProjectState): string {
  const design = fs.readFileSync(state.design_path!);
  if (sha256(design) !== state.design_hash) throw new Error('设计已变更，请重新校验和评审');
  const files = [...new Set(git(paths.root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])
    .split('\0').filter(name => name && !name.startsWith('.proposal-guard/')))].sort().map(name => {
    const file = path.join(paths.root, name);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return [name, 'missing'];
    if (stat.isSymbolicLink()) return [name, 'link', fs.readlinkSync(file)];
    if (stat.isFile()) return [name, stat.mode & 0o111, sha256(fs.readFileSync(file))];
    throw new Error(`最终对账暂不支持该仓库条目：${name}`);
  });
  const head = git(paths.root, ['status', '--porcelain=v2', '--branch', '--untracked-files=no'])
    .split('\n').find(line => line.startsWith('# branch.oid '));
  const index = git(paths.root, ['write-tree']).trim();
  return sha256(JSON.stringify({
    proposal_id: state.proposal_id, design_hash: state.design_hash, head, index, files,
    reviews: filesAt(proposalReviewDir(paths, state)),
    inputs: reviewInputDigest(paths, state.proposal_id!, state.design_hash!),
  }));
}

interface Verification {
  verdict_hash: string;
  manifest_hash: string;
  ledger_head: string;
  created_at: string;
}

export function verdictPath(paths: Paths, state: ProjectState): string {
  proposalReviewDir(paths, state);
  return path.join(paths.verdicts, `${state.proposal_id}-${state.design_hash}.json`);
}

function checkMaterial(paths: Paths, state: ProjectState) {
  const file = verdictPath(paths, state);
  const raw = fs.readFileSync(file);
  const verdict = JSON.parse(raw.toString('utf8')) as Verdict;
  if (!['approved', 'limited'].includes(verdict.status) || verdict.design_hash !== state.design_hash ||
      verdict.proposal_id !== state.proposal_id || !digest.test(verdict.manifest_hash ?? '')) {
    throw new Error('缺少与当前提案和版本匹配的裁决');
  }
  if (verdict.status === 'approved') {
    const health = loadHealth(paths.health);
    const fingerprint = installationDigest();
    if (HOSTS.some(host => !isLiveVerified(health.hosts[host], fingerprint))) {
      throw new Error('Approved 所需的宿主现场探针已失效');
    }
  }
  const ledger = new Ledger(paths.ledger);
  const chain = ledger.verify();
  if (!chain.ok) throw new Error('账本校验失败');
  const records = ledger.records();
  if (!records.some(record => record.kind === 'gate.verdict' && JSON.stringify(record.payload) === JSON.stringify(verdict))) {
    throw new Error('账本中缺少对应裁决');
  }
  const manifest = captureManifest(paths, state);
  if (manifest !== verdict.manifest_hash) throw new Error('工作区、Git 暂存区或审批材料发生变化，需重新评审');
  return { verdict, verdictHash: sha256(raw), manifest, chain, records };
}

export function verifyApproval(paths: Paths, state: ProjectState): { verification: Verification; verdict: Verdict } {
  const material = checkMaterial(paths, state);
  if (captureManifest(paths, state) !== material.manifest || new Ledger(paths.ledger).head() !== material.chain.head) {
    throw new Error('对账期间材料或账本发生变化');
  }
  return {
    verdict: material.verdict,
    verification: {
      verdict_hash: material.verdictHash,
      manifest_hash: material.manifest,
      ledger_head: material.chain.head,
      created_at: new Date().toISOString(),
    },
  };
}

export function checkVerifiedApproval(paths: Paths, state: ProjectState): void {
  if (state.stage !== 'approved' && state.stage !== 'limited') throw new Error('当前提案尚未完成最终对账');
  const verification = readJsonIfExists<Verification>(paths.verification);
  if (!verification) throw new Error('缺少最终对账，请运行 verify --final');
  const material = checkMaterial(paths, state);
  const anchor = material.records.findLastIndex(record => record.kind === 'gate.verify' &&
    record.prev_hash === verification.ledger_head && JSON.stringify(record.payload) === JSON.stringify(verification));
  if (material.verdict.status !== state.stage || verification.verdict_hash !== material.verdictHash ||
      verification.manifest_hash !== material.manifest || anchor < 0 ||
      material.records.slice(anchor + 1).some(record => !['action.before', 'action.after', 'session.start', 'prompt.submit'].includes(record.kind))) {
    throw new Error('最终对账已失效，请重新核对当前提案');
  }
  if (captureManifest(paths, state) !== material.manifest) throw new Error('提交核对期间文件发生变化');
}
