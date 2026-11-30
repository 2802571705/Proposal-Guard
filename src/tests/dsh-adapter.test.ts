import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

type Handler = (...args: unknown[]) => unknown;

async function loadAdapter() {
  const url = pathToFileURL(path.resolve('hosts/dsh/index.js')).href;
  const mod = (await import(url)) as unknown as { apply: (ctx: unknown) => void };
  return mod;
}

function register(ctx: unknown) {
  const handlers = new Map<string, Handler>();
  const fake = {
    on: (name: string, fn: Handler) => handlers.set(name, fn),
  };
  (ctx as { apply: (c: unknown) => void }).apply(fake);
  return handlers;
}

test('DSH 在启动与用户提示时注入上下文，并在同一轮次最多续行一次', async (t) => {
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
  const messages = [{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '请设计一个 hook 方案' }] }];
  const injected: unknown[] = [];
  const steered: unknown[] = [];
  const agent = {
    session: { header: { id: 'turn-stop-test', cwd } },
    inject: (message: unknown) => injected.push(message),
    steer: (message: unknown) => steered.push(message),
  };
  await startup({ agent, source: 'startup' });
  assert.equal(injected.length, 1);
  const step = await prompt({ agent, messages, turn: 1 }, () => ({ kind: 'enter', messages })) as { messages: unknown[] };
  assert.equal(step.messages.length, 2);
  assert.deepEqual(step.messages[0], messages[0]);
  await handler({ agent, turn: 1 });
  await handler({ agent, turn: 1 });
  assert.equal(steered.length, 1);
  assert.match(JSON.stringify(steered[0]), /research/);
});

test('pre-execute 与 post-execute 保持中间件签名', async () => {
  const ctx = await loadAdapter();
  const handlers = register(ctx);
  assert.equal(handlers.get('tools/pre-execute')?.length, 2);
  assert.equal(handlers.get('tools/post-execute')?.length, 3);
});
