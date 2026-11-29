import fs from 'node:fs';
import path from 'node:path';
import type { Decision, GateEvent, Host, Verdict } from '../types.js';
import { Ledger } from './ledger.js';
import { isFresh, loadHealth, markProbe } from './health.js';
import { failToDesign, loadState, saveState } from './state.js';
import {
  containsApprovalClaim,
  extractPrompt,
  isDesignTarget,
  isProposalPrompt,
  readDesignHash,
} from './trigger.js';
import { ensureProjectDirs, now } from './util.js';

const INSTRUCTIONS = [
  '提案门禁已启用。设计任何方案前必须完成以下步骤：',
  '1. 联网检索是否已有开源模型、框架或产品可以直接复用；在证据账本中留下 search 与 fetch 事件。',
  '2. 从 nature-skills 中选择相关技能（如 researchwrite、nature-writing、nature-reviewer）并实际调用，留下 skill 事件。',
  '3. 把设计写成结构化设计包：主张、五轴力度、证据、担保、反驳条件、派生工件。',
  '4. 每个关键主张至少两条独立全文标注，再由两名冷会话评审；评审不通过就回到设计，不得直接给出最终方案。',
  '5. 只有 verdict 为 approved 或 limited 才能提交；limited 必须写明未验证的宿主或未完成的对账项。',
  '6. 方案只包含完成目标所需的核心改动，不引入防御性测试、冒烟测试、额外门禁、兼容分支或兜底逻辑。',
].join('\n');

function verdictFile(cwd: string, hash: string): string {
  return path.join(cwd, '.proposal-guard', 'verdicts', `${hash}.json`);
}

export function loadVerdict(cwd: string, hash: string): Verdict | null {
  const file = verdictFile(cwd, hash);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8')) as Verdict;
}

export class Gate {
  private readonly event: GateEvent;
  private readonly cwd: string;

  constructor(event: GateEvent) {
    this.event = event;
    this.cwd = event.cwd;
  }

  handle(): Decision {
    const paths = ensureProjectDirs(this.cwd);
    const state = loadState(paths.state);
    const ledger = new Ledger(paths.ledger);

    switch (this.event.kind) {
      case 'session.start': {
        ledger.append('session.start', { event: this.event });
        return { kind: 'context', text: INSTRUCTIONS };
      }
      case 'prompt.submit': {
        const prompt = extractPrompt(this.event);
        if (isProposalPrompt(prompt)) {
          const reset = state.stage === 'idle' || state.stage === 'approved' || state.stage === 'limited';
          if (reset) {
            state.stage = 'research';
            state.round += 1;
            state.blocked_reason = null;
            saveState(paths.state, state);
          }
          ledger.append('prompt.submit', { event: this.event, prompt_digest: this.event.input_digest });
          return { kind: 'context', text: INSTRUCTIONS };
        }
        if (containsApprovalClaim(prompt) && state.stage !== 'approved' && state.stage !== 'limited') {
          return {
            kind: 'deny',
            reason: '当前没有通过审查的裁决，不能声称方案已通过验证。',
            next_action: '运行 proposal-guard status 查看阶段，或先完成评审。',
          };
        }
        return { kind: 'allow' };
      }
      case 'action.before': {
        // 暂停是文档规定的退出通道（docs/design.md:402），暂停期间直接放行并留痕
        if (state.blocked_reason === 'paused') {
          if (this.event.tool_class === 'write') ledger.append('gate.paused.allow', { event: this.event });
          return { kind: 'allow' };
        }
        if (this.event.tool_class === 'commit' || (this.event.tool_class === 'exec' && JSON.stringify(this.event.input ?? {}).includes('git commit'))) {
          return this.checkCommit(state, paths.verdicts);
        }
        if (this.event.tool_class === 'write' && isDesignTarget(this.event)) {
          const health = loadHealth(paths.health);
          const host = health.hosts[this.event.host as Host];
          if (!host?.hook_verified || !isFresh(host.probed_at)) {
            return {
              kind: 'ask',
              reason: '当前宿主的 hook 尚未通过探测，设计写入需要确认。',
              next_action: '运行 proposal-guard doctor --probe。',
            };
          }
          if (state.stage === 'idle') {
            return {
              kind: 'deny',
              reason: '设计阶段尚未开始，先完成检索与技能调用。',
              next_action: '运行 proposal-guard start 并完成研究阶段。',
            };
          }
        }
        return { kind: 'allow' };
      }
      case 'action.after': {
        ledger.append('action.after', { event: this.event });
        return { kind: 'allow' };
      }
      case 'evidence.fetch': {
        ledger.append('evidence.fetch', { event: this.event });
        return { kind: 'allow' };
      }
      case 'evidence.read': {
        ledger.append('evidence.read', { event: this.event });
        return { kind: 'allow' };
      }
      case 'turn.stop': {
        if (state.blocked_reason === 'paused') return { kind: 'allow' };
        if (state.stage === 'research' || state.stage === 'design' || state.stage === 'audit' || state.stage === 'review') {
          if (state.stage !== 'design') {
            return {
              kind: 'stop',
              reason: `当前阶段为 ${state.stage}，提案流程尚未完成。完成当前阶段或显式运行 proposal-guard pause。`,
            };
          }
        }
        return { kind: 'allow' };
      }
      case 'commit.before': {
        if (state.blocked_reason === 'paused') return { kind: 'allow' };
        return this.checkCommit(state, paths.verdicts);
      }
      case 'health.probe': {
        const sessionId = String(this.event.input?.session_id ?? this.event.session_id);
        const nonce = String(this.event.input?.nonce ?? '');
        const installHash = String(this.event.input?.install_hash ?? '');
        markProbe(paths.health, this.event.host as Host, sessionId, nonce, installHash, true);
        return { kind: 'allow' };
      }
      case 'review.result': {
        ledger.append('review.result', { event: this.event });
        return { kind: 'allow' };
      }
      default:
        return { kind: 'allow' };
    }
  }

  private checkCommit(state: ReturnType<typeof loadState>, verdictsDir: string): Decision {
    const hash = state.design_hash ?? readDesignHash(this.cwd);
    if (!hash) {
      return { kind: 'deny', reason: '没有可核对的设计哈希。', next_action: '先完成设计包与审查。' };
    }
    const verdict = loadVerdict(this.cwd, hash);
    if (!verdict) {
      return { kind: 'deny', reason: '没有裁决文件。', next_action: '运行 proposal-guard review 与 verdict。' };
    }
    if (verdict.status !== 'approved' && verdict.status !== 'limited') {
      return { kind: 'deny', reason: `裁决为 ${verdict.status}，不能提交。`, next_action: '回到设计阶段修订并重新审查。' };
    }
    if (verdict.status === 'limited' && verdict.external_family) {
      return { kind: 'deny', reason: 'limited 裁决不应声明外部家族评审已完成。', next_action: '修正裁决元数据。' };
    }
    return {
      kind: 'ask',
      reason: `裁决为 ${verdict.status}。提交前请核对 verify --final 的对账结果。`,
      next_action: '运行 proposal-guard verify --final。',
    };
  }
}

export function resetGate(cwd: string, reason: string): void {
  const paths = ensureProjectDirs(cwd);
  const state = loadState(paths.state);
  saveState(paths.state, failToDesign(state, reason));
  new Ledger(paths.ledger).append('gate.reset', { reason, at: now() });
  void verdictFile;
}
