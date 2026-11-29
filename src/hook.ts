#!/usr/bin/env node
import fs from 'node:fs';
import type { Host } from './types.js';
import { normalizeEvent } from './core/util.js';
import { Gate } from './core/gate.js';
import { makeResult, mapClaudeEvent } from './adapters/hook-output.js';

function parseHost(argv: string[]): Host {
  const i = argv.indexOf('--host');
  const value = i >= 0 ? argv[i + 1] : undefined;
  if (value === 'claude' || value === 'codex' || value === 'dsh') return value;
  return 'claude';
}

function readStdin(): string {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

const host = parseHost(process.argv.slice(2));
const rawText = readStdin();
let raw: Record<string, unknown> = {};
try {
  raw = rawText.trim() ? (JSON.parse(rawText) as Record<string, unknown>) : {};
} catch {
  process.stdout.write(`${JSON.stringify({ decision: 'block', reason: 'hook 输入不是有效 JSON' })}\n`);
  process.exit(0);
}

const eventName = String(raw.hook_event_name ?? raw.event_name ?? 'PreToolUse');
const kind = mapClaudeEvent(eventName);
const event = normalizeEvent(host, { ...raw, kind: kind ?? 'action.before' }, process.cwd());
try {
  // 未知事件按 ask 处理：宿主升级新增的事件不能静默放行
  const decision = kind
    ? new Gate(event).handle()
    : { kind: 'ask' as const, reason: `宿主事件 ${eventName} 尚未覆盖，请确认本次操作。`, next_action: '确认后继续；若持续出现请更新适配器。' };
  const result = makeResult(host, eventName, decision);
  process.stdout.write(result.stdout);
  process.exit(result.exitCode);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stdout.write(`${JSON.stringify({ decision: 'block', reason: `门禁执行失败：${message}` })}\n`);
  process.exit(0);
}
