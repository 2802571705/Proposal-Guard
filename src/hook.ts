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

const host = parseHost(process.argv.slice(2));
let eventName: string | undefined;
try {
  const text = fs.readFileSync(0, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('hook 输入不是有效 JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('hook 输入必须是 JSON 对象');
  }
  const raw = parsed as Record<string, unknown>;
  const name = raw.hook_event_name ?? raw.event_name;
  const kind = typeof name === 'string' ? mapClaudeEvent(name) : undefined;
  if (typeof name !== 'string' || !kind) throw new Error('hook 事件缺失或不受支持');
  eventName = name;
  if (raw.cwd !== undefined && (typeof raw.cwd !== 'string' || !raw.cwd.trim())) {
    throw new Error('hook 工作目录无效');
  }
  if (kind === 'action.before' || kind === 'action.after') {
    const tool = raw.tool_name ?? raw.tool;
    if (typeof tool !== 'string' || !tool.trim()) throw new Error('hook 工具名称无效');
  }
  const event = normalizeEvent(host, { ...raw, kind }, process.cwd());
  const decision = new Gate(event).handle();
  const result = makeResult(host, eventName, decision);
  process.stdout.write(result.stdout);
  process.exitCode = result.exitCode;
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  const reason = `门禁执行失败：${message}`;
  if (eventName || host === 'dsh') {
    const result = makeResult(host, eventName ?? '', { kind: 'deny', reason });
    process.stdout.write(result.stdout);
    process.exitCode = result.exitCode;
  } else {
    // There is no event name for a hook-specific response on malformed input.
    process.stderr.write(`${reason}\n`);
    process.exitCode = 2;
  }
}
