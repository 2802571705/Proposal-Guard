import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { saveEvidence } from '../core/evidence.js';
import { Ledger } from '../core/ledger.js';
import { freezeReviewInputs, proposalReviewDir, readFrozenReviewInputs, reviewAuditReport, validateReviews,
  verifyLiveReviewInputs } from '../core/review.js';
import { proposalPaths, sha256, uuid, writeJson } from '../core/util.js';

function fixture(t: { after: (callback: () => void) => void }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-review-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const proposal_id = uuid();
  const paths = proposalPaths(root, proposal_id);
  writeJson(paths.research, { proposal_id, gap: 'Original research gap' });
  const snapshot = saveEvidence(root, proposal_id, {
    bytes: Buffer.from('Source excerpt for C1.'), url: 'https://example.com/source',
    content_type: 'text/plain', method: 'import',
  }).source;
  const ledger = new Ledger(paths.ledger);
  const reviewMatrix = [
    { dimension: 'problem', judgment: 'adequate', rationale: '问题边界清楚。' },
    { dimension: 'novelty', judgment: 'partial', rationale: '与已有工作的差异需要继续核对。' },
    { dimension: 'method', judgment: 'adequate', rationale: '方法与目标一致。' },
    { dimension: 'data', judgment: 'partial', rationale: '数据范围有限。' },
    { dimension: 'baseline', judgment: 'adequate', rationale: '基线可比。' },
    { dimension: 'metrics', judgment: 'adequate', rationale: '指标对应目标。' },
    { dimension: 'analysis', judgment: 'partial', rationale: '分析未覆盖全部条件。' },
    { dimension: 'feasibility', judgment: 'adequate', rationale: '资源与时间可支撑。' },
    { dimension: 'alternatives', judgment: 'inadequate', rationale: '未比较更简单的替代方案。' },
    { dimension: 'falsification', judgment: 'adequate', rationale: '证伪条件可观察。' },
  ];
  function batch(text = 'Original claim', authorFamily: string | null = 'anthropic') {
    const design = Buffer.from(JSON.stringify({
      claims: [{ id: 'C1', text, author: 'Author', ...(authorFamily ? { author_model_family: authorFamily } : {}), load_bearing: true,
        evidence_by_axis: { relation: ['E1'] } }],
      evidence: [{ id: 'E1', fetch_event_id: snapshot.fetch_event_id }],
    }));
    const state = { proposal_id, review_batch: uuid(), design_hash: sha256(design) };
    const frozen = freezeReviewInputs(paths, state, design);
    ledger.append('design.reviewed', frozen);
    const directory = proposalReviewDir(paths, state);
    const binding = { proposal_id, design_hash: state.design_hash, review_batch: state.review_batch, input_digest: frozen.input_digest };
    function review(id: string, extra: object = {}) {
      writeJson(path.join(directory, `${id}.json`), {
        ...binding, version: 2, reviewer_id: id, session_id: `session-${id}`, provider: 'host', model: 'model',
        model_family: id === 'first' ? 'anthropic' : 'openai', information_isolation: 'cold',
        summary: 'The source supports the bounded design claim.', recommendation: 'approve', created_at: new Date().toISOString(),
        claim_assessments: [{ claim_id: 'C1', judgment: 'supported', rationale: 'The source describes this setup.', evidence_refs: ['E1'] }],
        review_matrix: reviewMatrix,
        findings: [], ...extra,
      });
    }
    function chair(extra: object = {}) {
      writeJson(path.join(directory, 'chair.json'), {
        ...binding, reviews_digest: validateReviews(paths, state).reviews_digest, summary: 'Combined review',
        findings: [], claim_resolutions: [], ...extra,
      });
    }
    return { state, frozen, directory, review, chair, design };
  }
  return { root, paths, snapshot, batch };
}

test('freezes original material bytes and makes identical review content a warning', t => {
  const { root, paths, snapshot, batch } = fixture(t);
  const { state, frozen, review, directory, design } = batch();
  assert.deepEqual(freezeReviewInputs(paths, state, design), frozen);
  assert.deepEqual(verifyLiveReviewInputs(paths, state, design), frozen);
  writeJson(paths.research, { proposal_id: state.proposal_id, gap: 'Edited after freeze' });
  assert.throws(() => verifyLiveReviewInputs(paths, state, design), /输入与冻结版本不一致/);
  fs.rmSync(path.join(root, snapshot.snapshot_path));
  assert.deepEqual(readFrozenReviewInputs(paths, state), frozen);
  review('first', { prompt_hash: sha256('missing prompt'), response_text: 'same response' });
  review('second', { response_hash: sha256('same response'), response_text: 'same response' });
  const report = reviewAuditReport(paths, state);
  assert.deepEqual(report.validation.errors, []);
  assert.ok(report.validation.warnings.some(warning => /重复/.test(warning)));
  assert.equal(report.validation.external, true);
  assert.deepEqual(report.review_provenance[0]?.prompt, { status: 'declared', sha256: sha256('missing prompt') });
  assert.deepEqual(report.review_provenance[1]?.response, { status: 'recomputed', sha256: sha256('same response') });
  assert.match(report.frozen_inputs['research.json'], /Original research gap/);
  assert.equal(report.evidence[0]?.content, 'Source excerpt for C1.');
  fs.appendFileSync(path.join(directory, 'review-instructions.md'), '\nChanged');
  assert.throws(() => readFrozenReviewInputs(paths, state), /已变更/);
});

