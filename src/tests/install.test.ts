import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { hookPath, install, installHash, uninstall } from '../install/install.js';
import { sha256 } from '../core/util.js';

const scratch = path.resolve('.scratch', `test-home-${process.pid}`);

test('Claude 安装保留用户原有 hook 且写入五个事件', () => {
  fs.rmSync(scratch, { recursive: true, force: true });
  fs.mkdirSync(path.join(scratch, '.claude'), { recursive: true });
  fs.writeFileSync(
    path.join(scratch, '.claude', 'settings.json'),
    JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'echo keep' }] }] } }, null, 2),
  );
  install({ host: 'claude', home: scratch });
  const claude = JSON.parse(fs.readFileSync(path.join(scratch, '.claude', 'settings.json'), 'utf8')) as {
    hooks: Record<string, unknown[]>;
  };
  assert.equal(claude.hooks['PreToolUse']!.length, 2);
  assert.ok(JSON.stringify(claude.hooks['PreToolUse']![0]).includes('echo keep'));
  assert.deepEqual(Object.keys(claude.hooks).sort(), ['PostToolUse', 'PreToolUse', 'SessionStart', 'Stop', 'UserPromptSubmit']);
  uninstall({ host: 'claude', home: scratch });
  const after = JSON.parse(fs.readFileSync(path.join(scratch, '.claude', 'settings.json'), 'utf8')) as {
    hooks: Record<string, unknown[]>;
  };
  assert.equal(after.hooks['PreToolUse']!.length, 1);
  assert.ok(JSON.stringify(after.hooks['PreToolUse']![0]).includes('echo keep'));
});

test('Codex 安装写出插件包、marketplace 与 PreToolUse matcher', () => {
  const home = path.join(scratch, 'codex');
  const result = install({ host: 'codex', home, register: false });
  const root = path.join(home, '.codex', 'proposal-guard');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, '.codex-plugin', 'plugin.json'), 'utf8')) as {
    hooks: string;
  };
  assert.equal(manifest.hooks, './hooks/codex-hooks.json');
  const hooks = JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'codex-hooks.json'), 'utf8')) as {
    hooks: Record<string, Array<{ matcher?: string }>>;
  };
  assert.equal(hooks.hooks.PreToolUse?.[0]?.matcher, '*');
  const marketplace = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'marketplace.json'), 'utf8')) as {
    plugins: Array<{ name: string; source: string }>;
  };
  assert.equal(marketplace.plugins[0]?.name, 'proposal-guard');
  assert.equal(marketplace.plugins[0]?.source, './');
  assert.equal(result.install_hash, installHash());
});

test('DSH 安装接入 profile 的依赖、bundles 与 junction', () => {
  const home = path.join(scratch, 'dsh');
  const profileDir = path.join(home, '.dsh', 'profiles', 'desktop');
  fs.mkdirSync(profileDir, { recursive: true });
  fs.writeFileSync(
    path.join(profileDir, 'package.json'),
    JSON.stringify({ name: 'profile', dependencies: {}, dsh: { profile: { bundles: ['@dsh-external/dsh-super-injector'] } } }),
  );
  const target = path.join(home, '.dsh', 'proposal-guard', 'plugin');
  const result = install({ host: 'dsh', home });
  const pkg = JSON.parse(fs.readFileSync(path.join(profileDir, 'package.json'), 'utf8')) as {
    dependencies: Record<string, string>;
    dsh: { profile: { bundles: string[] } };
  };
  assert.equal(pkg.dependencies['@proposal-assistant/dsh-gate'], `link:${target}`);
  assert.ok(pkg.dsh.profile.bundles.includes('@proposal-assistant/dsh-gate'));
  assert.ok(fs.existsSync(path.join(profileDir, 'node_modules', '@proposal-assistant', 'dsh-gate', 'index.js')));
  assert.equal(result.install_hash, installHash());
  const removed = uninstall({ host: 'dsh', home });
  assert.ok(removed.some((item) => item.endsWith('package.json')));
  assert.equal(fs.existsSync(target), false);
});

test('安装哈希与 doctor 使用同一份 hook 文件', () => {
  assert.equal(installHash(), sha256(fs.readFileSync(hookPath())));
});
