import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { install, uninstall } from '../install/install.js';

const root = path.resolve('.scratch', `test-home-${process.pid}`);

test('三宿主安装与卸载保留用户原有 hook', () => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(path.join(root, '.claude'), { recursive: true });
  fs.writeFileSync(
    path.join(root, '.claude', 'settings.json'),
    JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'echo keep' }] }] } }, null, 2),
  );

  const result = install({ host: 'all', home: root });
  assert.deepEqual(result.hosts, ['claude', 'codex', 'dsh']);
  const claude = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8'));
  assert.equal(claude.hooks.PreToolUse.length, 2);
  assert.ok(JSON.stringify(claude.hooks.PreToolUse[0]).includes('echo keep'));

  const codex = JSON.parse(fs.readFileSync(path.join(root, '.codex', 'hooks.json'), 'utf8'));
  assert.ok(JSON.stringify(codex.hooks.PreToolUse).includes('--host codex'));

  assert.ok(fs.existsSync(path.join(root, '.dsh', 'proposal-guard', 'plugin', 'index.js')));
  const config = JSON.parse(fs.readFileSync(path.join(root, '.dsh', 'proposal-guard', 'config.json'), 'utf8'));
  assert.ok(fs.existsSync(config.hookPath));

  const removed = uninstall({ host: 'all', home: root });
  assert.ok(removed.length >= 3);
  const after = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8'));
  assert.equal(after.hooks.PreToolUse.length, 1);
  assert.ok(JSON.stringify(after.hooks.PreToolUse[0]).includes('echo keep'));
  assert.equal(fs.existsSync(path.join(root, '.dsh', 'proposal-guard')), false);

  fs.rmSync(root, { recursive: true, force: true });
});
