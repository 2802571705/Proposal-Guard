import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Host } from '../types.js';
import { sha256, writeJson } from '../core/util.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.resolve(HERE, '..', 'hook.js');
const PLUGIN_PACKAGE = '@proposal-assistant/dsh-gate';

const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop'];

export interface InstallOptions {
  host: Host | 'all';
  project?: boolean;
  home?: string;
  profile?: string;
  register?: boolean;
}

export interface InstallResult {
  hosts: Host[];
  files: string[];
  install_hash: string;
  notes: string[];
}

export function hookPath(): string {
  return HOOK;
}

export function installHash(): string {
  return sha256(fs.readFileSync(HOOK));
}

export function hookCommand(host: Host): string {
  const quote = process.platform === 'win32' ? '"' : '';
  return `${quote}${process.execPath}${quote} ${quote}${HOOK}${quote} --host ${host}`;
}

function entry(host: Host, matcher?: string) {
  const block: Record<string, unknown> = {
    hooks: [
      {
        type: 'command',
        command: hookCommand(host),
        timeout: 600,
      },
    ],
  };
  if (matcher) block.matcher = matcher;
  return block;
}

function projectFile(home: string, host: Host, project: boolean, name: string): string {
  return project ? path.join(process.cwd(), `.${host}`, name) : path.join(home, `.${host}`, name);
}

function mergeHooks(file: string, blocks: Record<string, unknown[]>): void {
  let existing: Record<string, unknown> = {};
  if (fs.existsSync(file)) {
    const original = fs.readFileSync(file, 'utf8');
    existing = original.trim() ? (JSON.parse(original) as Record<string, unknown>) : {};
    fs.writeFileSync(`${file}.proposal-guard.bak`, original);
  }
  const current = (existing.hooks ?? {}) as Record<string, unknown[]>;
  for (const [event, entries] of Object.entries(blocks)) {
    const kept = (current[event] ?? []).filter((item) => !JSON.stringify(item).includes('proposal-guard'));
    current[event] = [...kept, ...entries];
  }
  existing.hooks = current;
  writeJson(file, existing);
}

function claudeBlocks(): Record<string, unknown[]> {
  const blocks: Record<string, unknown[]> = {};
  for (const event of EVENTS) blocks[event] = [entry('claude', event === 'PreToolUse' ? '*' : undefined)];
  return blocks;
}

function codexHookDocument(): unknown {
  const hooks: Record<string, unknown[]> = {};
  for (const event of EVENTS) hooks[event] = [entry('codex', event === 'PreToolUse' ? '*' : undefined)];
  return {
    description: 'Proposal Guard：设计提案门禁（检索、技能、评审、裁决、提交校验）',
    hooks,
  };
}

function writeCodexPlugin(home: string): { root: string; files: string[] } {
  const root = path.join(home, '.codex', 'proposal-guard');
  const files: string[] = [];
  const marketplace = {
    name: 'proposal-guard',
    owner: { name: 'Proposal Guard' },
    metadata: { description: '本地 marketplace：Proposal Guard 提案门禁插件' },
    plugins: [
      {
        name: 'proposal-guard',
        source: './',
        description: '设计提案门禁：检索复用、结构化设计包、冷会话评审、裁决与提交校验。',
      },
    ],
  };
  const manifest = {
    name: 'proposal-guard',
    version: '0.1.0',
    description: '设计提案门禁：检索复用、结构化设计包、冷会话评审、裁决与提交校验。',
    author: { name: 'Proposal Guard' },
    license: 'MIT',
    keywords: ['codex', 'proposal', 'design-gate', 'guardrail'],
    hooks: './hooks/codex-hooks.json',
    interface: {
      displayName: 'Proposal Guard（提案门禁）',
      shortDescription: '设计提案前先检索、成包、评审、裁决。',
      longDescription:
        'Proposal Guard 在本地运行：设计任何方案前强制完成开源检索、nature-skills 调用、结构化设计包与两名冷会话评审，提交前核对设计哈希与裁决。',
      developerName: 'Proposal Guard',
      category: 'Productivity',
      capabilities: ['Local', 'Guardrail'],
    },
  };
  for (const [rel, content] of [
    [path.join('.claude-plugin', 'marketplace.json'), marketplace],
    [path.join('.codex-plugin', 'plugin.json'), manifest],
    [path.join('hooks', 'codex-hooks.json'), codexHookDocument()],
  ] as const) {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeJson(file, content);
    files.push(file);
  }
  return { root, files };
}

