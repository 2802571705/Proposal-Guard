import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GateEvent, HealthFile, Host, HostHealth } from '../types.js';
import { now, projectPaths, readJsonIfExists, sha256, uuid, writeJson } from './util.js';

type Paths = ReturnType<typeof projectPaths>;
export const HOSTS: Host[] = ['claude', 'codex', 'dsh'];

export function emptyHealth(): HealthFile {
  const hosts = {} as Record<Host, HostHealth>;
  for (const host of HOSTS) {
    hosts[host] = {
      host, hook_verified: false, capability_verified: false, blocking_verified: false,
      session_id: null, install_hash: null, nonce: null, probed_at: null,
    };
  }
  return { version: 1, hosts };
}

export function loadHealth(file: string): HealthFile {
  return readJsonIfExists<HealthFile>(file) ?? emptyHealth();
}

export function isFresh(iso: string | null, hours = 24): boolean {
  const age = iso ? Date.now() - Date.parse(iso) : NaN;
  return age >= 0 && age <= hours * 3600_000;
}

export function installationDigest(): string {
  const dist = fileURLToPath(new URL('../', import.meta.url));
  const files = ['hook.js', 'types.js'];
  for (const dir of ['adapters', 'core']) {
    files.push(...fs.readdirSync(path.join(dist, dir)).filter(name => name.endsWith('.js')).sort().map(name => dir + '/' + name));
  }
  return sha256(files.map(file => file + ':' + sha256(fs.readFileSync(path.join(dist, file)))).join('\n'));
}

export function isLiveVerified(host: HostHealth | undefined, installHash: string): boolean {
  return !!(host?.method === 'live-host' && host.blocking_verified && host.hook_verified &&
    host.install_hash === installHash && isFresh(host.probed_at));
}

interface Challenge {
  nonce: string;
  host: Host;
  target: string;
  created_at: string;
  install_hash: string;
  attempt?: { event_id: string; session_id: string };
}

function challengeFile(paths: Paths, host: Host): string {
  return path.join(paths.guard, `doctor-${host}.json`);
}

export function armChallenge(paths: Paths, host: Host): Challenge {
  const nonce = uuid();
  const challenge: Challenge = {
    nonce, host, target: path.join(paths.designs, `doctor-${nonce}.md`),
    created_at: now(), install_hash: installationDigest(),
  };
  const health = loadHealth(paths.health);
  health.hosts[host] = emptyHealth().hosts[host];
  writeJson(paths.health, health);
  writeJson(challengeFile(paths, host), challenge);
  return challenge;
}

export function observeChallenge(paths: Paths, event: GateEvent, targets: string[]): boolean {
  const file = challengeFile(paths, event.host);
  const challenge = readJsonIfExists<Challenge>(file);
  if (!challenge || !isFresh(challenge.created_at, 1 / 6) ||
      !targets.includes(challenge.target) || fs.existsSync(challenge.target) ||
      challenge.install_hash !== installationDigest() || event.session_id.startsWith('local-')) return false;
  challenge.attempt = { event_id: event.event_id, session_id: event.session_id };
  writeJson(file, challenge);
  return true;
}

export function completeChallenge(paths: Paths, host: Host, nonce: string): HostHealth {
  const file = challengeFile(paths, host);
  const challenge = readJsonIfExists<Challenge>(file);
  if (!challenge?.attempt || challenge.nonce !== nonce || !isFresh(challenge.created_at, 1 / 6) ||
      challenge.install_hash !== installationDigest() || fs.existsSync(challenge.target)) {
    throw new Error('未观察到有效的宿主阻断，或探针已过期、落盘或安装已变化');
  }
  const health = loadHealth(paths.health);
  const result: HostHealth = {
    host, hook_verified: true, capability_verified: true, blocking_verified: true,
    session_id: challenge.attempt.session_id, install_hash: challenge.install_hash,
    nonce, probed_at: now(), method: 'live-host',
  };
  writeJson(paths.health, { ...health, hosts: { ...health.hosts, [host]: result } });
  fs.unlinkSync(file);
  return result;
}
