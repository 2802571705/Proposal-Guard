import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import type { Axis, ForceVector } from '../types.js';
import { AXES } from '../types.js';
import { sha256 } from './util.js';

export interface EvidenceLabel {
  annotator: string;
  read_event_id: string;
  force_by_axis: ForceVector;
}

export interface Evidence {
  id: string;
  title: string;
  url?: string;
  fetch_event_id: string;
  snapshot_path: string;
  snapshot_hash: string;
  context_window: string;
  context_hash: string;
  labels: EvidenceLabel[];
}

export interface ClaimAnnotation {
  annotator: string;
  read_event_ids: string[];
  force_by_axis: ForceVector;
}

export interface Claim {
  id: string;
  text: string;
  author: string;
  author_force: ForceVector;
  annotations: ClaimAnnotation[];
  evidence_by_axis: Record<Axis, string[]>;
  axis_quotes: Record<Axis, { evidence_id: string; quote: string; quote_start: number; quote_end: number }>;
  warrant_by_axis: Record<Axis, string>;
  falsifier: string;
  load_bearing: boolean;
  depends_on: string[];
}

export interface DesignPack {
  design: { title: string; version: string; problem: string; method: string; scope: string; non_goals: string[] };
  sources: Array<Record<string, unknown>>;
  claims: Claim[];
  evidence: Evidence[];
  artifacts: Array<Record<string, unknown>>;
  review_contract: Record<string, unknown>;
}

export interface ValidationResult {
  ok: boolean;
  issues: string[];
  hard_violations: string[];
  soft_violations: string[];
  hash: string;
  core_only: boolean;
}

function isForce(value: unknown): value is ForceVector {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return AXES.every((axis) => typeof v[axis] === 'number' && Number.isInteger(v[axis]) && v[axis] >= 0 && v[axis] <= 3);
}

export function loadDesign(file: string): { pack: DesignPack; raw: string; hash: string } {
  const raw = fs.readFileSync(file, 'utf8');
  const pack = YAML.parse(raw) as DesignPack;
  return { pack, raw, hash: sha256(raw) };
}

