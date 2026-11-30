import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import type { Host } from '../types.js';
import { readJsonIfExists, sha256, writeJson } from '../core/util.js';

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
  if (process.platform === 'win32') {
    const quote = (arg: string) => `'${arg.replaceAll("'", "''")}'`;
    const script = `& ${quote(process.execPath)} ${quote(HOOK)} --host ${host}; exit $LASTEXITCODE`;
    // A bare command name and an encoded argument work in both cmd.exe and PowerShell.
    return `powershell.exe -NoProfile -NonInteractive -EncodedCommand ${Buffer.from(script, 'utf16le').toString('base64')}`;
  }
  const quote = (arg: string) => `'${arg.replaceAll("'", "'\\''")}'`;
  return `${quote(process.execPath)} ${quote(HOOK)} --host ${host}`;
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

type Hooks = Record<string, unknown[]>;

class Changes {
  private undo: Array<() => void> = [];

  replace(file: string, content: Buffer | undefined): void {
    const status = fs.lstatSync(file, { throwIfNoEntry: false });
    if (status && !status.isFile()) throw new Error(`不能修改非普通文件 ${file}`);
    const before = status ? fs.readFileSync(file) : undefined;
    if (content?.equals(before ?? Buffer.alloc(0)) && before !== undefined) return;
    const write = (value: Buffer | undefined) => {
      if (value === undefined) fs.rmSync(file, { force: true });
      else {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const temporary = `${file}.${process.pid}.proposal-guard.tmp`;
        fs.writeFileSync(temporary, value, { mode: status?.mode, flag: 'wx' });
        try {
          fs.renameSync(temporary, file);
        } finally {
          fs.rmSync(temporary, { force: true });
        }
      }
    };
    write(content);
    this.undo.push(() => write(before));
  }

  json(file: string, value: unknown): void {
    this.replace(file, Buffer.from(`${JSON.stringify(value, null, 2)}\n`));
  }

  link(file: string, target: string): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.symlinkSync(target, file, process.platform === 'win32' ? 'junction' : 'dir');
    this.undo.push(() => fs.unlinkSync(file));
  }

  unlink(file: string, target: string): void {
    fs.unlinkSync(file);
    this.undo.push(() => fs.symlinkSync(target, file, process.platform === 'win32' ? 'junction' : 'dir'));
  }

  rollback(): string[] {
    const failures: string[] = [];
    for (const undo of this.undo.reverse()) {
      try { undo(); } catch (error) { failures.push(String(error)); }
    }
    return failures;
  }
}

interface HookOwnership {
  createdFile: boolean;
  createdHooks: boolean;
  emptyEvents: string[];
  entries: Hooks;
}

function updateHooks(file: string, host: Host, installing: boolean, changes: Changes): boolean {
  const ownershipFile = `${file}.proposal-guard.json`;
  const prior = readJsonIfExists<HookOwnership>(ownershipFile);
  const original = fs.existsSync(file) ? fs.readFileSync(file) : undefined;
  if (!installing && !original && !prior) return false;
  const data: Record<string, unknown> = original?.toString('utf8').trim() ? JSON.parse(original.toString('utf8')) : {};
  const hooks = { ...((data.hooks ?? {}) as Hooks) };
  const next: HookOwnership = prior ?? {
    createdFile: !original,
    createdHooks: data.hooks === undefined,
    emptyEvents: Object.keys(hooks).filter((event) => hooks[event]?.length === 0),
    entries: {},
  };
  const entries: Hooks = {};
  const quote = process.platform === 'win32' ? '"' : '';
  const legacyCommand = `${quote}${process.execPath}${quote} ${quote}${HOOK}${quote} --host ${host}`;
  const before = { ...hooks };
  for (const event of EVENTS) {
    const matcher = event === 'PreToolUse' ? '*' : undefined;
    const legacy = { ...(matcher && { matcher }), hooks: [{ type: 'command', command: legacyCommand, timeout: 600 }] };
    const owned = prior?.entries[event]?.[0] ?? (!prior ? legacy : undefined);
    const kept = [...(hooks[event] ?? [])];
    const position = owned === undefined ? -1 : kept.findLastIndex((block) => isDeepStrictEqual(block, owned));
    if (position !== -1) kept.splice(position, 1);
    if (installing) {
      const block = entry(host, matcher);
      if (!kept.some((userBlock) => isDeepStrictEqual(userBlock, block))) {
        kept.push(block);
        entries[event] = [block];
      }
    }
    if (kept.length || next.emptyEvents?.includes(event)) hooks[event] = kept;
    else if (position !== -1) delete hooks[event];
  }
  const updated = !isDeepStrictEqual(before, hooks);
  if (updated) {
    const backup = `${file}.proposal-guard.bak`;
    if (original && installing && !fs.existsSync(backup)) changes.replace(backup, original);
    if (Object.keys(hooks).length || !next.createdHooks) data.hooks = hooks;
    else delete data.hooks;
    if (!installing && next.createdFile && !Object.keys(data).length) changes.replace(file, undefined);
    else changes.json(file, data);
  }
  if (installing) changes.json(ownershipFile, { ...next, entries });
  else if (prior) changes.replace(ownershipFile, undefined);
  return updated;
}

