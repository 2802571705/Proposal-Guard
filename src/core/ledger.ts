import fs from 'node:fs';
import path from 'node:path';
import type { LedgerRecord } from '../types.js';
import { now, sha256 } from './util.js';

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
    const records = this.records();
    const prev = records.length === 0 ? GENESIS : records[records.length - 1]!.hash;
    const seq = records.length;
    const base = { seq, timestamp: now(), kind, payload, prev_hash: prev };
    const hash = sha256(JSON.stringify(base));
    const record: LedgerRecord = { ...base, hash };
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.appendFileSync(this.file, `${JSON.stringify(record)}\n`);
    return record;
  }

  verify(): { ok: boolean; brokenAt: number | null; head: string } {
    const records = this.records();
    let prev = GENESIS;
    for (let i = 0; i < records.length; i += 1) {
      const r = records[i]!;
      const base = { seq: r.seq, timestamp: r.timestamp, kind: r.kind, payload: r.payload, prev_hash: prev };
      if (r.seq !== i || r.prev_hash !== prev || r.hash !== sha256(JSON.stringify(base))) {
        return { ok: false, brokenAt: i, head: prev };
      }
      prev = r.hash;
    }
    return { ok: true, brokenAt: null, head: prev };
  }

  head(): string {
    const records = this.records();
    return records.length === 0 ? GENESIS : records[records.length - 1]!.hash;
  }
}
