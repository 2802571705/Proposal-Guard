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
    JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'echo proposal-guard --host claude' }] }] } }, null, 2),
  );
  install({ host: 'claude', home: scratch });
  const claude = JSON.parse(fs.readFileSync(path.join(scratch, '.claude', 'settings.json'), 'utf8')) as {
    hooks: Record<string, unknown[]>;
  };
  assert.equal(claude.hooks['PreToolUse']!.length, 2);
  assert.ok(JSON.stringify(claude.hooks['PreToolUse']![0]).includes('echo proposal-guard'));
  assert.deepEqual(Object.keys(claude.hooks).sort(), ['PostToolUse', 'PreToolUse', 'SessionStart', 'Stop', 'UserPromptSubmit']);
  const backup = path.join(scratch, '.claude', 'settings.json.proposal-guard.bak');
  const original = fs.readFileSync(backup, 'utf8');
  install({ host: 'claude', home: scratch });
  assert.equal(fs.readFileSync(backup, 'utf8'), original);
  uninstall({ host: 'claude', home: scratch });
  const after = JSON.parse(fs.readFileSync(path.join(scratch, '.claude', 'settings.json'), 'utf8')) as {
    hooks: Record<string, unknown[]>;
  };
  assert.equal(after.hooks['PreToolUse']!.length, 1);
  assert.ok(JSON.stringify(after.hooks['PreToolUse']![0]).includes('echo proposal-guard'));
});

test('Codex 项目安装只写入项目 hooks.json', () => {
  const home = path.join(scratch, 'project-home');
  const project = path.join(scratch, 'project');
  fs.mkdirSync(project, { recursive: true });
  const cwd = process.cwd();
  try {
    process.chdir(project);
    const result = install({ host: 'codex', home, project: true, register: false });
    const file = path.join(project, '.codex', 'hooks.json');
    assert.ok(result.files.includes(file));
    assert.ok(fs.existsSync(file));
    assert.equal(fs.existsSync(path.join(home, '.codex', 'proposal-guard')), false);
    uninstall({ host: 'codex', home, project: true });
    assert.equal(fs.existsSync(file), false);
  } finally {
    process.chdir(cwd);
  }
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

test('DSH 重装及卸载保留已有同名依赖、模块目录和插件数据', () => {
  const home = path.join(scratch, 'dsh-owned');
  const plugin = '@proposal-assistant/dsh-gate';
  const profile = path.join(home, '.dsh', 'profiles', 'desktop');
  const link = path.join(profile, 'node_modules', plugin);
  const packageFile = path.join(profile, 'package.json');
  const original = { dependencies: { [plugin]: '1.2.3' }, dsh: { profile: { bundles: [plugin] } } };
  fs.mkdirSync(link, { recursive: true });
  fs.writeFileSync(path.join(link, 'keep.txt'), 'module');
  fs.writeFileSync(packageFile, JSON.stringify(original));
  const data = path.join(home, '.dsh', 'proposal-guard', 'plugin', 'keep.txt');
  fs.mkdirSync(path.dirname(data), { recursive: true });
  fs.writeFileSync(data, 'plugin data');

  install({ host: 'dsh', home });
  install({ host: 'dsh', home });
  uninstall({ host: 'dsh', home });

  assert.deepEqual(JSON.parse(fs.readFileSync(packageFile, 'utf8')), original);
  assert.equal(fs.readFileSync(path.join(link, 'keep.txt'), 'utf8'), 'module');
  assert.equal(fs.readFileSync(data, 'utf8'), 'plugin data');
});