function codexHookDocument(): unknown {
  const hooks: Record<string, unknown[]> = {};
  for (const event of EVENTS) hooks[event] = [entry('codex', event === 'PreToolUse' ? '*' : undefined)];
  return {
    description: 'Proposal Guard：设计提案门禁（检索、技能、评审、裁决、提交校验）',
    hooks,
  };
}

type OwnedFiles = Record<string, string>;
const CODEX_FILES = ['.claude-plugin/marketplace.json', '.codex-plugin/plugin.json', 'hooks/codex-hooks.json'];
const DSH_FILES = ['hooks.json', 'config.json', 'plugin/package.json', 'plugin/index.js', 'plugin/lib/index.js'];

function managedPath(root: string, name: string): string {
  const file = path.join(root, name);
  let dir = path.dirname(file);
  for (;;) {
    const status = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (status && !status.isDirectory()) throw new Error(`不能通过非普通目录管理插件文件 ${dir}`);
    if (dir === root) return file;
    dir = path.dirname(dir);
  }
}

function installFile(changes: Changes, root: string, name: string, content: Buffer, owned: OwnedFiles): void {
  const file = managedPath(root, name);
  const before = fs.existsSync(file) ? fs.readFileSync(file) : undefined;
  if (before && !owned[name] && before.equals(content)) return;
  if (before && sha256(before) !== owned[name]) throw new Error(`已存在未受管理的文件 ${file}`);
  changes.replace(file, content);
  owned[name] = sha256(content);
}

function jsonBytes(value: unknown): Buffer {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
}

function removeFiles(changes: Changes, root: string, names: string[], owned: OwnedFiles, removed: string[]): void {
  const directories = new Set<string>();
  for (const name of names) {
    if (!owned[name]) continue;
    const file = managedPath(root, name);
    if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() || sha256(fs.readFileSync(file)) !== owned[name]) continue;
    changes.replace(file, undefined);
    removed.push(file);
    for (let dir = path.dirname(file); dir !== root; dir = path.dirname(dir)) directories.add(dir);
  }
  for (const dir of [...directories].sort((a, b) => b.length - a.length)) {
    if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
  }
}

interface CodexOwnership {
  files: OwnedFiles;
  marketplace?: boolean;
  plugin?: boolean;
}

function writeCodexPlugin(root: string, ownership: CodexOwnership, changes: Changes): string[] {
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
    version: JSON.parse(fs.readFileSync(path.resolve(HERE, '..', '..', 'package.json'), 'utf8')).version,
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
  const documents = [marketplace, manifest, codexHookDocument()];
  return CODEX_FILES.map((name, index) => {
    installFile(changes, root, name, jsonBytes(documents[index]), ownership.files);
    return path.join(root, name);
  });
}

function codexCli(home: string, args: string[]): string {
  let command = 'codex';
  if (process.platform === 'win32') {
    command = 'codex.exe';
    for (const dir of (process.env.Path ?? '').split(path.delimiter).filter(Boolean)) {
      const executable = path.join(dir, 'codex.exe');
      if (fs.existsSync(executable)) {
        command = executable;
        break;
      }
      const npmCli = path.join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
      if (fs.existsSync(npmCli)) {
        command = process.execPath;
        args = [npmCli, ...args];
        break;
      }
    }
  }
  return execFileSync(command, args, {
    encoding: 'utf8',
    timeout: 120_000,
    stdio: 'pipe',
    env: { ...process.env, CODEX_HOME: home },
  });
}

