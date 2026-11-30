import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import YAML from 'yaml';
import { validateDesign } from '../core/design.js';
import { evidenceCommand, saveEvidence } from '../core/evidence.js';
import { Gate } from '../core/gate.js';
import { Ledger } from '../core/ledger.js';
import { advance, failToDesign, initialState, loadState, saveState } from '../core/state.js';
import { ensureProjectDirs, normalizeEvent, sha256 } from '../core/util.js';
import { containsApprovalClaim, isDesignTarget, isProposalPrompt } from '../core/trigger.js';
import { makeResult, mapClaudeEvent } from '../adapters/hook-output.js';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'proposal-guard-core-'));
test.after(() => fs.rmSync(scratch, { recursive: true }));
const proposalId = 'test-proposal';

function force(value = 1) {
  return { relation: value, modality: value, scope: value, temporality: value, numeric: value };
}

function makeFixture(root: string) {
  fs.mkdirSync(root, { recursive: true });
  const snapshot = [
    'Claude Code 支持 SessionStart 事件。',
    'Claude Code 支持 UserPromptSubmit 事件。',
    'Claude Code 支持 PreToolUse 事件。',
    'Claude Code 支持 PostToolUse 事件。',
    'Claude Code 支持 Stop 事件。',
  ].join('');
  const { source } = saveEvidence(root, proposalId, {
    method: 'import', bytes: Buffer.from(snapshot), url: 'https://example.com', content_type: 'text/plain',
  });
  const read = (annotator: string) => {
    const response = evidenceCommand(root, proposalId, [
      'read', '--fetch-id', source.fetch_event_id, '--reader-id', annotator, '--session-id', `session-${annotator}`,
    ]) as { content: string; event: { payload: { read_event_id: string; read_end: number } } };
    assert.equal(response.content, snapshot);
    assert.equal(response.event.payload.read_end, Buffer.byteLength(snapshot));
    return response.event.payload.read_event_id;
  };
  const aliceRead = read('alice');
  const bobRead = read('bob');
  const windows = {
    E1: snapshot.slice(0, snapshot.indexOf('Claude Code 支持 PreToolUse')),
    E2: snapshot.slice(snapshot.indexOf('Claude Code 支持 PreToolUse'), snapshot.indexOf('Claude Code 支持 Stop')),
    E3: snapshot.slice(snapshot.indexOf('Claude Code 支持 Stop')),
  };
  const evidence = Object.entries(windows).map(([id, window]) => ({
    id,
    source_id: source.id,
    fetch_event_id: source.fetch_event_id,
    context_window: window,
    context_hash: sha256(window),
    labels: [
      { annotator: 'alice', read_event_id: aliceRead, force_by_axis: force() },
      { annotator: 'bob', read_event_id: bobRead, force_by_axis: force() },
    ],
  }));
  const quote = (evidenceId: string, text: string) => {
    const window = windows[evidenceId as keyof typeof windows];
    const start = window.indexOf(text);
    assert.ok(start >= 0, `quote not found: ${text}`);
    return { evidence_id: evidenceId, quote: text, quote_start: start, quote_end: start + text.length };
  };
  return {
    design: { title: '测试设计', version: '1', problem: 'p', method: 'm', scope: 's', non_goals: [] },
    sources: [source],
    evidence,
    claims: [{
      id: 'C1',
      text: 'Claude Code 支持会话开始事件。',
      author: 'author',
      author_force: force(),
      annotations: [
        { annotator: 'alice', read_event_ids: [aliceRead], force_by_axis: force() },
        { annotator: 'bob', read_event_ids: [bobRead], force_by_axis: force() },
      ],
      evidence_by_axis: { relation: ['E1'], modality: ['E1'], scope: ['E2'], temporality: ['E2'], numeric: ['E3'] },
      axis_quotes: {
        relation: quote('E1', 'Claude Code 支持 SessionStart 事件。'),
        modality: quote('E1', 'Claude Code 支持 UserPromptSubmit 事件。'),
        scope: quote('E2', 'Claude Code 支持 PreToolUse 事件。'),
        temporality: quote('E2', 'Claude Code 支持 PostToolUse 事件。'),
        numeric: quote('E3', 'Claude Code 支持 Stop 事件。'),
      },
      warrant_by_axis: { relation: 'r', modality: 'm', scope: 's', temporality: 't', numeric: 'n' },
      falsifier: '如果证据中不存在该事件，则主张不成立。',
      load_bearing: true,
      depends_on: [],
    }],
    artifacts: [],
    review_contract: { required_reviews: 2, core_only: true },
  };
}

