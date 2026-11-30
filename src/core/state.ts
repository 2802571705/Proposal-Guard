import fs from 'node:fs';
import path from 'node:path';
import type { ProjectState, Stage } from '../types.js';
import { now, readJsonIfExists, uuid, writeJson } from './util.js';

const ORDER: Stage[] = ['idle', 'research', 'design', 'audit', 'review', 'commit', 'approved', 'limited'];

export function initialState(): ProjectState {
  return {
    version: 1,
    stage: 'idle',
    round: 1,
    proposal_id: null,
    design_hash: null,
    design_path: null,
    blocked_reason: null,
    failure_stage: null,
    updated_at: now(),
  };
}

export function loadState(file: string): ProjectState {
  return readJsonIfExists<ProjectState>(file) ?? initialState();
}

export function saveState(file: string, state: ProjectState): void {
  state.updated_at = now();
  writeJson(file, state);
}

export function canAdvance(from: Stage, to: Stage): boolean {
  if (from === to) return true;
  if (from === 'blocked' || from === 'approved' || from === 'limited') return false;
  const i = ORDER.indexOf(from);
  const j = ORDER.indexOf(to);
  if (i < 0 || j < 0) return false;
  return j === i + 1;
}

export function advance(state: ProjectState, to: Stage): ProjectState {
  if (!canAdvance(state.stage, to)) {
    throw new Error(`cannot advance from ${state.stage} to ${to}`);
  }
  return { ...state, stage: to, failure_stage: null };
}

export function failToDesign(state: ProjectState, reason: string): ProjectState {
  const round = state.round + 1;
  const revised = { ...state, design_hash: null, design_path: null, blocked_reason: reason, failure_stage: state.stage, round };
  if (round > 3) {
    return { ...revised, stage: 'blocked' };
  }
  return { ...revised, stage: 'design' };
}

export function beginProposal(state: ProjectState): ProjectState {
  const legacy = !state.proposal_id && state.stage !== 'blocked';
  if (state.blocked_reason === 'paused' || (!legacy && !['idle', 'approved', 'limited'].includes(state.stage))) {
    throw new Error(`当前阶段 ${state.stage} 不能启动新提案`);
  }
  return { ...initialState(), stage: 'research', proposal_id: uuid() };
}

export function designSnapshotPath(designsDir: string, hash: string): string {
  return path.join(designsDir, hash);
}

export function fileExists(file: string): boolean {
  return fs.existsSync(file);
}