function codexMarketplace(home: string): { name: string; root: string } | undefined {
  const { marketplaces } = JSON.parse(codexCli(home, ['plugin', 'marketplace', 'list', '--json'])) as {
    marketplaces: Array<{ name: string; root: string }>;
  };
  return marketplaces.find(({ name }) => name === 'proposal-guard');
}

function codexPluginInstalled(home: string): boolean {
  const { installed } = JSON.parse(codexCli(home, ['plugin', 'list', '--json', '--marketplace', 'proposal-guard'])) as {
    installed: Array<{ pluginId: string }>;
  };
  return installed.some(({ pluginId }) => pluginId === 'proposal-guard@proposal-guard');
}

function registerCodex(root: string, home: string, ownership: CodexOwnership, notes: string[]): void {
  const file = path.join(root, 'ownership.json');
  try {
    const existing = codexMarketplace(home);
    if (existing && path.resolve(existing.root) !== root) throw new Error('存在其他同名 codex marketplace');
    if (!existing) {
      codexCli(home, ['plugin', 'marketplace', 'add', root]);
      ownership.marketplace = true;
      writeJson(file, ownership);
    }
    if (!codexPluginInstalled(home)) {
      codexCli(home, ['plugin', 'add', 'proposal-guard@proposal-guard']);
      ownership.plugin = true;
      writeJson(file, ownership);
    }
    notes.push('已在 codex 中启用插件；首次运行需在 /hooks 中确认信任。');
  } catch (error) {
    notes.push(`Codex 插件文件已写入，注册未完成（marketplace 由本次安装管理：${ownership.marketplace === true}）：${String(error)}`);
  }
}

interface DshProfile {
  dependencies?: Record<string, string>;
  dsh?: { profile?: { bundles?: string[] } };
}

interface DshWiring {
  dependency: boolean;
  bundles: boolean;
  link: boolean;
  createdDependencies: boolean;
  createdDsh: boolean;
  createdProfile: boolean;
  createdBundles: boolean;
}

interface DshOwnership {
  files: OwnedFiles;
  profiles: Record<string, DshWiring>;
}

function dshProfile(home: string, name: string): { pkgFile: string; link: string } {
  if (name === '.' || name === '..' || !name || /[\\/]/.test(name)) throw new Error('DSH profile 名称无效');
  const dir = path.join(home, '.dsh', 'profiles', name);
  return { pkgFile: path.join(dir, 'package.json'), link: path.join(dir, 'node_modules', PLUGIN_PACKAGE) };
}

function pointsAt(link: string, target: string): boolean {
  return !!fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()
    && path.resolve(path.dirname(link), fs.readlinkSync(link)) === target;
}

function wireDshProfile(home: string, target: string, name: string, ownership: DshOwnership, changes: Changes, notes: string[]): string[] {
  const { pkgFile, link } = dshProfile(home, name);
  const pkg = readJsonIfExists<DshProfile>(pkgFile);
  if (!pkg) {
    notes.push('未找到 DSH profile ' + name + '，已准备插件文件，跳过自动接线。');
    return [];
  }
  const dependency = pkg.dependencies?.[PLUGIN_PACKAGE];
  const linkExists = fs.lstatSync(link, { throwIfNoEntry: false });
  if ((dependency !== undefined && dependency !== 'link:' + target) || (linkExists && !pointsAt(link, target))) {
    notes.push('DSH profile ' + name + ' 已有同名依赖或模块，保留现有插件接线。');
    return [];
  }
  const bundles = pkg.dsh?.profile?.bundles;
  const original = Object.hasOwn(ownership.profiles, name) ? ownership.profiles[name] : undefined;
  const wiring = original ?? {
    dependency: false, bundles: false, link: false,
    createdDependencies: pkg.dependencies === undefined,
    createdDsh: pkg.dsh === undefined,
    createdProfile: pkg.dsh?.profile === undefined,
    createdBundles: bundles === undefined,
  };
  const files: string[] = [];
  if (!linkExists) {
    changes.link(link, target);
    wiring.link = true;
    files.push(link);
  }
  if (dependency === undefined) {
    (pkg.dependencies ??= {})[PLUGIN_PACKAGE] = 'link:' + target;
    wiring.dependency = true;
  }
  if (!bundles?.includes(PLUGIN_PACKAGE)) {
    ((pkg.dsh ??= {}).profile ??= {}).bundles = [...(bundles ?? []), PLUGIN_PACKAGE];
    wiring.bundles = true;
  }
  if (dependency === undefined || !bundles?.includes(PLUGIN_PACKAGE)) {
    const backup = pkgFile + '.proposal-guard.bak';
    if (!fs.existsSync(backup)) changes.replace(backup, fs.readFileSync(pkgFile));
    changes.json(pkgFile, pkg);
    files.push(pkgFile);
  }
  Object.defineProperty(ownership.profiles, name, { value: wiring, enumerable: true, configurable: true });
  notes.push('DSH profile ' + name + ' 已接线；重启 DSH 后由 bundles 装配插件。');
  return files;
}

