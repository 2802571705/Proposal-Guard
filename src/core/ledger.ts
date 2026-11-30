import fs from 'node:fs';
import path from 'node:path';
import type { LedgerRecord } from '../types.js';
import { now, sha256, withLock } from './util.js';

const GENESIS = '0'.repeat(64);

export class Ledger {
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  records(): LedgerRecord[] {
    if (!fs.existsSync(this.file)) return [];
    const lines = fs.readFileSync(this.file, 'utf8').split('\n').filter(Boolean);
    return lines.map((line) => JSON.parse(line) as LedgerRecord);
  }

  append(kind: string, payload: unknown): LedgerRecord {
    return withLock(`${this.file}.lock`, () => {
      const previous = this.lastRecord();
      const base = { seq: previous ? previous.seq + 1 : 0, timestamp: now(), kind, payload, prev_hash: previous?.hash ?? GENESIS };
      const record = { ...base, hash: sha256(JSON.stringify(base)) };
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.appendFileSync(this.file, `${JSON.stringify(record)}\n`, { mode: 0o600, flush: true });
      return record;
    });
  }

  private lastRecord(): LedgerRecord | null {
    if (!fs.existsSync(this.file)) return null;
    const fd = fs.openSync(this.file, 'r');
    try {
      const size = fs.fstatSync(fd).size;
      if (!size) return null;
      let position = size;
      const chunks: Buffer[] = [];
      while (position > 0) {
        const count = Math.min(position, 4096);
        position -= count;
        const buffer = Buffer.alloc(count);
        fs.readSync(fd, buffer, 0, count, position);
        const end = chunks.length === 0 ? count - 1 : count;
        if (chunks.length === 0 && buffer[end] !== 10) throw new Error('账本末尾记录不完整');
        const newline = buffer.subarray(0, end).lastIndexOf(10);
        chunks.push(buffer.subarray(newline + 1, end));
        if (newline >= 0) break;
      }
      return JSON.parse(Buffer.concat(chunks.reverse()).toString('utf8')) as LedgerRecord;
    } finally {
      fs.closeSync(fd);
    }
  }

  verify(): { ok: boolean; brokenAt: number | null; head: string } {
    const { ok, brokenAt, head } = this.snapshot();
    return { ok, brokenAt, head };
  }

  snapshot(): { ok: boolean; brokenAt: number | null; head: string; records: LedgerRecord[] } {
    const records = this.records();
    let prev = GENESIS;
    for (let i = 0; i < records.length; i += 1) {
      const r = records[i]!;
      const base = { seq: r.seq, timestamp: r.timestamp, kind: r.kind, payload: r.payload, prev_hash: prev };
      if (r.seq !== i || r.prev_hash !== prev || r.hash !== sha256(JSON.stringify(base))) {
        return { ok: false, brokenAt: i, head: prev, records };
      }
      prev = r.hash;
    }
    return { ok: true, brokenAt: null, head: prev, records };
  }

  head(): string {
    return this.lastRecord()?.hash ?? GENESIS;
  }
}
