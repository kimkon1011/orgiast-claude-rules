#!/usr/bin/env node
import { launchAudit, auditContext } from './unattended-job-audit.mjs';
import { seatContext } from './seat-name.mjs';
import { isEntry } from './is-entry.mjs';
import { readStdinWithTimeout } from './lib/hook-stdin.mjs';
import { sessionSummary } from './stall-scan.mjs';
import { laneHome } from './lane-doctor.mjs';
import { laneDoctorQuick, summarize, notifyLaneStops } from './lane-doctor.mjs';
import { repairContext } from './lib/lane-repair-state.mjs';
import { updateLlmState } from './lib/llm-state.mjs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const repo = fileURLToPath(new URL('../', import.meta.url));
const RETRY_MS = 60 * 60_000;
const RETRY_REASONS = /^(?:probe_failed(?::stale)?|configured:unprobed|probe_expired|dead:payment_required|disabled:expired)$/;
const timestamp = value => typeof value === 'number' ? value : Date.parse(value);
export function launchLaneAutoProbes(health, { home = laneHome(), now = Date.now(), spawnProbe = spawn } = {}) {
  const file = path.join(home, '.claude', 'lane-autoprobe.json');
  const eligible = Object.entries(health.lanes || {}).filter(([provider, state]) =>
    provider !== 'gemini-cli' && !state.alive && RETRY_REASONS.test(state.reason || '')
    && !(timestamp(state.until) > now)
    && !(state.reason === 'dead:payment_required' && now - timestamp(state.probedAt) < 86400_000)
    && !(now - timestamp(state.probedAt) < RETRY_MS));
  if (!eligible.length) return [];
  let started;
  try {
    started = updateLlmState(file, last => eligible.flatMap(([provider]) => {
      if (now - timestamp(last[provider] || 0) < RETRY_MS) return [];
      last[provider] = new Date(now).toISOString();
      return [provider];
    }));
  } catch (error) { console.error(`[lane-autoprobe] ${error.message}`); return []; }
  for (const provider of started) {
    const child = spawnProbe(process.execPath, [path.join(repo, 'tools/lane-doctor.mjs'), '--probe', '--provider', provider], {
      cwd: repo, env: { ...process.env, ORGIAST_HOME: home, ORGIAST_CALLER: 'sessionstart-lane-health.mjs' },
      detached: true, windowsHide: true, stdio: 'ignore',
    });
    child?.unref?.();
    health.lanes[provider].autoProbeStarted = true;
  }
  return started;
}
export function sessionLaneHealth(options) {
  const home = options?.home || laneHome();
  const context = auditContext(home, { now: options?.now });
  (options?.auditLaunch || launchAudit)({ ...options, home, intervalHours: 6 });
  const health = laneDoctorQuick(options);
launchLaneAutoProbes(health, { ...options, home });
  return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: seatContext(options?.pcMap, options?.hostname) + '\n' + [context, summarize(health), repairContext(health, home, options?.now), sessionSummary(home, options?.now)].filter(Boolean).join(" / ") } };
}
export async function main() {
  await readStdinWithTimeout();
  const output = sessionLaneHealth();
  const health = laneDoctorQuick({ save: false });
  await notifyLaneStops(health);
  console.log(JSON.stringify(output));
}
if (isEntry(import.meta.url)) await main();