function uninstallDsh(home: string, dir: string, name: string, changes: Changes, removed: string[]): void {
  const file = managedPath(dir, 'ownership.json');
  const ownership = readJsonIfExists<DshOwnership>(file);
  if (!ownership) return;
  const target = path.join(dir, 'plugin');
  const { pkgFile, link } = dshProfile(home, name);
  const wiring = Object.hasOwn(ownership.profiles, name) ? ownership.profiles[name] : undefined;
  if (wiring) {
    const pkg = readJsonIfExists<DshProfile>(pkgFile);
    if (pkg) {
      const before = JSON.stringify(pkg);
      const dependency = pkg.dependencies?.[PLUGIN_PACKAGE];
      if (wiring.dependency && dependency === 'link:' + target) {
        delete pkg.dependencies![PLUGIN_PACKAGE];
        if (wiring.createdDependencies && !Object.keys(pkg.dependencies!).length) delete pkg.dependencies;
      }
      // A newly selected dependency can be using the same bundle name.
      const profile = pkg.dsh?.profile;
      if (profile?.bundles && wiring.bundles && (dependency === undefined || dependency === 'link:' + target)) {
        const index = profile.bundles.lastIndexOf(PLUGIN_PACKAGE);
        if (index !== -1) profile.bundles.splice(index, 1);
        if (wiring.createdBundles && !profile.bundles.length) delete profile.bundles;
        if (wiring.createdProfile && !Object.keys(profile).length) delete pkg.dsh!.profile;
        if (wiring.createdDsh && !Object.keys(pkg.dsh!).length) delete pkg.dsh;
      }
      if (JSON.stringify(pkg) !== before) {
        changes.json(pkgFile, pkg);
        removed.push(pkgFile);
      }
    }
    if (wiring.link && pointsAt(link, target)) {
      changes.unlink(link, target);
      removed.push(link);
    }
    delete ownership.profiles[name];
  }
  if (Object.keys(ownership.profiles).length) changes.json(file, ownership);
  else {
    removeFiles(changes, dir, DSH_FILES, ownership.files, removed);
    changes.replace(file, undefined);
  }
}

function codexHome(opts: InstallOptions, home: string): string {
  return path.resolve((opts.home === undefined && process.env.CODEX_HOME) || path.join(home, '.codex'));
}

export function install(opts: InstallOptions): InstallResult {
  const home = path.resolve(opts.home ?? os.homedir());
  const hosts: Host[] = opts.host === 'all' ? ['claude', 'codex', 'dsh'] : [opts.host];
  const files: string[] = [];
  const notes: string[] = [];
  const changes = new Changes();
  let codex: { root: string; home: string; ownership: CodexOwnership } | undefined;
  let step = '读取 Hook 文件';
  let install_hash: string;
  try {
    install_hash = installHash();
    for (const host of hosts) {
      if (host === 'claude' || (host === 'codex' && opts.project)) {
        const file = projectFile(home, host, opts.project ?? false, host === 'claude' ? 'settings.json' : 'hooks.json');
        step = '合并 ' + file;
        updateHooks(file, host, true, changes);
        files.push(file);
        if (host === 'codex') notes.push('已写入 Codex 项目 Hook；信任项目并在 /hooks 中确认新增 Hook。');
      } else if (host === 'codex') {
        const codexDir = codexHome(opts, home);
        const root = path.join(codexDir, 'proposal-guard');
        step = '写入 Codex 插件 ' + root;
        const file = managedPath(root, 'ownership.json');
        const ownership = readJsonIfExists<CodexOwnership>(file) ?? { files: {} };
        files.push(...writeCodexPlugin(root, ownership, changes));
        changes.json(file, ownership);
        codex = { root, home: codexDir, ownership };
      } else {
        const root = path.join(home, '.dsh', 'proposal-guard');
        step = '写入 DSH 插件 ' + root;
        const file = managedPath(root, 'ownership.json');
        const ownership = readJsonIfExists<DshOwnership>(file) ?? { files: {}, profiles: {} };
        const source = path.resolve(HERE, '..', '..', 'hosts', 'dsh');
        const documents = [
          jsonBytes({ host: 'dsh', hook: HOOK, events: ['agent/created', 'agent/pre-step', 'tools/pre-execute', 'tools/post-execute', 'agent/turn-stopping'] }),
          jsonBytes({ hookPath: HOOK }),
        ];
        for (const [index, name] of DSH_FILES.entries()) {
          const content = documents[index] ?? fs.readFileSync(path.join(source, name.slice('plugin/'.length)));
          installFile(changes, root, name, content, ownership.files);
          files.push(path.join(root, name));
        }
        const profile = opts.profile ?? process.env.DSH_PROFILE ?? 'desktop';
        step = '接入 DSH profile ' + path.join(home, '.dsh', 'profiles', profile);
        files.push(...wireDshProfile(home, path.join(root, 'plugin'), profile, ownership, changes, notes));
        changes.json(file, ownership);
      }
    }
  } catch (error) {
    const failures = changes.rollback();
    const result = failures.length ? '回滚失败：' + failures.join('；') : '已撤销本次本地修改';
    throw new Error('安装失败（' + step + '，' + result + '）：' + String(error), { cause: error });
  }
  if (codex) {
    if (opts.register === false) notes.push('已跳过 codex 注册（--no-register）。');
    else registerCodex(codex.root, codex.home, codex.ownership, notes);
  }
  return { hosts, files, install_hash, notes };
}

