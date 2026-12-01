import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import YAML from 'yaml';
import { designEvidenceIds, validateDesignText } from '../core/design.js';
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
  await assert.rejects(fetchEvidenceSource(`${baseUrl}/redirect`), /公网/);
  await assert.rejects(fetchEvidenceSource('http://10.0.0.1/private'), /公网/);
  const fetched = saveEvidence(root, 'proposal', await fetchEvidenceSource(`${baseUrl}/redirect`, { allowPrivate: true }));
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
  assert.equal(record.full_text_delivered, true);
  assert.throws(() => evidenceCommand(root, 'another-proposal', args), /当前提案没有/);

  fs.writeFileSync(path.join(root, fetched.source.snapshot_path), 'changed');
  assert.throws(() => evidenceCommand(root, 'proposal', args), /快照大小、编码或哈希/);
});

test('研究校验根据关键不确定性核对材料，识别重复工作', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proposal-research-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const server = http.createServer((_request, response) => response.end('published reference'));
  server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const fetched = saveEvidence(root, 'proposal', await fetchEvidenceSource(`http://127.0.0.1:${address.port}/reference`, { allowPrivate: true }));
  const imported = ['https://example.org/reference', 'https://example.com/reference'].map((url) =>
    saveEvidence(root, 'proposal', { method: 'import', url, bytes: Buffer.from('prior work'), content_type: 'text/plain' }));
  assert.equal(imported[0]!.source.snapshot_path, imported[1]!.source.snapshot_path);
  const second = saveEvidence(root, 'proposal', {
    method: 'import', url: 'https://example.net/other', bytes: Buffer.from('another prior work'), content_type: 'text/plain',
  });
  const prior = (source: typeof fetched.source) => ({
    fetch_event_id: source.fetch_event_id, comparison: '说明与当前设计的区别。',
    relevance: '与当前设计有相同的目标。', limitations: '环境与目标项目不同。',
  });
  const research = {
    proposal_id: 'proposal',
    depth: 'comparative',
    rationale: '比较现有工作与提案目标的重叠。',
    uncertainties: [{ question: '现有工作是否覆盖当前设计？', fetch_event_ids: [fetched.source.fetch_event_id] }],
    prior_work: [prior(fetched.source), prior(second.source)],
    gaps: [{
      id: 'G1', description: '现有工作没有覆盖当前设计。', source: 'inferred',
      evidence_refs: [fetched.source.fetch_event_id, second.source.fetch_event_id],
      closest_work: [{ work_id: 'reference', overlap: '目标相同。', difference: '环境不同。', locator: '摘要与实验设置' }],
      check_queries: ['reference design comparison', 'prior work environment difference'],
      why_it_matters: '如果已有工作已经覆盖该设计，就没有继续研究的必要。',
    }],
  };
  const researchFile = path.join(projectPaths(root).guard, 'research.json');
  fs.writeFileSync(researchFile, JSON.stringify(research));
  assert.deepEqual(validateResearch(root, 'proposal'), []);
  const looseGap = { ...research, gap: '研究空白说明' } as Record<string, unknown>;
  delete looseGap.gaps;
  fs.writeFileSync(researchFile, JSON.stringify(looseGap));
  assert.ok(validateResearch(root, 'proposal').some((issue) => issue.includes('gaps')));
  fs.writeFileSync(researchFile, JSON.stringify(research));
  const duplicateResearch = {
    ...research,
    prior_work: [...research.prior_work, ...imported.map(({ source }) => ({
      ...research.prior_work[0]!, fetch_event_id: source.fetch_event_id,
    }))],
  };
  fs.writeFileSync(researchFile, JSON.stringify(duplicateResearch));
  assert.ok(validateResearch(root, 'proposal').some((issue) => issue.includes('同一工作')));
  fs.writeFileSync(researchFile, JSON.stringify(research));
  assert.ok(validateResearch(root, 'another-proposal').length > 0);
  fs.rmSync(path.join(root, imported[0]!.source.snapshot_path));
  assert.deepEqual(validateResearch(root, 'proposal'), []);
  fs.rmSync(path.join(root, fetched.source.snapshot_path));
  assert.ok(validateResearch(root, 'proposal').some((issue) => issue.includes(fetched.source.fetch_event_id)));
});