function validatePack(root: string, pack: unknown) {
  const file = path.join(root, 'design.yaml');
  fs.writeFileSync(file, YAML.stringify(pack));
  return validateDesign(file, { root, proposalId });
}

test('设计包通过双标注与逐轴校验', () => {
  const root = path.join(scratch, 'valid');
  fs.rmSync(root, { recursive: true, force: true });
  const pack = makeFixture(root);
  const result = validatePack(root, pack);
  assert.equal(result.ok, true, result.issues.join('; '));
  assert.equal(result.hard_violations.length, 0);
});

test('review_contract 缺少 core_only 时校验失败', () => {
  const root = path.join(scratch, 'missing-core-only');
  fs.rmSync(root, { recursive: true, force: true });
  const pack = makeFixture(root);
  delete (pack.review_contract as Record<string, unknown>).core_only;
  const result = validatePack(root, pack);
  assert.equal(result.ok, false);
  assert.equal(result.core_only, false);
  assert.ok(result.issues.some((issue) => issue.includes('core_only')), result.issues.join('; '));
});

test('引句不是上下文子串时校验失败', () => {
  const root = path.join(scratch, 'bad-quote');
  fs.rmSync(root, { recursive: true, force: true });
  const pack = makeFixture(root);
  pack.claims[0]!.axis_quotes.relation.quote = 'Claude Code 不支持';
  const result = validatePack(root, pack);
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((issue) => issue.includes('子串')), result.issues.join('; '));
});

test('哈希正确的伪造上下文不能通过证据校验', () => {
  const root = path.join(scratch, 'forged-context');
  const pack = makeFixture(root);
  const evidence = pack.evidence[0]!;
  evidence.context_window = '伪造上下文';
  evidence.context_hash = sha256(evidence.context_window);
  const result = validatePack(root, pack);
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((issue) => issue.includes('快照截取')));
});

test('力度分歧暂停设计校验', () => {
  const root = path.join(scratch, 'soft-force');
  const pack = makeFixture(root);
  pack.claims[0]!.annotations[0]!.force_by_axis.relation = 2;
  const result = validatePack(root, pack);
  assert.equal(result.status, 'needs_review');
  assert.equal(result.ok, false);
  assert.deepEqual(result.soft_violations, ['C1/relation']);
});

test('错误的 YAML 字段类型返回校验结果', () => {
  const root = path.join(scratch, 'malformed-design');
  const pack = makeFixture(root);
  pack.evidence[0]!.labels = {} as typeof pack.evidence[number]['labels'];
  assert.equal(validatePack(root, pack).ok, false);
});

test('同一证据服务超过两个轴时校验失败', () => {
  const root = path.join(scratch, 'too-many-axes');
  fs.rmSync(root, { recursive: true, force: true });
  const pack = makeFixture(root);
  const claim = pack.claims[0]!;
  const evidence = pack.evidence[0]!;
  claim.evidence_by_axis = { relation: ['E1'], modality: ['E1'], scope: ['E1'], temporality: ['E1'], numeric: ['E1'] };
  for (const axis of ['relation', 'modality', 'scope', 'temporality', 'numeric'] as const) {
    claim.axis_quotes[axis] = {
      evidence_id: 'E1',
      quote: evidence.context_window,
      quote_start: 0,
      quote_end: evidence.context_window.length,
    };
  }
  const result = validatePack(root, pack);
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((issue) => issue.includes('超过两个')), result.issues.join('; '));
});

