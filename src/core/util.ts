import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { GateEvent, Host, ToolClass } from '../types.js';

export const PROPOSAL_DIR = '.proposal-guard';

export function sha256(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

export function uuid(): string {
  return randomUUID();
}

export function now(): string {
  return new Date().toISOString();
}

export function projectPaths(cwd: string) {
  const root = path.resolve(cwd);
  const guard = path.join(root, PROPOSAL_DIR);
  return {
    root,
    guard,
    config: path.join(guard, 'config.json'),
    state: path.join(guard, 'state.json'),
    health: path.join(guard, 'health.json'),
    ledger: path.join(guard, 'ledger.jsonl'),
    designs: path.join(guard, 'designs'),
    evidence: path.join(guard, 'evidence'),
    reviews: path.join(guard, 'reviews'),
    verdicts: path.join(guard, 'verdicts'),
    rollback: path.join(guard, 'rollback'),
    logs: path.join(guard, 'logs'),
  };
}

export function ensureProjectDirs(cwd: string): ReturnType<typeof projectPaths> {
  const p = projectPaths(cwd);
  for (const dir of [p.guard, p.designs, p.evidence, p.reviews, p.verdicts, p.rollback, p.logs]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return p;
}

export function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

export function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}

export function readJsonIfExists<T>(file: string): T | null {
  if (!fs.existsSync(file)) return null;
  return readJson<T>(file);
}

export function classifyTool(tool: string | undefined, input: Record<string, unknown> | undefined): ToolClass {
  const name = (tool ?? '').toLowerCase();
  const raw = JSON.stringify(input ?? {}).toLowerCase();
  if (name.includes('web_search') || name.includes('search') || name.includes('browser')) return 'search';
  if (name.includes('fetch') || name.includes('http_get') || name.includes('read_url')) return 'fetch';
  if (name.includes('skill') || raw.includes('skill.md')) return 'skill';
  if (name.includes('write') || name.includes('edit') || name.includes('apply_patch')) return 'write';
  if (name.includes('exec') || name.includes('shell') || name.includes('bash')) return 'exec';
  if (raw.includes('git commit')) return 'commit';
  if (name.includes('read')) return 'read';
  return 'other';
}

export function normalizeEvent(host: Host, raw: Record<string, unknown>, cwd: string): GateEvent {
  const input = (raw.tool_input ?? raw.input ?? {}) as Record<string, unknown>;
  const name = String(raw.tool_name ?? raw.tool ?? '');
  const eventId = String(raw.event_id ?? raw.hook_event_name ?? uuid());
  const sessionId = String(raw.session_id ?? `local-${uuid()}`);
  const turnId = String(raw.turn_id ?? `${sessionId}:0`);
  const kind = String(raw.kind ?? raw.hook_event_name ?? 'action.before');
  return {
    version: 1,
    event_id: eventId,
    host,
    session_id: sessionId,
    ...(raw.parent_session_id ? { parent_session_id: String(raw.parent_session_id) } : {}),
    turn_id: turnId,
    kind: kind as GateEvent['kind'],
    ...(name ? { tool: name } : {}),
    tool_class: classifyTool(name, input),
    input,
    input_digest: sha256(JSON.stringify(input)),
    ...(raw.output_digest ? { output_digest: String(raw.output_digest) } : {}),
    ...(raw.source_url ? { source_url: String(raw.source_url) } : {}),
    cwd: String(raw.cwd ?? cwd),
    timestamp: String(raw.timestamp ?? now()),
    ...(raw.raw_ref ? { raw_ref: String(raw.raw_ref) } : {}),
  };
}