export function validateDesign(file: string): ValidationResult {
  const { pack, raw, hash } = loadDesign(file);
  const issues: string[] = [];
  const hard: string[] = [];
  const soft: string[] = [];

  if (!pack.design || !Array.isArray(pack.claims) || !Array.isArray(pack.evidence) || !Array.isArray(pack.sources)) {
    return { ok: false, issues: ['顶层字段 design/sources/claims/evidence 不完整'], hard_violations: [], soft_violations: [], hash, core_only: false };
  }

  const coreOnly = pack.review_contract?.core_only === true;
  if (!coreOnly) issues.push('review_contract 必须声明 core_only: true');

  const evidenceById = new Map(pack.evidence.map((e) => [e.id, e]));
  for (const ev of pack.evidence) {
    if (!ev.fetch_event_id) issues.push(`证据 ${ev.id} 缺少 fetch_event_id`);
    if (!ev.context_window || ev.context_window.length > 2000) issues.push(`证据 ${ev.id} 上下文窗口为空或超过 2000 字符`);
    if (sha256(ev.context_window ?? '') !== ev.context_hash) issues.push(`证据 ${ev.id} context_hash 不匹配`);
    if (!ev.snapshot_path || !fs.existsSync(ev.snapshot_path)) {
      issues.push(`证据 ${ev.id} 快照不存在`);
    } else if (sha256(fs.readFileSync(ev.snapshot_path)) !== ev.snapshot_hash) {
      issues.push(`证据 ${ev.id} 快照哈希不匹配`);
    }
    if (!Array.isArray(ev.labels) || ev.labels.length !== 2) issues.push(`证据 ${ev.id} 必须恰好两条标签`);
    for (const label of ev.labels ?? []) {
      if (!label.read_event_id) issues.push(`证据 ${ev.id} 标签缺少 read_event_id`);
      if (!isForce(label.force_by_axis)) issues.push(`证据 ${ev.id} 标签力度格式错误`);
    }
  }

  const axesUse = new Map<string, Set<Axis>>();
  for (const claim of pack.claims) {
    if (!isForce(claim.author_force)) issues.push(`主张 ${claim.id} author_force 格式错误`);
    if (!Array.isArray(claim.annotations) || claim.annotations.length !== 2) issues.push(`主张 ${claim.id} 必须恰好两条标注`);
    if (!claim.falsifier) issues.push(`主张 ${claim.id} 缺少 falsifier`);
    if (!claim.warrant_by_axis) issues.push(`主张 ${claim.id} 缺少 warrant_by_axis`);
    for (const annotation of claim.annotations ?? []) {
      if (!annotation.annotator || annotation.annotator === claim.author) issues.push(`主张 ${claim.id} 标注者不能是作者`);
      if (!Array.isArray(annotation.read_event_ids) || annotation.read_event_ids.length !== 2) issues.push(`主张 ${claim.id} 读取事件必须两条`);
      if (!isForce(annotation.force_by_axis)) issues.push(`主张 ${claim.id} 标注力度格式错误`);
    }
    for (const axis of AXES) {
      const ids = claim.evidence_by_axis?.[axis] ?? [];
      const quote = claim.axis_quotes?.[axis];
      if (!quote) {
        issues.push(`主张 ${claim.id} 轴 ${axis} 缺少引句`);
        continue;
      }
      const ev = evidenceById.get(quote.evidence_id);
      if (!ev) {
        issues.push(`主张 ${claim.id} 轴 ${axis} 引用了不存在的证据`);
        continue;
      }
      if (!ids.includes(quote.evidence_id)) issues.push(`主张 ${claim.id} 轴 ${axis} 引句与证据集合不一致`);
      if (quote.quote_start < 0 || quote.quote_end > ev.context_window.length || quote.quote_end <= quote.quote_start) {
        issues.push(`主张 ${claim.id} 轴 ${axis} 引句偏移越界`);
      } else if (ev.context_window.slice(quote.quote_start, quote.quote_end) !== quote.quote) {
        issues.push(`主张 ${claim.id} 轴 ${axis} 引句不是上下文窗口的子串`);
      }
      const used = axesUse.get(quote.evidence_id) ?? new Set<Axis>();
      used.add(axis);
      axesUse.set(quote.evidence_id, used);
    }
    if (claim.depends_on) {
      for (const dep of claim.depends_on) {
        if (!pack.claims.some((c) => c.id === dep)) issues.push(`主张 ${claim.id} 依赖不存在的主张 ${dep}`);
      }
    }
  }

  for (const [evidenceId, axes] of axesUse) {
    if (axes.size > 2) issues.push(`证据 ${evidenceId} 服务了 ${axes.size} 个轴，超过两个`);
  }

  for (const claim of pack.claims) {
    if (!Array.isArray(claim.annotations) || claim.annotations.length !== 2) continue;
    const [a, b] = claim.annotations;
    if (!a || !b) continue;
    for (const axis of AXES) {
      const evs = claim.evidence_by_axis[axis] ?? [];
      const ceiling = Math.min(
        ...evs.map((id) => {
          const labels = evidenceById.get(id)?.labels ?? [];
          return Math.min(...labels.map((label) => label.force_by_axis[axis]));
        }),
      );
      const av = a.force_by_axis[axis];
      const bv = b.force_by_axis[axis];
      const diff = Math.abs(av - bv);
      const bothOver = av > ceiling && bv > ceiling;
      const oneOverTwo = Math.max(av - ceiling, bv - ceiling) >= 2;
      const oneOverOne = (av > ceiling) !== (bv > ceiling);
      if (bothOver || oneOverTwo) hard.push(`${claim.id}/${axis}`);
      else if (oneOverOne || diff >= 2) soft.push(`${claim.id}/${axis}`);
    }
  }

  const ok = issues.length === 0 && hard.length === 0;
  return { ok, issues, hard_violations: hard, soft_violations: soft, hash, core_only: coreOnly };
}

export function validateDesignText(text: string): ValidationResult {
  const tmp = path.join(process.cwd(), '.proposal-guard', 'designs', `inline-${sha256(text)}.yaml`);
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  fs.writeFileSync(tmp, text);
  return validateDesign(tmp);
}
