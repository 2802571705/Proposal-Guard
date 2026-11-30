import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const CONFIG = path.resolve(path.dirname(fs.realpathSync(fileURLToPath(import.meta.url))), '..', '..', 'config.json');

export const name = 'proposal-guard-dsh';
export const inject = ['agents', 'tools'];

function hookPath() {
  if (process.env.PROPOSAL_GUARD_HOOK) return process.env.PROPOSAL_GUARD_HOOK;
  if (!fs.existsSync(CONFIG)) throw new Error(`缺少配置：${CONFIG}`);
  const config = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
  if (typeof config.hookPath !== 'string' || !fs.existsSync(config.hookPath)) {
    throw new Error('配置中的 hookPath 不存在');
  }
  return config.hookPath;
}

async function invoke(eventName, payload, signal) {
  const input = JSON.stringify({ hook_event_name: eventName, ...payload });
  const stdout = await new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [hookPath(), '--host', 'dsh'], {
      encoding: 'utf8',
      env: { ...process.env, PROPOSAL_GUARD_DSH_CONFIG: CONFIG },
      timeout: 60_000,
      windowsHide: true,
      signal,
    }, (error, output) => error ? reject(error) : resolve(output));
    child.stdin.on('error', reject);
    child.stdin.end(input);
  });
  const output = JSON.parse(stdout);
  if (output?.kind === 'allow') return output;
  if (output?.kind === 'context' && typeof output.text === 'string') return output;
  if (['ask', 'deny', 'stop', 'incomplete'].includes(output?.kind) && typeof output.reason === 'string') return output;
  throw new Error('门禁返回了无效的 DSH 决策');
}

function workspaceOf(agent) {
  const cwd = agent?.session?.header?.cwd;
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) {
    throw new Error('无法确定会话工作目录：session.header.cwd 缺失');
  }
  return cwd;
}

function envelope(agent, turn) {
  return {
    session_id: agent.session.header.id ?? agent.session.id,
    parent_session_id: agent.session.header.parentSession,
    turn_id: turn === undefined ? undefined : String(turn),
    cwd: workspaceOf(agent),
  };
}

function contextMessage(text) {
  return { id: randomUUID(), role: 'user', source: { kind: 'proposal-guard' }, content: [{ type: 'text', text }] };
}

function messageText(message) {
  return message.content.filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text).join('\n');
}

function decisionMessage(decision) {
  return decision.next_action ? `${decision.reason}\n下一步：${decision.next_action}` : decision.reason;
}

function succeeded(name, result) {
  if (result.isError === true) return false;
  if (result.isError !== false) return undefined;
  if (name === 'bash' || name === 'pwsh') {
    const value = result.value;
    return value?.kind === 'foreground' && value.exitCode === 0 && !value.timedOut && !value.aborted;
  }
  return true;
}

export function apply(ctx) {
  const continued = new WeakMap();
  const turns = new WeakMap();
  const info = { name: 'ProposalGuard', code: 'PROPOSAL_GATE' };
  const warn = (message) => ctx.logger?.warn(message);
  const fail = (error) => `Proposal Guard 门禁执行失败：${String(error)}。运行 proposal-guard doctor 查看宿主状态。`;
  const notify = (agent, message) => {
    warn(message);
    agent.inject(contextMessage(message));
  };

  ctx.on('agent/created', async ({ agent, source, signal }) => {
    try {
      const decision = await invoke('SessionStart', { ...envelope(agent), source }, signal);
      if (decision.kind === 'context') agent.inject(contextMessage(decision.text));
      if (decision.reason) notify(agent, decisionMessage(decision));
    } catch (error) {
      if (!signal?.aborted) notify(agent, fail(error));
    }
  });

  ctx.on('agent/pre-step', async ({ agent, messages, turn, signal }, next) => {
    if (agent && turn !== undefined) turns.set(agent, turn);
    const prompt = messages
      .filter((message) => message.role === 'user' && Array.isArray(message.content) &&
        (message.source == null || message.source.kind === 'user'))
      .map(messageText)
      .join('\n');
    if (!prompt.trim()) return next();
    let decision;
    try {
      decision = await invoke('UserPromptSubmit', { ...envelope(agent, turn), prompt }, signal);
    } catch (error) {
      if (!signal?.aborted) notify(agent, fail(error));
      return { kind: 'reject' };
    }
    if (decision.kind === 'deny' || decision.kind === 'ask') {
      notify(agent, decisionMessage(decision));
      return { kind: 'reject' };
    }
    if (decision.reason) notify(agent, decisionMessage(decision));
    const downstream = await next();
    if (decision.kind !== 'context' || downstream.kind !== 'enter') return downstream;
    return { ...downstream, messages: [...downstream.messages, contextMessage(decision.text)] };
  });

  ctx.on('tools/pre-execute', async (exec, next) => {
    if (!exec.agent) {
      ctx.logger?.debug(`Proposal Guard：工具 ${exec.name} 没有关联会话，未纳入门禁范围。`);
      return next();
    }
    let decision;
    try {
      decision = await invoke('PreToolUse', {
        ...envelope(exec.agent, turns.get(exec.agent)),
        tool_name: exec.name,
        tool_use_id: exec.callId,
        tool_input: exec.arguments,
      }, exec.signal);
    } catch (error) {
      if (exec.signal?.aborted) return { kind: 'cancel' };
      return { kind: 'deny', reason: fail(error), info };
    }
    if (decision.kind === 'deny') return { kind: 'deny', reason: decisionMessage(decision), info };
    if (decision.kind === 'ask') return { kind: 'ask', reason: decisionMessage(decision) };
    if (decision.reason) notify(exec.agent, decisionMessage(decision));
    return next();
  });

  ctx.on('tools/post-execute', async (exec, result, next) => {
    if (!exec.agent) return next();
    let decision;
    try {
      decision = await invoke('PostToolUse', {
        ...envelope(exec.agent, turns.get(exec.agent)),
        tool_name: exec.name,
        tool_use_id: exec.callId,
        tool_input: exec.arguments,
        tool_response: result,
        success: succeeded(exec.name, result),
      }, exec.signal);
    } catch (error) {
      if (exec.signal?.aborted) return next();
      return { kind: 'block', feedback: [{ type: 'text', text: fail(error) }], info };
    }
    if (decision.kind === 'deny' || decision.kind === 'ask') {
      return { kind: 'block', feedback: [{ type: 'text', text: decisionMessage(decision) }], info };
    }
    if (decision.reason) notify(exec.agent, decisionMessage(decision));
    const downstream = await next();
    return decision.kind === 'context'
      ? { ...downstream, additionalContexts: [...downstream.additionalContexts ?? [], contextMessage(decision.text)] }
      : downstream;
  });

  // agent/turn-stopping 经 ctx.serial 分发，只传一个 payload，没有续接回调
  ctx.on('agent/turn-stopping', async ({ agent, turn, signal }) => {
    const active = continued.has(agent) && continued.get(agent) === turn;
    try {
      const decision = await invoke('Stop', {
        ...envelope(agent, turn),
        stop_hook_active: active,
      }, signal);
      if (decision.kind === 'stop' && !active) {
        continued.set(agent, turn);
        agent.steer(contextMessage(decisionMessage(decision)));
      } else if (decision.reason) notify(agent, decisionMessage(decision));
    } catch (error) {
      if (!signal?.aborted) notify(agent, fail(error));
    }
  });
}
