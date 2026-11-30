import { isUtf8 } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import type { LedgerRecord } from '../types.js';
import { Ledger } from './ledger.js';
import { ensureProjectDirs, projectPaths, sha256, uuid } from './util.js';

export interface EvidenceSource {
  id: string;
  url: string;
  fetch_event_id: string;
  snapshot_path: string;
  snapshot_hash: string;
  content_type: string;
}

type EvidenceInput = {
  bytes: Buffer;
  url: string;
  content_type: string;
} & ({ method: 'import' } | { method: 'fetch'; response_url: string; status: number });

function webUrl(value: string): URL {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('证据 URL 必须使用 HTTP(S) 且不包含用户名或密码');
  }
  return url;
}

export async function fetchEvidenceSource(url: string): Promise<EvidenceInput> {
  const origin = webUrl(url);
  const response = await fetch(origin, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`加载证据失败：HTTP ${response.status}`);
  return {
    bytes: Buffer.from(await response.arrayBuffer()),
    url: origin.href,
    content_type: response.headers.get('content-type') ?? 'application/octet-stream',
    method: 'fetch',
    response_url: response.url,
    status: response.status,
  };
}

export function saveEvidence(root: string, proposalId: string, input: EvidenceInput): {
  event: LedgerRecord;
  source: EvidenceSource;
} {
  if (!input.bytes.length || !isUtf8(input.bytes) || !input.bytes.toString('utf8').trim()) {
    throw new Error('证据快照必须是非空 UTF-8 文本');
  }
  const paths = ensureProjectDirs(root);
  const eventId = uuid();
  const file = path.join(paths.evidence, `${eventId}.txt`);
  const source = {
    id: uuid(),
    url: webUrl(input.url).href,
    fetch_event_id: eventId,
    snapshot_path: path.relative(paths.root, file).split(path.sep).join('/'),
    snapshot_hash: sha256(input.bytes),
    content_type: input.content_type,
  };
  fs.writeFileSync(file, input.bytes, { flag: 'wx', mode: 0o600, flush: true });
  const details = input.method === 'fetch' ? { response_url: input.response_url, status: input.status } : {};
  const event = new Ledger(paths.ledger).append(`evidence.${input.method}`, {
    proposal_id: proposalId,
    method: input.method,
    ...details,
    ...source,
    snapshot_bytes: input.bytes.length,
    output_digest: source.snapshot_hash,
  });
  return { event, source };
}

export function object(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function evidenceRecords(root: string, proposalId?: string): LedgerRecord[] {
  const ledger = new Ledger(projectPaths(root).ledger);
  if (!ledger.verify().ok) throw new Error('证据账本哈希链校验失败');
  return ledger.records().filter(({ payload }) => object(payload).proposal_id === proposalId);
}

export function snapshotsById(records: LedgerRecord[]): Map<unknown, LedgerRecord> {
  const result = new Map<unknown, LedgerRecord>();
  for (const record of records) {
    if (record.kind !== 'evidence.fetch' && record.kind !== 'evidence.import') continue;
    const id = object(record.payload).fetch_event_id;
    if (id === undefined) continue;
    if (result.has(id)) throw new Error(`证据快照事件 ID 重复：${id}`);
    result.set(id, record);
  }
  return result;
}

export function snapshotBytes(root: string, record: LedgerRecord): Buffer {
  const data = object(record.payload);
  const id = data.fetch_event_id;
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new Error('证据抓取事件编号无效');
  const paths = projectPaths(root);
  const file = path.join(paths.evidence, `${id}.txt`);
  const expected = path.relative(paths.root, file).split(path.sep).join('/');
  if (data.snapshot_path !== expected || path.relative(paths.root, fs.realpathSync(file)).split(path.sep).join('/') !== expected) {
    throw new Error('快照路径与账本不一致');
  }
  if (typeof data.url !== 'string' || typeof data.id !== 'string' || typeof data.content_type !== 'string'
    || (record.kind === 'evidence.fetch' && (data.method !== 'fetch' || typeof data.status !== 'number'
      || !Number.isInteger(data.status) || data.status < 200 || data.status >= 300 || typeof data.response_url !== 'string'))
    || (record.kind === 'evidence.import' && data.method !== 'import')) {
    throw new Error('快照缺少有效来源与获取方式');
  }
  webUrl(data.url);
  if (typeof data.response_url === 'string') webUrl(data.response_url);
  const bytes = fs.readFileSync(file);
  if (!bytes.length || !isUtf8(bytes) || bytes.length !== data.snapshot_bytes
      || sha256(bytes) !== data.snapshot_hash || data.output_digest !== data.snapshot_hash) {
    throw new Error('快照大小、编码或哈希与账本不一致');
  }
  return bytes;
}

export function parseEvidenceOptions(args: string[]): Map<string, string> {
  const options = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index];
    const value = args[index + 1];
    if (!key?.startsWith('--') || options.has(key) || !value?.trim() || value.startsWith('--')) {
      throw new Error('证据命令参数必须使用 --选项 值');
    }
    options.set(key, value);
  }
  return options;
}