test('does not report external review when the author model family is unknown', t => {
  const { paths, batch } = fixture(t);
  const { state, review } = batch('Bounded claim', null);
  review('first');
  review('second');
  const validation = validateReviews(paths, state);
  assert.deepEqual(validation.errors, []);
  assert.equal(validation.external, false);
  assert.equal(validation.author_family_unknown, true);
});

test('rejects evidence outside the claim and an incomplete review matrix', t => {
  const { paths, batch } = fixture(t);
  const { state, review } = batch();
  review('first', {
    claim_assessments: [{ claim_id: 'C1', judgment: 'supported', rationale: 'Out of scope.', evidence_refs: ['E9'] }],
  });
  review('second', { review_matrix: [] });
  const errors = validateReviews(paths, state).errors.join(' ');
  assert.match(errors, /属于该主张/);
  assert.match(errors, /全部十个维度/);
});

test('rejects a claim-specific major finding without evidence refs', t => {
  const { paths, batch } = fixture(t);
  const { state, review } = batch();
  review('first', {
    recommendation: 'revise',
    findings: [{ id: 'R1', severity: 'major', claim_id: 'C1', problem: 'Too broad', evidence_refs: [] }],
  });
  review('second');
  assert.match(validateReviews(paths, state).errors.join(' '), /有效证据定位/);
});

test('rejects incomplete claim judgments, false transcript hashes, and repeated sessions', t => {
  const { paths, batch } = fixture(t);
  const { state, review } = batch();
  review('first');
  review('second', { claim_assessments: [] });
  assert.match(validateReviews(paths, state).errors.join(' '), /覆盖所有关键主张/);
  review('second', { response_hash: sha256('claimed'), response_text: 'actually supplied' });
  assert.match(validateReviews(paths, state).errors.join(' '), /原文与声明 SHA-256 不符/);
  review('second', { session_id: 'SESSION-FIRST' });
  assert.match(validateReviews(paths, state).errors.join(' '), /会话重复/);
});

test('requires real dispositions across rounds and preserves upstream synthesis and original findings', t => {
  const { paths, batch } = fixture(t);
  const first = batch();
  first.review('first', {
    recommendation: 'revise',
    findings: [{ id: 'R1', severity: 'major', claim_id: 'C1', problem: 'Too broad', evidence_refs: ['E1'] }],
  });
  first.review('second');
  assert.match(validateReviews(paths, first.state).errors.join(' '), /未处理的 major/);

  const second = batch('Bounded claim');
  second.review('first', {
    claim_assessments: [{ claim_id: 'C1', judgment: 'partially_supported', rationale: 'Only the original setup.', evidence_refs: ['E1'] }],
  });
  second.review('second');
  const initial = validateReviews(paths, second.state);
  assert.match(initial.errors.join(' '), /未处理的 major/);
  assert.match(initial.errors.join(' '), /关键主张 C1 仍需核实/);
  const finding = { review_batch: first.state.review_batch, design_hash: first.state.design_hash,
    reviewer_id: 'first', finding_id: 'R1', status: 'resolved', resolution: 'C1 now covers the documented setup.',
    design_refs: ['claims/C1/scope'] };
  writeJson(path.join(second.directory, '10_chair.json'), [{ proposal_id: 'original', summary: { disagreements: ['C1 scope'] } }]);
  second.chair({
    findings: [finding],
    claim_resolutions: [{ claim_id: 'C1', status: 'limited', rationale: 'Retain the tested scope.', evidence_refs: ['E1'] }],
    upstream: { proposal_id: 'original', mapping: 'Upstream scope disagreement corresponds to current C1.' },
  });
  const report = reviewAuditReport(paths, second.state);
  assert.deepEqual(report.validation.errors, []);
  assert.equal(report.validation.limited, true);
  assert.notEqual(report.validation.audit_digest, initial.audit_digest);
  assert.equal(report.findings[0]?.status, 'resolved');
  assert.match(report.history[0]?.documents[0]?.content ?? '', /Too broad/);
  assert.equal(report.synthesis[1]?.name, '10_chair.json');

  second.review('second', { summary: 'Changed after synthesis' });
  assert.match(validateReviews(paths, second.state).errors.join(' '), /评审摘要哈希/);
  assert.deepEqual(reviewAuditReport(paths, first.state).history, []);
});
