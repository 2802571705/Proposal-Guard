import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { evidenceCommand, fetchEvidenceSource, object, saveEvidence, validateResearch } from '../core/evidence.js';
import { projectPaths, sha256 } from '../core/util.js';

test('抓取和导入绑定来源，全文读取返回 UTF-8 内容与字节范围', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proposal-evidence-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const retrieved = '正文😀\r\n';
  const server = http.createServer((request, response) => {
    if (request.url === '/redirect') response.writeHead(302, { location: '/reference' }).end();
    else response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(retrieved);
  });
  server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const fetched = saveEvidence(root, 'proposal', await fetchEvidenceSource(`${baseUrl}/redirect`));
  assert.equal(fetched.event.kind, 'evidence.fetch');
  assert.equal(fetched.source.url, `${baseUrl}/redirect`);
  assert.equal(object(fetched.event.payload).response_url, `${baseUrl}/reference`);
  assert.equal(fetched.source.snapshot_hash, sha256(Buffer.from(retrieved)));

  const local = path.join(root, 'local.txt');
  fs.writeFileSync(local, '本地导入');
  const imported = object(evidenceCommand(root, 'proposal', ['import', '--file', local, '--url', 'https://example.org/reference']));
  assert.equal(object(imported.event).kind, 'evidence.import');
  assert.equal(object(object(imported.event).payload).status, undefined);

  const args = ['read', '--fetch-id', fetched.source.fetch_event_id, '--reader-id', 'reader', '--session-id', 'session'];
  const read = object(evidenceCommand(root, 'proposal', args));
  const record = object(object(read.event).payload);
  assert.equal(read.content, retrieved);
  assert.equal(record.read_end, Buffer.byteLength(retrieved));
  assert.equal(record.reader_id, 'reader');
  assert.throws(() => evidenceCommand(root, 'another-proposal', args), /当前提案没有/);

  fs.writeFileSync(path.join(root, fetched.source.snapshot_path), 'changed');
  assert.throws(() => evidenceCommand(root, 'proposal', args), /快照大小、编码或哈希/);
});

test('研究声明绑定当前提案和三份不同来源，要求至少一份真实抓取快照', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proposal-research-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const server = http.createServer((_request, response) => response.end('published reference'));
  server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const fetched = saveEvidence(root, 'proposal', await fetchEvidenceSource(`http://127.0.0.1:${address.port}/reference`));
  const imported = ['https://example.org/reference', 'https://example.com/reference'].map((url) =>
    saveEvidence(root, 'proposal', { method: 'import', url, bytes: Buffer.from('prior work'), content_type: 'text/plain' }));
  const research = {
    proposal_id: 'proposal',
    prior_work: [fetched, ...imported].map(({ source }) => ({
      fetch_event_id: source.fetch_event_id, comparison: '说明与当前设计的区别。',
    })),
    gap: '研究空白说明',
    search: { query: 'existing tools', tool: 'host search', result_reference: 'research transcript' },
    skill: { name: 'research skill', tool: 'host', result_reference: 'skill result' },
  };
  const researchFile = path.join(projectPaths(root).guard, 'research.json');
  fs.writeFileSync(researchFile, JSON.stringify(research));
  assert.deepEqual(validateResearch(root, 'proposal'), []);
  assert.ok(validateResearch(root, 'another-proposal').length > 0);
  fs.rmSync(path.join(root, fetched.source.snapshot_path));
  assert.ok(validateResearch(root, 'proposal').some((issue) => issue.includes('联网抓取快照')));
});