export function evidenceCommand(root: string, proposalId: string, args: string[]): unknown {
  const [action, ...flags] = args;
  const options = parseEvidenceOptions(flags);
  if (action === 'import') {
    const file = options.get('--file');
    const url = options.get('--url');
    if (!file || !url) throw new Error('evidence import 需要 --file <UTF-8 文本> --url <来源 URL>');
    return saveEvidence(root, proposalId, {
      bytes: fs.readFileSync(path.resolve(root, file)),
      url,
      content_type: options.get('--content-type') ?? 'text/plain; charset=utf-8',
      method: 'import',
    });
  }
  if (action !== 'read') throw new Error('evidence 需要 import、fetch 或 read');
  const fetchId = options.get('--fetch-id');
  const readerId = options.get('--reader-id')?.trim();
  const sessionId = options.get('--session-id')?.trim();
  if (!fetchId || !readerId || !sessionId) throw new Error('evidence read 需要 --fetch-id、--reader-id 和 --session-id');
  const record = snapshotsById(evidenceRecords(root, proposalId)).get(fetchId);
  if (!record) throw new Error('当前提案没有该证据快照事件');
  const bytes = snapshotBytes(root, record);
  const event = new Ledger(projectPaths(root).ledger).append('evidence.read', {
    proposal_id: proposalId,
    read_event_id: uuid(),
    fetch_event_id: fetchId,
    reader_id: readerId,
    session_id: sessionId,
    parent_session_id: options.get('--parent-session-id') ?? null,
    snapshot_hash: sha256(bytes),
    snapshot_bytes: bytes.length,
    read_start: 0,
    read_end: bytes.length,
    full_read: true,
  });
  return { event, content: bytes.toString('utf8') };
}

export function validateResearch(root: string, proposalId: string): string[] {
  const issues: string[] = [];
  try {
    const records = evidenceRecords(root, proposalId);
    const completedTools = new Set(records.filter((record) => record.kind === 'action.after')
      .map(({ payload }) => object(object(payload).event))
      .filter((event) => typeof event.output_digest === 'string' && event.success !== false)
      .map((event) => event.tool_class));
    const snapshots = snapshotsById(records);
    const snapshotIds = new Set();
    let fetched = false;
    for (const [id, record] of snapshots) {
      try {
        snapshotBytes(root, record);
        snapshotIds.add(id);
        fetched ||= record.kind === 'evidence.fetch';
      } catch {
        // 只有能从账本取回原始字节的快照才计入研究材料。
      }
    }
    if (!fetched) issues.push('缺少本提案可核对的联网抓取快照');
    const file = path.join(projectPaths(root).guard, 'research.json');
    const research = fs.existsSync(file) ? object(JSON.parse(fs.readFileSync(file, 'utf8'))) : {};
    if (research.proposal_id !== proposalId) {
      issues.push('在 .proposal-guard/research.json 中记录当前 proposal_id、prior_work 和 gap');
      return issues;
    }
    for (const [kind, fields] of [['search', ['query', 'tool', 'result_reference']], ['skill', ['name', 'tool', 'result_reference']]] as const) {
      const declaration = object(research[kind]);
      if (!completedTools.has(kind) && !fields.every((field) => {
        const value = declaration[field];
        return typeof value === 'string' && value.trim();
      })) {
        issues.push(`缺少本提案的 ${kind} 工具完成记录或带结果出处的研究声明`);
      }
    }
    const comparisons = Array.isArray(research.prior_work) ? research.prior_work.map(object) : [];
    const distinct = new Set(comparisons
      .filter((item) => typeof item.comparison === 'string' && item.comparison.trim() && snapshotIds.has(item.fetch_event_id))
      .map((item) => {
        const source = object(snapshots.get(item.fetch_event_id)?.payload);
        const url = webUrl(String(source.response_url ?? source.url));
        url.hash = '';
        return url.href;
      }));
    if (distinct.size < 3) issues.push('prior_work 必须比较至少三个有快照支持的不同来源');
    if (typeof research.gap !== 'string' || !research.gap.trim()) issues.push('gap 必须说明本提案拟填补的研究空白');
  } catch (error) {
    issues.push(error instanceof Error ? error.message : String(error));
  }
  return issues;
}
