import path from 'node:path';
import type { Decision, GateEvent, Verdict } from '../types.js';
import { checkVerifiedApproval, verdictPath } from './approval.js';
import { Ledger } from './ledger.js';
import { installationDigest, isLiveVerified, loadHealth, observeChallenge } from './health.js';
import { beginProposal, failToDesign, loadState, saveState } from './state.js';
import { commitMode, containsApprovalClaim, eventPaths, extractPrompt, isDesignTarget, isProposalPrompt } from './trigger.js';
import { ensureProjectDirs, readJsonIfExists, withLock } from './util.js';

const INSTRUCTIONS = [
  '提案门禁已启用。',
  '在研究阶段记录检索、技能调用和来源，完成 research.json 后推进到 design。',
  '将设计包保存到 .proposal-guard/designs/design.yaml，运行 review 冻结版本。',
  '提交两份针对冻结版本的冷会话评审，再运行 verdict 和 verify --final。',
  '对照当前状态说明草案、Limited 或 Approved，并列出适用限制。',
].join('\n');

export function loadVerdict(cwd: string, hash: string): Verdict | null {
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  const paths = ensureProjectDirs(cwd);
  const state = loadState(paths.state);
  if (state.proposal_id && state.design_hash === hash) return readJsonIfExists<Verdict>(verdictPath(paths, state));
  return readJsonIfExists<Verdict>(path.join(paths.verdicts, `${hash}.json`));
}

export class Gate {
  constructor(private readonly event: GateEvent) {}

  handle(): Decision {
    const paths = ensureProjectDirs(this.event.cwd);
    return withLock(path.join(paths.guard, 'project.lock'), () => {
      let state = loadState(paths.state);
      const ledger = new Ledger(paths.ledger);
      // Raw inputs and final messages are used for a decision in memory.
      const { input: _input, final_message: _final, raw_ref: _raw, source_url: _source, ...event } = this.event;
      const record = (kind: string) => ledger.append(kind, { proposal_id: state.proposal_id, event });
      if (state.blocked_reason === 'paused') {
        if (event.kind === 'action.before' && (event.tool_class === 'write' || commitMode(this.event))) record('gate.paused.allow');
        return { kind: 'allow' };
      }
      if (event.kind === 'action.before' && event.tool_class === 'write' &&
          observeChallenge(paths, event, eventPaths(this.event))) {
        return { kind: 'deny', reason: 'Proposal-Guard 宿主探针：预期拒绝写入。' };
      }
      switch (event.kind) {
        case 'session.start':
          record('session.start');
          return { kind: 'context', text: INSTRUCTIONS };
        case 'prompt.submit':
          if (isProposalPrompt(extractPrompt(this.event))) {
            if (['idle', 'approved', 'limited'].includes(state.stage)) {
              state = beginProposal(state);
              ledger.append('gate.start', { proposal_id: state.proposal_id, source_event: event.event_id });
              saveState(paths.state, state);
            }
            record('prompt.submit');
            return { kind: 'context', text: INSTRUCTIONS };
          }
          return { kind: 'allow' };
        case 'action.before': {
          const mode = commitMode(this.event);
          if (mode === 'unsupported') return { kind: 'deny', reason: '门禁只允许独立执行已暂存的 Git 提交。' };
          if (event.tool_class === 'commit' || mode === 'staged') return this.checkCommit(paths, state);
          if (event.tool_class && ['search', 'fetch', 'skill', 'read', 'write'].includes(event.tool_class)) record('action.before');
          if (event.tool_class === 'write' && isDesignTarget(this.event)) {
            if (!['design', 'audit'].includes(state.stage)) {
              return { kind: 'deny', reason: `当前处于 ${state.stage} 阶段，只有设计或审计阶段可以写入设计包。` };
            }
            if (!isLiveVerified(loadHealth(paths.health).hosts[event.host], installationDigest())) {
              return { kind: 'ask', reason: '当前宿主缺少有效的现场探针，需要人工确认设计写入。',
                next_action: `运行 proposal-guard doctor --host ${event.host} --probe。` };
            }
          }
          return { kind: 'allow' };
        }
        case 'action.after':
          record('action.after');
          return { kind: 'allow' };
        case 'turn.stop': {
          if (event.stop_hook_active) return { kind: 'allow' };
          if (this.event.final_message && containsApprovalClaim(this.event.final_message)) {
            try {
              checkVerifiedApproval(paths, state);
              if (state.stage !== 'approved') throw new Error('当前裁决为 Limited');
            } catch {
              return { kind: 'stop', reason: '最终消息中的通过声明缺少当前 Approved 对账，请按实际阶段与限制修订。' };
            }
          }
          if (['research', 'audit', 'review', 'commit'].includes(state.stage)) {
            return { kind: 'stop', reason: `当前阶段为 ${state.stage}。完成当前阶段，或由操作者显式暂停。` };
          }
          return { kind: 'allow' };
        }
        case 'commit.before':
          return this.checkCommit(paths, state);
        default:
          return { kind: 'allow' };
      }
    });
  }

  private checkCommit(paths: ReturnType<typeof ensureProjectDirs>, state: ReturnType<typeof loadState>): Decision {
    try {
      checkVerifiedApproval(paths, state);
      return { kind: 'allow' };
    } catch (error) {
      return { kind: 'deny', reason: error instanceof Error ? error.message : String(error) };
    }
  }
}

export function resetGate(cwd: string, reason: string): void {
  const paths = ensureProjectDirs(cwd);
  withLock(path.join(paths.guard, 'project.lock'), () => {
    const state = loadState(paths.state);
    if (!state.proposal_id || state.stage === 'research' || state.stage === 'blocked' || state.blocked_reason === 'paused') {
      throw new Error('当前提案不能通过程序接口退回设计');
    }
    new Ledger(paths.ledger).append('gate.reset', { proposal_id: state.proposal_id, reason });
    saveState(paths.state, failToDesign(state, reason));
  });
}
