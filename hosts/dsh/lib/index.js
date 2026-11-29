import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const CONFIG = path.join(os.homedir(), '.dsh', 'proposal-guard', 'config.json');

export const name = 'proposal-guard-dsh';
export const inject = ['tools'];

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
  if (!text) return { kind: 'allow' };
  const output = JSON.parse(text);
  if (output.hookSpecificOutput?.permissionDecision === 'deny') {
    return { kind: 'deny', reason: output.hookSpecificOutput.permissionDecisionReason ?? '门禁拒绝' };
  }
  if (output.hookSpecificOutput?.permissionDecision === 'ask') {
    return { kind: 'ask', reason: output.hookSpecificOutput.permissionDecisionReason ?? '需要确认' };
  }
  if (output.decision === 'block') return { kind: 'deny', reason: output.reason ?? '门禁拒绝' };
  if (output.decision === 'ask') return { kind: 'ask', reason: output.reason ?? '需要确认' };
  return { kind: 'allow' };
}

function workspaceOf(agent) {
  const cwd = agent?.session?.header?.cwd;
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) {
    throw new Error('无法确定会话工作目录：session.header.cwd 缺失');
  }
  return cwd;
}

function sessionOf(exec) {
  const agent = exec?.agent;
  return {
    session_id: agent?.session?.id ?? agent?.id ?? 'dsh',
    cwd: workspaceOf(agent),
  };
}

export function apply(ctx) {
  ctx.on('tools/pre-execute', async (exec, next) => {
    const decision = invoke('PreToolUse', {
      ...sessionOf(exec),
      tool_name: exec.name,
      tool_input: exec.arguments,
    });
    if (decision.kind === 'deny') return { kind: 'deny', reason: decision.reason, info: { name: 'ProposalGuard', code: 'PROPOSAL_GATE' } };
    if (decision.kind === 'ask') return { kind: 'ask', reason: decision.reason };
    return next();
  });

  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = invoke('PostToolUse', {
      ...sessionOf(exec),
      tool_name: exec.name,
      tool_input: exec.arguments,
      tool_response: result,
    });
    if (decision.kind === 'deny') return { kind: 'block', reason: decision.reason };
    return next();
  });

  // agent/turn-stopping 经 ctx.serial 分发，只传一个 payload，没有续接回调
  ctx.on('agent/turn-stopping', async (payload) => {
    const decision = invoke('Stop', {
      session_id: payload?.agent?.session?.id ?? 'dsh',
      cwd: workspaceOf(payload?.agent),
    });
    if (decision.kind === 'deny' && typeof payload?.agent?.steer === 'function') {
      payload.agent.steer({ role: 'user', content: decision.reason });
    }
  });
}
