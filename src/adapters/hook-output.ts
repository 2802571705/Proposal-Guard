import type { Decision, GateEvent, Host } from '../types.js';
import type { Gate } from '../core/gate.js';

export interface HookResult {
  exitCode: number;
  stdout: string;
  stderr?: string;
}

const EVENT_KINDS: Record<string, GateEvent['kind']> = {
  SessionStart: 'session.start',
  UserPromptSubmit: 'prompt.submit',
  PreToolUse: 'action.before',
  PostToolUse: 'action.after',
  Stop: 'turn.stop',
};

export function mapClaudeEvent(name: string): GateEvent['kind'] | undefined {
  return EVENT_KINDS[name];
}

export function isKnownEvent(name: string): boolean {
  return Object.hasOwn(EVENT_KINDS, name);
}

export function claudeOutput(eventName: string, decision: Decision): unknown {
  if (decision.kind === 'deny') {
    if (eventName === 'PreToolUse') {
      return {
        hookSpecificOutput: {
          hookEventName: eventName,
          permissionDecision: 'deny',
          permissionDecisionReason: decision.reason,
        },
      };
    }
    return { decision: 'block', reason: decision.reason };
  }
  if (decision.kind === 'ask') {
    return {
      hookSpecificOutput: {
        hookEventName: eventName,
        permissionDecision: 'ask',
        permissionDecisionReason: decision.reason,
      },
    };
  }
  if (decision.kind === 'stop') {
    return { decision: 'block', reason: decision.reason };
  }
  if (decision.kind === 'context' && (eventName === 'SessionStart' || eventName === 'UserPromptSubmit')) {
    return { hookSpecificOutput: { hookEventName: eventName, additionalContext: decision.text } };
  }
  return {};
}

export function codexOutput(eventName: string, decision: Decision): unknown {
  if (decision.kind === 'deny') {
    return { decision: 'block', reason: decision.reason };
  }
  if (decision.kind === 'ask') {
    return { decision: 'ask', reason: decision.reason };
  }
  if (decision.kind === 'stop') {
    return { decision: 'block', reason: decision.reason };
  }
  if (decision.kind === 'context') {
    return { hookSpecificOutput: { hookEventName: eventName, additionalContext: decision.text } };
  }
  return {};
}

export function makeResult(host: Host, eventName: string, decision: Decision): HookResult {
  const payload = host === 'claude' ? claudeOutput(eventName, decision) : codexOutput(eventName, decision);
  return { exitCode: 0, stdout: `${JSON.stringify(payload)}\n` };
}
