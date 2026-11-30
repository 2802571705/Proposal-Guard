import fs from 'node:fs';
import path from 'node:path';
import type { GateEvent } from '../types.js';
import { projectPaths } from './util.js';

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

export function eventPaths(event: GateEvent): string[] {
  const input = event.input ?? {};
  const targets = [input.file_path, input.path, input.target]
    .filter((value): value is string => typeof value === 'string' && value.length > 0);
  if (event.tool?.toLowerCase() === 'apply_patch') {
    const patch = input.command ?? input.patch ?? input.text;
    if (typeof patch === 'string') {
      const headers = /^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm;
      for (const match of patch.matchAll(headers)) targets.push(match[1]!);
    }
  }
  return [...new Set(targets.map((target) => path.resolve(event.cwd, target)))];
}

export function isDesignTarget(event: GateEvent): boolean {
  const targets = eventPaths(event);
  if (targets.length === 0) return false;
  const designs = projectPaths(event.cwd).designs;
  return targets.some((target) => {
    const relative = path.relative(designs, target);
    return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
  });
}

// Only direct commands with message/sign-off options can use the verified staged tree.
// Other commit forms need a separate verification path.
export function commitMode(event: GateEvent): 'staged' | 'unsupported' | null {
  if (event.tool_class === 'commit') return 'unsupported';
  const input = event.input ?? {};
  const command = input.command ?? input.cmd ?? input.text;
  if (event.tool_class !== 'exec' || typeof command !== 'string') return null;

  const words = command.match(/(?:"[^"\r\n]*"|'[^'\r\n]*'|[^"' \t\r\n;&|()])+|[;&|()\r\n]/g) ?? [];
  const hasCommit = words.some((word, index) => {
    const executable = word.replace(/^["']|["']$/g, '').split(/[/\\]/).at(-1);
    if (!/^git(?:\.exe)?$/i.test(executable ?? '')) return false;
    for (let cursor = index + 1; cursor < words.length; cursor += 1) {
      const arg = words[cursor]!.replace(/^["']|["']$/g, '');
      if (['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env'].includes(arg)) {
        cursor += 1;
      } else if (!arg.startsWith('-')) {
        return arg === 'commit';
      }
    }
    return false;
  });
  if (!hasCommit) return null;

  const safeMessage = /(?:"[^"\x24\x60\\%!;\r\n]*"|'[^'\x24\x60\\%!;\r\n]*'|[\p{L}\p{N}._:@,+/][\p{L}\p{N}._:@,+/-]*)/u.source;
  const safeCommit = new RegExp(
    '^git[ \\t]+commit(?:[ \\t]+(?:(?:-m|--message)[ \\t]+' + safeMessage +
    '|--message=' + safeMessage + '|-s|--signoff|--no-signoff|--quiet|-q))*[ \\t]*$', 'u',
  );
  const workdir = input.workdir ?? input.cwd;
  if (workdir !== undefined && (typeof workdir !== 'string' || path.relative(event.cwd, path.resolve(event.cwd, workdir)))) {
    return 'unsupported';
  }
  return safeCommit.test(command.trim()) ? 'staged' : 'unsupported';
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
