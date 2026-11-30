import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { claudeOutput, codexOutput } from '../adapters/hook-output.js';
import { toolSucceeded } from '../adapters/tool-result.js';

type Handler = (...args: unknown[]) => unknown;

async function loadAdapter() {
  const url = pathToFileURL(path.resolve('hosts/dsh/index.js')).href;
  const mod = (await import(url)) as unknown as { apply: (ctx: unknown) => void };
  return mod;
}

function register(ctx: unknown, services: object = {}) {
  const handlers = new Map<string, Handler>();
  const fake = {
    on: (name: string, fn: Handler) => handlers.set(name, fn),
    logger: { warn() {}, debug() {} },
    ...services,
  };
  (ctx as { apply: (c: unknown) => void }).apply(fake);
  return handlers;
}

test('旧版 DSH 缺少 turnBoundaryOf 时，普通工具正常执行且真实裁决仍生效', async (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'proposal-guard-dsh-legacy-'));
  const hook = path.join(cwd, 'hook.cjs');
  fs.writeFileSync(hook, `
    const input = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    if (input.hook_event_name === 'PreToolUse' && input.tool_name === 'Write') {
      console.log(JSON.stringify({ kind: 'deny', reason: '真实裁决' }));
    } else if (input.hook_event_name === 'PostToolUse') {
      console.log(JSON.stringify({ kind: 'context', text: 'after ' + input.turn_id }));
    } else console.log(JSON.stringify({ kind: 'allow' }));
  `);
  const previous = process.env.PROPOSAL_GUARD_HOOK;
  process.env.PROPOSAL_GUARD_HOOK = hook;
  t.after(() => {
    if (previous === undefined) delete process.env.PROPOSAL_GUARD_HOOK;
    else process.env.PROPOSAL_GUARD_HOOK = previous;
    fs.rmSync(cwd, { recursive: true, force: true });
  });
  const handlers = register(await loadAdapter(), { agents: {} });
  const agent = { session: { header: { id: 'legacy', cwd } } };
  await handlers.get('agent/pre-step')!({ agent, turn: 7, messages: [] }, () => ({ kind: 'enter', messages: [] }));
  const exec = { name: 'Read', callId: 'read-1', arguments: { file_path: 'notes.txt' }, agent };
  const allowed = { kind: 'allow' };
  assert.equal(await handlers.get('tools/pre-execute')!(exec, () => allowed), allowed);
  const after = await handlers.get('tools/post-execute')!(exec, { isError: false }, () => ({ kind: 'pass' }));
  assert.match(JSON.stringify(after), /after 7/);
  assert.match(JSON.stringify(await handlers.get('tools/pre-execute')!({ ...exec, name: 'Write' }, () => allowed)), /真实裁决/);
});

test('DSH 仅为显式提案注入上下文，同轮续行一次并报告未完成', async (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'proposal-guard-dsh-'));
  const savedHook = process.env.PROPOSAL_GUARD_HOOK;
  process.env.PROPOSAL_GUARD_HOOK = path.resolve('dist/hook.js');
  t.after(() => {
    if (savedHook === undefined) delete process.env.PROPOSAL_GUARD_HOOK;
    else process.env.PROPOSAL_GUARD_HOOK = savedHook;
    fs.rmSync(cwd, { recursive: true, force: true });
  });
  const ctx = await loadAdapter();
  const handlers = register(ctx);
  const startup = handlers.get('agent/created');
  const prompt = handlers.get('agent/pre-step');
  const handler = handlers.get('agent/turn-stopping');
  assert.ok(startup);
  assert.ok(prompt);
  assert.ok(handler);
  assert.equal(handler.length, 1);
  const messages = [
    { role: 'user', content: [{ type: 'text', text: 'proposal-guard: start' }] },
    { role: 'user', source: { kind: 'plugin' }, content: [{ type: 'text', text: '补充资料' }] },
  ];
  const injected: unknown[] = [];
  const steered: unknown[] = [];
  const agent = {
    session: { header: { id: 'turn-stop-test', cwd } },
    inject: (message: unknown) => injected.push(message),
    steer: (message: unknown) => steered.push(message),
  };
  await startup({ agent, source: 'startup' });
  assert.equal(injected.length, 0);
  const step = await prompt({ agent, messages, turn: 1 }, () => ({ kind: 'enter', messages })) as { messages: unknown[] };
  assert.equal(step.messages.length, 3);
  assert.deepEqual(step.messages[0], messages[0]);
  await handler({ agent, turn: 1 });
  await handler({ agent, turn: 1 });
  assert.equal(steered.length, 1);
  assert.match(JSON.stringify(steered[0]), /research/);
  assert.equal(injected.length, 1);
  assert.match(JSON.stringify(injected[0]), /proposal-guard: continue/);
});

