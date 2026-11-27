import fs from 'node:fs';
import type { HealthFile, Host, HostHealth } from '../types.js';
import { now, readJson, writeJson } from './util.js';

const HOSTS: Host[] = ['claude', 'codex', 'dsh'];

export function emptyHealth(): HealthFile {
  const hosts = {} as Record<Host, HostHealth>;
  for (const host of HOSTS) {
    hosts[host] = {
      host,
      hook_verified: false,
      capability_verified: false,
      blocking_verified: false,
      session_id: null,
      install_hash: null,
      nonce: null,
      probed_at: null,
    };
  }
  return { version: 1, hosts };
}

export function loadHealth(file: string): HealthFile {
  if (!fs.existsSync(file)) return emptyHealth();
  return readJson<HealthFile>(file);
}

export function saveHealth(file: string, health: HealthFile): void {
  writeJson(file, health);
}

export function markProbe(
  file: string,
  host: Host,
  sessionId: string,
  nonce: string,
  installHash: string,
  blocking: boolean,
): void {
  const health = loadHealth(file);
  health.hosts[host] = {
    ...health.hosts[host],
    hook_verified: true,
    capability_verified: true,
    blocking_verified: blocking,
    session_id: sessionId,
    install_hash: installHash,
    nonce,
    probed_at: now(),
  };
  saveHealth(file, health);
}

export function isFresh(iso: string | null, hours = 24): boolean {
  if (!iso) return false;
  return Date.now() - new Date(iso).getTime() <= hours * 3600_000;
}