export function uninstall(opts: InstallOptions): string[] {
  const home = path.resolve(opts.home ?? os.homedir());
  const removed: string[] = [];
  const changes = new Changes();
  if (opts.host === 'all' || opts.host === 'claude') {
    const file = projectFile(home, 'claude', opts.project ?? false, 'settings.json');
    if (updateHooks(file, 'claude', false, changes)) removed.push(file);
  }
  if ((opts.host === 'all' || opts.host === 'codex') && opts.project) {
    const file = projectFile(home, 'codex', true, 'hooks.json');
    if (updateHooks(file, 'codex', false, changes)) removed.push(file);
  }
  if ((opts.host === 'all' || opts.host === 'codex') && !opts.project) {
    const codexDir = codexHome(opts, home);
    const root = path.join(codexDir, 'proposal-guard');
    const file = managedPath(root, 'ownership.json');
    const ownership = readJsonIfExists<CodexOwnership>(file);
    if (ownership) {
      try {
        const configured = fs.existsSync(path.join(codexDir, 'config.toml'));
        const marketplace = configured || ownership.marketplace || ownership.plugin ? codexMarketplace(codexDir) : undefined;
        const sameRoot = marketplace && path.resolve(marketplace.root) === root;
        const installed = sameRoot && codexPluginInstalled(codexDir);
        if (installed && ownership.plugin) {
          codexCli(codexDir, ['plugin', 'remove', 'proposal-guard@proposal-guard']);
          ownership.plugin = false;
          writeJson(file, ownership);
          removed.push('codex plugin proposal-guard@proposal-guard');
        }
        let retained = sameRoot;
        if (sameRoot && ownership.marketplace && !codexPluginInstalled(codexDir)) {
          codexCli(codexDir, ['plugin', 'marketplace', 'remove', 'proposal-guard']);
          ownership.marketplace = false;
          writeJson(file, ownership);
          removed.push('codex marketplace proposal-guard');
          retained = false;
        }
        if (retained) removed.push(`保留仍由 Codex marketplace 使用的插件目录 ${root}`);
        else {
          removeFiles(changes, root, CODEX_FILES, ownership.files, removed);
          changes.replace(file, undefined);
        }
      } catch (error) {
        removed.push('Codex 卸载未完成：' + String(error));
      }
    }
  }
  if (opts.host === 'all' || opts.host === 'dsh') {
    const dir = path.join(home, '.dsh', 'proposal-guard');
    const dshChanges = new Changes();
    const dshRemoved: string[] = [];
    try {
      uninstallDsh(home, dir, opts.profile ?? process.env.DSH_PROFILE ?? 'desktop', dshChanges, dshRemoved);
      removed.push(...dshRemoved);
    } catch (error) {
      const failures = dshChanges.rollback();
      removed.push(`DSH 卸载未完成（${dir}）：${String(error)}`, ...failures);
    }
  }
  return removed;
}