test('pre-execute 与 post-execute 保持中间件签名', async () => {
  const ctx = await loadAdapter();
  const handlers = register(ctx);
  assert.equal(handlers.get('tools/pre-execute')?.length, 2);
  assert.equal(handlers.get('tools/post-execute')?.length, 3);
});

test('DSH 配置和 Hook 故障保留宿主的问答与工具结果', async (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'proposal-guard-dsh-offline-'));
  const original = process.env.PROPOSAL_GUARD_HOOK;
  process.env.PROPOSAL_GUARD_HOOK = path.join(cwd, 'missing.cjs');
  t.after(() => {
    if (original === undefined) delete process.env.PROPOSAL_GUARD_HOOK;
    else process.env.PROPOSAL_GUARD_HOOK = original;
    fs.rmSync(cwd, { recursive: true, force: true });
  });
  const handlers = register(await loadAdapter(), { logger: {} });
  const agent = { session: { header: { id: 'offline', cwd } } };
  const step = { kind: 'enter', messages: [] };
  const messages = [{ role: 'user', content: [{ type: 'text', text: '普通问题' }] }];
  assert.equal(await handlers.get('agent/pre-step')!({ agent, messages, turn: 1 }, () => step), step);
  const exec = { name: 'Read', callId: 'read-1', arguments: {}, agent };
  const allowed = { kind: 'allow' };
  assert.equal(await handlers.get('tools/pre-execute')!(exec, () => allowed), allowed);
  const result = { kind: 'pass' };
  assert.equal(await handlers.get('tools/post-execute')!(exec, undefined, () => result), result);
  await handlers.get('agent/turn-stopping')!({ agent, turn: 1 });
});

test('原生协议保留 next_action，Stop 未完成只发提示', () => {
  const deny = { kind: 'deny', reason: '门禁拒绝', next_action: '运行 verify --final' } as const;
  assert.deepEqual(codexOutput('PreToolUse', deny), { decision: 'block', reason: '门禁拒绝\n下一步：运行 verify --final' });
  const incomplete = { kind: 'incomplete', reason: '仍未完成', next_action: 'proposal-guard: continue' } as const;
  const notice = { systemMessage: '仍未完成\n下一步：proposal-guard: continue' };
  assert.deepEqual(codexOutput('Stop', incomplete), notice);
  assert.deepEqual(claudeOutput('Stop', incomplete), notice);
  assert.deepEqual(claudeOutput('SessionStart', deny), { systemMessage: '门禁拒绝\n下一步：运行 verify --final' });
});

test('结果适配保留 Claude 原生失败、Codex 工具错误和 DSH 退出状态', () => {
  assert.equal(toolSucceeded('claude', 'PostToolUseFailure', { tool_name: 'Write' }), false);
  assert.equal(toolSucceeded('claude', 'PostToolUse', { tool_name: 'Bash', tool_response: { interrupted: true } }), false);
  assert.equal(toolSucceeded('claude', 'PostToolUse', { tool_name: 'Bash', tool_response: 'Exit code 2' }), false);
  assert.equal(toolSucceeded('claude', 'PostToolUse', { tool_name: 'Bash', tool_response: 'Command completed' }), undefined);
  assert.equal(toolSucceeded('claude', 'PostToolUse', { tool_name: 'Write', tool_response: 'File written' }), undefined);
  assert.equal(toolSucceeded('codex', 'PostToolUse', { tool_name: 'mcp__files__read', tool_response: { isError: true } }), false);
  assert.equal(toolSucceeded('codex', 'PostToolUse', {
    tool_name: 'Bash', tool_response: 'Chunk ID: 123\nWall time: 0.1 seconds\nProcess exited with code 1\nOutput:\n',
  }), false);
  assert.equal(toolSucceeded('dsh', 'PostToolUse', { success: false, tool_response: { isError: false } }), false);
});