test('账本能发现被改写的记录', () => {
  const root = path.join(scratch, 'ledger');
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, 'ledger.jsonl');
  const ledger = new Ledger(file);
  ledger.append('one', { value: 1 });
  ledger.append('two', { value: 2 });
  assert.equal(ledger.verify().ok, true);
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  lines[0] = lines[0]!.replace('"value":1', '"value":9');
  fs.writeFileSync(file, `${lines.join('\n')}\n`);
  assert.equal(new Ledger(file).verify().ok, false);
});

test('状态机按顺序推进并在三轮后阻塞', () => {
  let state = initialState();
  state = advance(state, 'research');
  state = advance(state, 'design');
  state = advance(state, 'audit');
  state = advance(state, 'review');
  assert.equal(state.stage, 'review');
  assert.throws(() => advance(state, 'approved'), /cannot advance/);
  state = failToDesign(state, '第一轮');
  assert.equal(state.stage, 'design');
  state = advance(state, 'audit');
  state = advance(state, 'review');
  state = failToDesign(state, '第二轮');
  state = advance(state, 'audit');
  state = advance(state, 'review');
  state = failToDesign(state, '第三轮');
  assert.equal(state.stage, 'blocked');
});

test('设计目标只认项目内的设计目录', () => {
  const cwd = path.join(scratch, 'trigger-probe');
  fs.mkdirSync(cwd);
  const event = (file: string) =>
    normalizeEvent('dsh', { kind: 'action.before', tool_name: 'Write', tool_input: { file_path: file }, cwd }, cwd);
  assert.equal(isDesignTarget(event(path.join(cwd, '.proposal-guard', 'designs', 'a.md'))), true);
  assert.equal(isDesignTarget(event(path.join(cwd, 'src', 'cli.ts'))), false);
  assert.equal(isDesignTarget(event(path.join(cwd, 'design.md'))), false);
  assert.equal(isDesignTarget(event(path.join(path.dirname(cwd), 'other', '.proposal-guard', 'designs', 'a.md'))), false);
});

test('触发词与批准声明可识别', () => {
  assert.equal(isProposalPrompt('请设计一个 hook 方案'), true);
  assert.equal(isProposalPrompt('今天天气如何'), false);
  assert.equal(containsApprovalClaim('方案已经验证通过'), true);
  assert.equal(containsApprovalClaim('方案仍在设计'), false);
});

test('未知宿主事件按 ask 处理', () => {
  assert.equal(mapClaudeEvent('Notification'), undefined);
  const result = makeResult('claude', 'Notification', { kind: 'ask', reason: '未覆盖的事件' });
  const payload = JSON.parse(result.stdout) as { hookSpecificOutput: { permissionDecision: string } };
  assert.equal(payload.hookSpecificOutput.permissionDecision, 'ask');
});

test('Claude 拒绝输出使用 permissionDecision', () => {
  const result = makeResult('claude', 'PreToolUse', { kind: 'deny', reason: '测试拒绝' });
  const payload = JSON.parse(result.stdout) as { hookSpecificOutput: { permissionDecision: string } };
  assert.equal(payload.hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(result.exitCode, 0);
});

test('暂停后提交与收尾都放行', () => {
  const root = path.join(scratch, 'paused-gate');
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root);
  const paths = ensureProjectDirs(root);
  const state = loadState(paths.state);
  state.failure_stage = state.stage;
  state.blocked_reason = 'paused';
  saveState(paths.state, state);
  const commit = normalizeEvent('dsh', { kind: 'action.before', tool_name: 'Bash', tool_input: { command: 'git commit -m x' }, cwd: root }, root);
  assert.equal(new Gate(commit).handle().kind, 'allow');
  const stop = normalizeEvent('dsh', { kind: 'turn.stop', cwd: root }, root);
  assert.equal(new Gate(stop).handle().kind, 'allow');
});

test('未暂停时提交仍被拦截', () => {
  const root = path.join(scratch, 'idle-gate');
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root);
  const paths = ensureProjectDirs(root);
  const state = loadState(paths.state);
  state.blocked_reason = null;
  saveState(paths.state, state);
  const commit = normalizeEvent('dsh', { kind: 'action.before', tool_name: 'Bash', tool_input: { command: 'git commit -m x' }, cwd: root }, root);
  const decision = new Gate(commit).handle();
  assert.equal(decision.kind, 'deny');
});
