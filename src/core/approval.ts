import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import type { DeliveryRecord, ProjectState, Verdict } from '../types.js';
import { Ledger } from './ledger.js';
import { validateReviews, verifyLiveReviewInputs } from './review.js';
import { now, projectPaths, sha256 } from './util.js';

type Paths = ReturnType<typeof projectPaths>;
const digest = /^[0-9a-f]{64}$/;

function git(root: string, args: string[]): string {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024,
  });
}

export function captureDesignManifest(paths: Paths, state: ProjectState, auditDigest?: string): string {
  if (!state.design_path) throw new Error('缺少当前设计文件');
  const frozen = verifyLiveReviewInputs(paths, state, fs.readFileSync(state.design_path));
  return sha256(JSON.stringify({
    proposal_id: state.proposal_id, review_batch: state.review_batch, design_hash: state.design_hash,
    inputs: frozen.input_digest, review: auditDigest ?? validateReviews(paths, state).audit_digest,
  }));
}

export function currentDesignVerdict(paths: Paths, state: ProjectState): Verdict {
  const verdict = state.verdict;
  if (!verdict || !['approved', 'limited'].includes(verdict.status) || verdict.design_hash !== state.design_hash ||
      verdict.proposal_id !== state.proposal_id || verdict.review_batch !== state.review_batch || !digest.test(verdict.manifest_hash ?? '')) {
    throw new Error('缺少当前设计裁决，请运行 review 和 verdict');
  }
  if (captureDesignManifest(paths, state) !== verdict.manifest_hash) {
    throw new Error('研究、设计、证据或评审材料已变化，请重新评审');
  }
  assertLedgerAnchor(paths, 'gate.verdict', 'verdict', verdict);
  return verdict;
}

function gitHead(root: string): string | null {
  try {
    return git(root, ['rev-parse', '--verify', '--quiet', 'HEAD']).trim();
  } catch (error) {
    if ((error as { status?: number }).status !== 1) throw error;
    return null;
  }
}

function indexTree(root: string): string {
  return git(root, ['write-tree']).trim();
}

export function reconcileDelivery(paths: Paths, state: ProjectState, note?: string): DeliveryRecord {
  if (state.kind !== 'implementation' || !['implementation', 'reconciled'].includes(state.stage)) {
    throw new Error('只有已获设计裁决的实施提案需要 Git 对账');
  }
  const verdict = currentDesignVerdict(paths, state);
  const base = gitHead(paths.root);
  const tree = indexTree(paths.root);
  const stagedPaths = git(paths.root, ['diff', '--cached', '--name-only', '-z']).split('\0').filter(Boolean);
  if (!stagedPaths.length) throw new Error('请先暂存实施变更');
  if (base !== gitHead(paths.root) || tree !== indexTree(paths.root)) throw new Error('对账期间 Git 暂存区或 HEAD 改变，请重试');
  return {
    proposal_id: state.proposal_id!, verdict_hash: sha256(JSON.stringify(verdict)), approved_design_hash: verdict.design_hash,
    base_commit: base, approved_tree: tree, staged_paths: stagedPaths,
    ...(note ? { scope_note: note } : {}), created_at: now(),
  };
}

export function checkVerifiedApproval(paths: Paths, state: ProjectState): DeliveryRecord {
  const delivery = state.delivery;
  if (state.stage !== 'reconciled' || !delivery || delivery.outcome) throw new Error('请先运行 verify --final 核对当前暂存区');
  const verdict = currentDesignVerdict(paths, state);
  if (delivery.verdict_hash !== sha256(JSON.stringify(verdict)) ||
      delivery.base_commit !== gitHead(paths.root) || delivery.approved_tree !== indexTree(paths.root)) {
    throw new Error('当前暂存树或 HEAD 与对账记录不同，请重新对账');
  }
  const { attempt: _attempt, ...reconciled } = delivery;
  assertLedgerAnchor(paths, 'gate.verify', 'delivery', reconciled);
  return delivery;
}

function assertLedgerAnchor(paths: Paths, kind: string, field: string, value: object): void {
  const ledger = new Ledger(paths.ledger);
  const { ok, records } = ledger.snapshot();
  if (!ok || !records.some(record => record.kind === kind && record.payload &&
      JSON.stringify((record.payload as Record<string, unknown>)[field]) === JSON.stringify(value))) {
    throw new Error('账本中缺少对应裁决或对账记录');
  }
}

export function completeDelivery(paths: Paths, state: ProjectState): DeliveryRecord {
  const delivery = state.delivery;
  if (state.stage !== 'reconciled' || !delivery || delivery.outcome) throw new Error('没有待确认的 Git 对账记录');
  const { attempt: _attempt, ...reconciled } = delivery;
  assertLedgerAnchor(paths, 'gate.verify', 'delivery', reconciled);
  const head = gitHead(paths.root);
  if (!head || head === delivery.base_commit) throw new Error('尚未观察到新的 Git 提交');
  const [commit, tree, ...parents] = git(paths.root, ['show', '-s', '--format=%H %T %P', head]).trim().split(/\s+/);
  const parentMatches = delivery.base_commit ? parents.length === 1 && parents[0] === delivery.base_commit : parents.length === 0;
  return {
    ...delivery, actual_commit: commit!, actual_tree: tree!,
    outcome: parentMatches && delivery.approved_tree === tree ? 'matched' : 'mismatch',
  };
}
