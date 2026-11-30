import type { ProjectState, Stage } from '../types.js';
import { now, readJsonIfExists, writeJson } from './util.js';

const TRANSITIONS: Partial<Record<Stage, Stage[]>> = {
  idle: ['research'], research: ['design'], design: ['review'],
  review: ['implementation', 'completed'],
  implementation: ['reconciled'], reconciled: ['committed'],
};

export const LEGACY_STAGES: ReadonlySet<Stage> = new Set(['audit', 'commit', 'approved', 'limited']);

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
  return TRANSITIONS[from]?.includes(to) ?? false;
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
