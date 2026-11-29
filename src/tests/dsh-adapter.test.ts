import assert from 'node:assert/strict';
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

test('turn-stopping 监听器只接收一个参数并正常返回', async () => {
  process.env.PROPOSAL_GUARD_HOOK = path.resolve('dist/hook.js');
  const ctx = await loadAdapter();
  const handlers = register(ctx);
  const handler = handlers.get('agent/turn-stopping');
  assert.ok(handler);
  assert.equal(handler.length, 1);
  const result = await handler({
    agent: { session: { id: 'turn-stop-test', header: { cwd: process.cwd() } } },
    turn: { id: 'turn-1' },
    signal: null,
  });
  assert.equal(result, undefined);
});

test('pre-execute 与 post-execute 保持中间件签名', async () => {
  process.env.PROPOSAL_GUARD_HOOK = path.resolve('dist/hook.js');
  const ctx = await loadAdapter();
  const handlers = register(ctx);
  assert.equal(handlers.get('tools/pre-execute')?.length, 2);
  assert.equal(handlers.get('tools/post-execute')?.length, 3);
});
