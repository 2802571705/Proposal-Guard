import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const CONFIG = path.join(os.homedir(), '.dsh', 'proposal-guard', 'config.json');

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

function invoke(eventName, payload) {
  const input = JSON.stringify({ hook_event_name: eventName, ...payload });
  const result = spawnSync(process.execPath, [hookPath(), '--host', 'dsh'], {
    input,
    encoding: 'utf8',
    timeout: 60_000,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`门禁退出码 ${result.status}`);
  const text = (result.stdout ?? '').trim();
  const output = JSON.parse(text);
  if (output?.kind === 'allow') return output;
  if (output?.kind === 'context' && typeof output.text === 'string') return output;
  if (['ask', 'deny', 'stop'].includes(output?.kind) && typeof output.reason === 'string') return output;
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
  return message.content.filter((block) => block.type === 'text').map((block) => block.text).join('\n');
}

export function apply(ctx) {
  const continued = new WeakMap();
  const assistantMessages = new WeakMap();
  const info = { name: 'ProposalGuard', code: 'PROPOSAL_GATE' };

  ctx.on('agent/created', ({ agent, source }) => {
    const decision = invoke('SessionStart', { ...envelope(agent), source });
    if (decision.kind === 'context') agent.inject(contextMessage(decision.text));
  });

  ctx.on('agent/pre-step', async ({ agent, messages, turn }, next) => {
    const prompt = messages
      .filter((message) => message.source?.kind === 'user')
      .map(messageText)
      .join('\n');
    if (!prompt.trim()) return next();
    const decision = invoke('UserPromptSubmit', { ...envelope(agent, turn), prompt });
    if (decision.kind === 'deny' || decision.kind === 'ask') return { kind: 'reject' };
    const downstream = await next();
    if (decision.kind !== 'context' || downstream.kind !== 'enter') return downstream;
    return { ...downstream, messages: [...downstream.messages, contextMessage(decision.text)] };
  });

  ctx.on('session/event', (session, event) => {
    if (event.type === 'assistant/message') {
      assistantMessages.set(session, { turn: event.data.turn, text: messageText(event.data.message) });
    }
  });

  ctx.on('tools/pre-execute', async (exec, next) => {
    if (!exec.agent) return next();
    const decision = invoke('PreToolUse', {
      ...envelope(exec.agent, ctx.agents?.turnBoundaryOf(exec.agent.session)?.lastTurn),
      tool_name: exec.name,
      tool_use_id: exec.callId,
      tool_input: exec.arguments,
    });
    if (decision.kind === 'deny') return { kind: 'deny', reason: decision.reason, info };
    if (decision.kind === 'ask') return { kind: 'ask', reason: decision.reason };
    return next();
  });

  ctx.on('tools/post-execute', async (exec, result, next) => {
    if (!exec.agent) return next();
    const decision = invoke('PostToolUse', {
      ...envelope(exec.agent, ctx.agents?.turnBoundaryOf(exec.agent.session)?.lastTurn),
      tool_name: exec.name,
      tool_use_id: exec.callId,
      tool_input: exec.arguments,
      tool_response: result,
    });
    if (decision.kind === 'deny') {
      return { kind: 'block', feedback: [{ type: 'text', text: decision.reason }], info };
    }
    return next();
  });

  // agent/turn-stopping 经 ctx.serial 分发，只传一个 payload，没有续接回调
  ctx.on('agent/turn-stopping', ({ agent, turn }) => {
    const final = assistantMessages.get(agent.session);
    const active = continued.has(agent) && continued.get(agent) === turn;
    const decision = invoke('Stop', {
      ...envelope(agent, turn),
      stop_hook_active: active,
      last_assistant_message: final?.turn === turn ? final?.text : undefined,
    });
    if (decision.kind === 'stop' && !active) {
      agent.steer(contextMessage(decision.reason));
      continued.set(agent, turn);
    }
  });
}