function codexCli(args: string[]): void {
  const quoted = args.map((arg) => `"${arg}"`).join(' ');
  execFileSync(`codex${process.platform === 'win32' ? '.cmd' : ''} ${quoted}`, {
    encoding: 'utf8',
    timeout: 120_000,
    stdio: 'pipe',
    shell: true,
  });
}

function registerCodex(root: string, notes: string[]): void {
  try {
    codexCli(['plugin', 'marketplace', 'add', root]);
  } catch (error) {
    notes.push(`codex marketplace 注册失败：${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  try {
    codexCli(['plugin', 'add', 'proposal-guard@proposal-guard']);
    notes.push('已在 codex 中启用插件；首次运行需在 /hooks 中确认信任。');
  } catch (error) {
    notes.push(`codex 插件启用失败：${error instanceof Error ? error.message : String(error)}`);
  }
}

function wireDshProfile(home: string, pluginTarget: string, profile: string | undefined, notes: string[]): string[] {
  const files: string[] = [];
  const name = profile ?? process.env.DSH_PROFILE ?? 'desktop';
  const profileDir = path.join(home, '.dsh', 'profiles', name);
  const pkgFile = path.join(profileDir, 'package.json');
  if (!fs.existsSync(pkgFile)) {
    notes.push(`未找到 DSH profile ${name}，跳过自动接线（配置已写入 ~/.dsh/proposal-guard）。`);
    return files;
  }
  const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8')) as {
    dependencies?: Record<string, string>;
    dsh?: { profile?: { bundles?: string[] } };
  };
  pkg.dependencies = { ...(pkg.dependencies ?? {}), [PLUGIN_PACKAGE]: `link:${pluginTarget}` };
  const bundles = pkg.dsh?.profile?.bundles ?? [];
  pkg.dsh = { ...(pkg.dsh ?? {}), profile: { ...(pkg.dsh?.profile ?? {}), bundles: [...new Set([...bundles, PLUGIN_PACKAGE])] } };
  writeJson(pkgFile, pkg);
  files.push(pkgFile);
  const link = path.join(profileDir, 'node_modules', PLUGIN_PACKAGE);
  fs.mkdirSync(path.dirname(link), { recursive: true });
  const current = fs.existsSync(link) ? fs.readlinkSync(link) : null;
  if (current !== pluginTarget) {
    if (fs.existsSync(link)) fs.rmdirSync(link);
    fs.symlinkSync(pluginTarget, link, process.platform === 'win32' ? 'junction' : 'dir');
    files.push(link);
  }
  notes.push(`DSH profile ${name} 已接线；重启 DSH 后由 bundles 装配插件。`);
  return files;
}

export function install(opts: InstallOptions): InstallResult {
  const home = opts.home ?? os.homedir();
  const hosts: Host[] = opts.host === 'all' ? ['claude', 'codex', 'dsh'] : [opts.host];
  const files: string[] = [];
  const notes: string[] = [];
  if (hosts.includes('claude')) {
    const file = projectFile(home, 'claude', opts.project ?? false, 'settings.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    mergeHooks(file, claudeBlocks());
    files.push(file);
  }
  if (hosts.includes('codex')) {
    // codex 的钩子只从插件加载，裸 hooks.json 不生效，因此写到插件包并注册 marketplace
    const plugin = writeCodexPlugin(home);
    files.push(...plugin.files);
    const legacy = projectFile(home, 'codex', opts.project ?? false, 'hooks.json');
    if (fs.existsSync(legacy)) notes.push(`保留旧的 ${legacy}（codex 不读取该文件）。`);
    if (opts.register === false) notes.push('已跳过 codex 注册（--no-register）。');
    else registerCodex(plugin.root, notes);
  }
  if (hosts.includes('dsh')) {
    const dir = path.join(home, '.dsh', 'proposal-guard');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'hooks.json');
    writeJson(file, {
      host: 'dsh',
      hook: HOOK,
      events: ['agent/session-start', 'agent/pre-step', 'tools/pre-execute', 'tools/post-execute', 'agent/turn-stopping'],
    });
    const pluginTarget = path.join(dir, 'plugin');
    const pluginSource = path.resolve(HERE, '..', '..', 'hosts', 'dsh');
    fs.rmSync(pluginTarget, { recursive: true, force: true });
    fs.cpSync(pluginSource, pluginTarget, { recursive: true });
    writeJson(path.join(dir, 'config.json'), { hookPath: HOOK });
    files.push(file, path.join(dir, 'config.json'));
    files.push(...wireDshProfile(home, pluginTarget, opts.profile, notes));
  }
  return { hosts, files, install_hash: installHash(), notes };
}

export function uninstall(opts: InstallOptions): string[] {
  const home = opts.home ?? os.homedir();
  const removed: string[] = [];
  const targets: Array<[Host, string]> = [];
  if (opts.host === 'all' || opts.host === 'claude') {
    targets.push(['claude', projectFile(home, 'claude', opts.project ?? false, 'settings.json')]);
  }
  if (opts.host === 'all' || opts.host === 'codex') {
    targets.push(['codex', projectFile(home, 'codex', opts.project ?? false, 'hooks.json')]);
  }
  for (const [host, file] of targets) {
    if (!fs.existsSync(file)) continue;
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    const hooks = (data.hooks ?? {}) as Record<string, unknown[]>;
    for (const event of Object.keys(hooks)) {
      hooks[event] = hooks[event]!.filter((item) => !JSON.stringify(item).includes(`--host ${host}`));
      if (hooks[event]!.length === 0) delete hooks[event];
    }
    data.hooks = hooks;
    writeJson(file, data);
    removed.push(file);
  }
  if (opts.host === 'all' || opts.host === 'codex') {
    try {
      codexCli(['plugin', 'remove', 'proposal-guard']);
      removed.push('codex plugin proposal-guard');
    } catch (error) {
      removed.push(`codex plugin remove 失败：${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      codexCli(['plugin', 'marketplace', 'remove', 'proposal-guard']);
      removed.push('codex marketplace proposal-guard');
    } catch (error) {
      removed.push(`codex marketplace remove 失败：${error instanceof Error ? error.message : String(error)}`);
    }
    const pluginRoot = path.join(home, '.codex', 'proposal-guard');
    if (fs.existsSync(pluginRoot)) {
      fs.rmSync(pluginRoot, { recursive: true, force: true });
      removed.push(pluginRoot);
    }
  }
  if (opts.host === 'all' || opts.host === 'dsh') {
    const dir = path.join(home, '.dsh', 'proposal-guard');
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
      removed.push(dir);
    }
    const name = opts.profile ?? process.env.DSH_PROFILE ?? 'desktop';
    const profileDir = path.join(home, '.dsh', 'profiles', name);
    const pkgFile = path.join(profileDir, 'package.json');
    const link = path.join(profileDir, 'node_modules', PLUGIN_PACKAGE);
    if (fs.existsSync(pkgFile)) {
      const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8')) as {
        dependencies?: Record<string, string>;
        dsh?: { profile?: { bundles?: string[] } };
      };
      if (pkg.dependencies?.[PLUGIN_PACKAGE]) delete pkg.dependencies[PLUGIN_PACKAGE];
      const bundles = pkg.dsh?.profile?.bundles?.filter((item) => item !== PLUGIN_PACKAGE);
      if (pkg.dsh?.profile && bundles) pkg.dsh.profile.bundles = bundles;
      writeJson(pkgFile, pkg);
      removed.push(pkgFile);
    }
    if (fs.existsSync(link)) {
      fs.rmdirSync(link);
      removed.push(link);
    }
  }
  return removed;
}