test('五轴区分适用性、零等级、必要证据和辅助证据', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proposal-claim-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const windows = ['当前版本正式支持该行为。', '旧版本个案中观察到了该行为。'];
  const { source } = saveEvidence(root, 'proposal', {
    method: 'import', url: 'https://example.com/project', bytes: Buffer.from(windows.join('\n')), content_type: 'text/plain',
  });
  const axisLevels = (relation: number | 'unknown') => ({ relation, modality: null, scope: null, temporality: null, numeric: null });
  const labels = ['alice', 'bob'].map((annotator) => {
    const read = object(evidenceCommand(root, 'proposal', [
      'read', '--fetch-id', source.fetch_event_id, '--reader-id', annotator, '--session-id', `read-${annotator}`,
    ]));
    return { annotator, read_event_id: object(object(read.event).payload).read_event_id };
  });
  const evidence = windows.map((context_window, index) => ({
    id: `E${index + 1}`, source_id: source.id, fetch_event_id: source.fetch_event_id,
    context_window, context_hash: sha256(context_window),
    labels: labels.map((label) => ({ ...label, force_by_axis: axisLevels(index === 0 ? 2 : 0) })),
  }));
  const role = (entry: typeof evidence[number], role: string) => ({
    role, warrant: '版本与主张的关系。', conditions: '按该版本核对。',
    quote: { evidence_id: entry.id, quote: entry.context_window, quote_start: 0, quote_end: entry.context_window.length },
  });
  const claim = {
    id: 'C1', text: '当前版本支持该行为。', author: 'author', author_force: axisLevels(2),
    annotations: labels.map((label) => ({
      annotator: label.annotator, read_event_ids: [label.read_event_id], force_by_axis: axisLevels(2),
    })),
    evidence_by_axis: { relation: ['E1', 'E2'] },
    evidence_roles_by_axis: { relation: { E1: role(evidence[0]!, 'supporting'), E2: role(evidence[1]!, 'supplementary') } },
    falsifier: {
      observation: '在当前版本复测该行为',
      dataset: '本仓的最小复现用例',
      baseline: '未应用该设计的同一用例',
      metric: '行为是否复现',
      failure_condition: '行为不可复现',
      timebox: '一个验证批次',
      decision: '不可复现即停止该主张',
    },
    load_bearing: true, depends_on: [],
  };
  const pack = {
    design: { title: '设计', version: '1', problem: '问题', method: '方法', scope: '范围', non_goals: [] },
    sources: [source], evidence, claims: [claim], artifacts: [], review_contract: { core_only: true },
  };
  const validate = () => validateDesignText(YAML.stringify(pack), { root, proposalId: 'proposal' });
  assert.deepEqual(designEvidenceIds(pack), [source.fetch_event_id]);
  assert.equal(validate().status, 'pass');
  claim.evidence_roles_by_axis.relation.E2.role = 'necessary';
  const result = validate();
  assert.deepEqual(result.hard_violations, ['C1/relation']);
  assert.equal(result.diagnostics[0]?.evidence_levels.find(({ evidence_id }) => evidence_id === 'E2')?.levels[0], 0);
  claim.evidence_roles_by_axis.relation.E2.role = 'counter';
  claim.annotations[0]!.force_by_axis.relation = 'unknown';
  assert.deepEqual(validate().soft_violations, ['C1/relation']);
});

test('不把验证页面存为证据，URL 令牌不进入账本', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proposal-source-quality-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const input = { method: 'import' as const, url: 'https://example.com/work?token=private&version=1' };
  assert.throws(() => saveEvidence(root, 'proposal', {
    ...input, bytes: Buffer.from('<html><title>Just a moment...</title></html>'), content_type: 'text/html',
  }), /正文/);
  const saved = saveEvidence(root, 'proposal', {
    ...input, bytes: Buffer.from('A source'), content_type: 'text/plain',
  });
  assert.equal(saved.source.url, 'https://example.com/work?version=1');
  assert.doesNotMatch(JSON.stringify(saved.event), /private/);
});
