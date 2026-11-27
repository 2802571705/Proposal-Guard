import fs from 'node:fs';
import path from 'node:path';
import type { GateEvent } from '../types.js';

const TRIGGERS = [
  '设计方案',
  '方案设计',
  '设计一个',
  '研究方案',
  '研究计划',
  '开题报告',
  'research proposal',
  'design proposal',
  'proposal design',
  'design a hook',
  'architecture design',
  'system design',
];

export function isProposalPrompt(text: string): boolean {
  const lower = text.toLowerCase();
  return TRIGGERS.some((term) => lower.includes(term.toLowerCase()));
}

export function extractPrompt(event: GateEvent): string {
  const input = event.input ?? {};
  for (const key of ['prompt', 'user_prompt', 'message', 'text', 'content']) {
    const value = input[key];
    if (typeof value === 'string') return value;
  }
  return '';
}

export function isDesignTarget(event: GateEvent): boolean {
  const input = event.input ?? {};
  const target = String(input.file_path ?? input.path ?? input.target ?? '');
  if (!target) return false;
  const normalized = target.replaceAll('\\', '/').toLowerCase();
  return (
    normalized.includes('design.md') ||
    normalized.includes('proposal') ||
    normalized.includes('researchwrite') ||
    normalized.includes('proposal-guard/designs')
  );
}

export function readDesignHash(cwd: string): string | null {
  const file = path.join(cwd, '.proposal-guard', 'state.json');
  if (!fs.existsSync(file)) return null;
  const state = JSON.parse(fs.readFileSync(file, 'utf8')) as { design_hash?: string | null };
  return state.design_hash ?? null;
}

export function containsApprovalClaim(text: string): boolean {
  const phrases = ['验证通过', '审查通过', '已通过评审', 'approved by', 'passed review', '最终方案已验证'];
  return phrases.some((p) => text.toLowerCase().includes(p.toLowerCase()));
}
