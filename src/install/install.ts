import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Host } from '../types.js';
import { sha256, writeJson } from '../core/util.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.resolve(HERE, '..', 'hook.js');

const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop'];

export interface InstallOptions {
  host: Host | 'all';
  project?: boolean;
  home?: string;
}

export interface InstallResult {
  hosts: Host[];
  files: string[];
  install_hash: string;
}

export function hookPath(): string {
  return HOOK;
}

export function hookCommand(host: Host): string {
  const quote = process.platform === 'win32' ? '"' : '';
  return `${quote}${process.execPath}${quote} ${quote}${HOOK}${quote} --host ${host}`;
}

function entry(host: Host) {
  return {
    hooks: [
      {
        type: 'command',
        command: hookCommand(host),
        timeout: 600,
      },
    ],
  };
}

function hookBlock(host: Host) {
  const hooks: Record<string, unknown[]> = {};
  for (const event of EVENTS) hooks[event] = [entry(host)];
  return hooks;
}

function mergeHooks(file: string, host: Host): void {
  let existing: Record<string, unknown> = {};
  if (fs.existsSync(file)) {
    const original = fs.readFileSync(file, 'utf8');
    existing = original.trim() ? (JSON.parse(original) as Record<string, unknown>) : {};
    fs.writeFileSync(`${file}.proposal-guard.bak`, original);
  }
  const current = (existing.hooks ?? {}) as Record<string, unknown[]>;
  for (const [event, entries] of Object.entries(hookBlock(host))) {
    const kept = (current[event] ?? []).filter((item) => !JSON.stringify(item).includes('proposal-guard'));
    current[event] = [...kept, ...entries];
  }
  existing.hooks = current;
  writeJson(file, existing);
}

export function install(opts: InstallOptions): InstallResult {
  const home = opts.home ?? os.homedir();
  const hosts: Host[] = opts.host === 'all' ? ['claude', 'codex', 'dsh'] : [opts.host];
  const files: string[] = [];
  if (hosts.includes('claude')) {
    const file = opts.project ? path.join(process.cwd(), '.claude', 'settings.json') : path.join(home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    mergeHooks(file, 'claude');
    files.push(file);
  }
  if (hosts.includes('codex')) {
    const file = opts.project ? path.join(process.cwd(), '.codex', 'hooks.json') : path.join(home, '.codex', 'hooks.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    mergeHooks(file, 'codex');
    files.push(file);
  }
  if (hosts.includes('dsh')) {
    const dir = path.join(home, '.dsh', 'proposal-guard');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'hooks.json');
    writeJson(file, { host: 'dsh', hook: HOOK, events: ['agent/session-start', 'agent/pre-step', 'tools/pre-execute', 'tools/post-execute', 'agent/turn-stopping'] });
    const pluginTarget = path.join(dir, 'plugin');
    const pluginSource = path.resolve(HERE, '..', '..', 'hosts', 'dsh');
    fs.cpSync(pluginSource, pluginTarget, { recursive: true });
    writeJson(path.join(dir, 'config.json'), { hookPath: HOOK });
    files.push(file, path.join(dir, 'config.json'));
  }
  const installHash = sha256(files.map((f) => `${f}:${fs.readFileSync(f, 'utf8')}`).join('\n'));
  return { hosts, files, install_hash: installHash };
}

export function uninstall(opts: InstallOptions): string[] {
  const home = opts.home ?? os.homedir();
  const removed: string[] = [];
  const targets: Array<[Host, string]> = [];
  if (opts.host === 'all' || opts.host === 'claude') {
    targets.push(['claude', opts.project ? path.join(process.cwd(), '.claude', 'settings.json') : path.join(home, '.claude', 'settings.json')]);
  }
  if (opts.host === 'all' || opts.host === 'codex') {
    targets.push(['codex', opts.project ? path.join(process.cwd(), '.codex', 'hooks.json') : path.join(home, '.codex', 'hooks.json')]);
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
  if (opts.host === 'all' || opts.host === 'dsh') {
    const dir = path.join(home, '.dsh', 'proposal-guard');
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
      removed.push(dir);
    }
  }
  return removed;
}
