#!/usr/bin/env node
import { writeInPlace, buildUsageMdContent, mergeUsageIntoMd, hasUsageSections, findGbReportsDesktopDir, isUsageNewer, parseUsageMd, parseUsageTime, readUsageBeatState, writeUsageBeatState, valueAgeMinutes, readOrderPollLastRun, usageFromPlanResult } from './lib/usage-beat-core.mjs';
import { publishFleetHeartbeatRows } from './lib/stalled-session-hourly.mjs';
import { resolveFleetLabel } from './lib/fleet-label.mjs';
import { getClaudeAccountEmail } from './machine-identity.mjs';
import { fetchClaudePlanUsage } from './claude-plan-usage.mjs';
import { isEntry } from './is-entry.mjs';
import { redactSecrets } from './redact-secrets.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const MINUTE = 60_000;
const USAGE_FILE_MAX_AGE_MIN = 15;
const ROUTE_C_MIN_INTERVAL_MIN = 9;

function usageBeatOptions(argv = process.argv.slice(2)) {
  const out = { once: true, json: false, selftest: false, pc: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--once') out.once = true;
    else if (argv[i] === '--json') out.json = true;
    else if (argv[i] === '--selftest') out.selftest = true;
    else if (argv[i] === '--pc') out.pc = argv[++i];
    else throw new Error(`Unknown option: ${argv[i]}`);
  }
  return out;
}

async function runUsageBeat({ home = process.env.ORGIAST_HOME || os.homedir(), pc, now = Date.now(), io = {} } = {}) {
  // Resolve PC label
  const hostname = (io.hostname ?? os.hostname)();
  pc ||= /^(000|004|008|011|014|015|018|019|999)/.exec(hostname)?.[1] || resolveFleetLabel(home, { hostname }) || 'unknown';
  // Strip non-alphanumeric suffix for the label (PC labels are numeric)
  const pcClean = String(pc).replace(/-PC$/i, '').replace(/[^A-Za-z0-9_-]/g, '_');
  const account = (io.getAccount ?? getClaudeAccountEmail)(home) ?? '';

  // Try to get usage from usage-<PC>.md first
  let usageValue = null;
  let usageSource = 'none';
  let failReason = null;
  let retryAfterUntil = null;
  const usageFile = path.join(home, 'gb-reports', `usage-${pcClean}.md`);
  const fileUsage = parseUsageMd(usageFile);
  const fileAge = fileUsage?.valueTakenAt ? valueAgeMinutes(fileUsage.valueTakenAt, now) : Infinity;

  if (fileUsage && fileUsage.weekPct != null && fileAge <= USAGE_FILE_MAX_AGE_MIN) {
    usageValue = fileUsage;
    usageSource = 'file';
    failReason = fileUsage.failReason;
    retryAfterUntil = fileUsage.retryAfterUntil;
  } else {
    // Try to fetch fresh usage
    const state = readUsageBeatState(home);
    retryAfterUntil = state.retryAfterUntil;
    const elapsed = state.lastFetchAt ? (now - Date.parse(state.lastFetchAt)) / 1000 : Infinity;
    if (retryAfterUntil && Date.parse(retryAfterUntil) > now) {
      failReason = `retry-after: until ${retryAfterUntil}`;
    } else if (state.lastFetchAt && elapsed < 180) {
      failReason = `throttle: ${Math.round(elapsed)}s since last fetch`;
    } else {
      // Try cc-usage-collect.mjs first (if available)
      const collector = path.join(home, '.claude', 'tools', 'cc-usage-collect.mjs');
      let collected = null;
      if ((io.exists ?? fs.existsSync)(collector)) {
        try {
          const out = (io.exec ?? execFileSync)(process.execPath, [collector, '--pc', pcClean, '--json'], { encoding: 'utf8', timeout: 120_000, windowsHide: true });
          collected = JSON.parse(out);
        } catch (error) {
          failReason = `collector-fail: ${redactSecrets(String(error.message || '')).slice(0, 100)}`;
        }
      }
      if (collected?.available) {
        usageValue = usageFromPlanResult(collected, now);
        usageSource = 'collector';
      } else if (collected && !collected.available) {
        failReason = `collector: ${collected.reason || 'unavailable'}`;
        retryAfterUntil = collected.retryAfterSeconds ? new Date(now + collected.retryAfterSeconds * 1000).toISOString() : null;
      } else if (!(io.exists ?? fs.existsSync)(collector)) {
        // The direct API path is used only when the standard collector is absent.
        try {
          const apiResult = await (io.fetchUsage ?? fetchClaudePlanUsage)({ home, fetchImpl: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(15000) }) });
          if (apiResult.available) {
            usageValue = usageFromPlanResult(apiResult, now);
            usageSource = 'api';
          } else {
            failReason = `api: ${apiResult.reason || 'unknown'}`;
            retryAfterUntil = apiResult.retryAfterSeconds ? new Date(now + apiResult.retryAfterSeconds * 1000).toISOString() : null;
          }
        } catch (error) {
          failReason = `api-error: ${redactSecrets(String(error.message || '')).slice(0, 100)}`;
        }
      }
      writeUsageBeatState({ ...state, lastFetchAt: new Date(now).toISOString(), retryAfterUntil }, home);
    }
  }

  // Build base usage object for heartbeat JSON
  const weekPct = usageValue?.weekPct != null ? Number(usageValue.weekPct) : null;
  const fiveHourPct = usageValue?.fiveHourPct != null ? Number(usageValue.fiveHourPct) : null;
  const parsedTakenAt = parseUsageTime(usageValue?.valueTakenAt);
  const valueTakenAt = Number.isFinite(parsedTakenAt) ? new Date(parsedTakenAt).toISOString() : null;
  const usageResult = usageValue && usageValue.result !== 'failed' ? 'ok' : 'failed';

  const orderPollLastRun = readOrderPollLastRun(home, pcClean);

  // Build the JSON line for the beat
  const nowISO = new Date(now).toISOString();
  const beatLine = JSON.stringify({
    v: 1,
    pc: pcClean,
    account,
    at: nowISO,
    usage: {
      weekPct,
      weekResetAt: usageValue?.weekResetAt || null,
      fiveHourPct,
      fiveHourResetAt: usageValue?.fiveHourResetAt || null,
      valueTakenAt,
      result: usageResult,
      failReason,
      retryAfterUntil,
    },
    orderPollLastRun,
    routes: { B: null, C: null },
  });

  // 1. Write local ~/gb-reports/usage-beat/<PC>.jsonl
  const localBeatDir = path.join(home, 'gb-reports', 'usage-beat');
  fs.mkdirSync(localBeatDir, { recursive: true });
  const localBeatFile = path.join(localBeatDir, `${pcClean}.jsonl`);
  fs.appendFileSync(localBeatFile, beatLine + '\n');
  let localOk = true;

  // 2. Route B: Drive for desktop
  let routeB = 'skip';
  const desktopDir = (io.findDesktopDir ?? findGbReportsDesktopDir)(home);
  if (desktopDir) {
    try {
      const hbFile = path.join(desktopDir, `heartbeat-${pcClean}.json`);
      writeInPlace(hbFile, beatLine + '\n');
      // Write usage-<PC>.md if our value is newer than what's synced
      if (usageValue && usageSource !== 'none') {
        const syncedUsageFile = path.join(desktopDir, `usage-${pcClean}.md`);
        const syncedUsage = parseUsageMd(syncedUsageFile);
        if (isUsageNewer(usageValue, syncedUsage)) {
          // Read Drive side first (it may have detailed ## sections), then local as fallback
          let driveContent;
          try { driveContent = fs.readFileSync(syncedUsageFile, 'utf8'); } catch { driveContent = null; }
          let localContent;
          try { localContent = fs.readFileSync(usageFile, 'utf8'); } catch { localContent = null; }

          if (usageSource === 'file') {
            // 'file' source: if local has no sections but Drive has, merge into Drive
            if (driveContent && hasUsageSections(driveContent) && localContent && !hasUsageSections(localContent)) {
              const merged = mergeUsageIntoMd(driveContent, usageValue);
              writeInPlace(syncedUsageFile, merged);
            } else {
              writeInPlace(syncedUsageFile, localContent || buildUsageMdContent(usageValue));
            }
          } else {
            // collector/api source: merge into the content that has ## sections
            // Prefer Drive side as the base (it typically has the sections);
            // fall back to local if Drive is absent.
            const base = (driveContent && hasUsageSections(driveContent))
              ? driveContent
              : (localContent && hasUsageSections(localContent))
                ? localContent
                : null;
            const merged = mergeUsageIntoMd(base, usageValue);
            writeInPlace(syncedUsageFile, merged);
          }
        }
      }
      routeB = 'ok';
    } catch (error) {
      routeB = `error:${redactSecrets(String(error.message || '')).slice(0, 100)}`;
    }
  }

  // 3. Route C: fleet-heartbeat branch push
  let routeC = 'skip';
  if (!io.skipRouteC) {
    const state = readUsageBeatState(home);
    const lastPush = state.lastPushAt ? Date.parse(state.lastPushAt) : 0;
    if (Number.isFinite(lastPush) && now - lastPush < ROUTE_C_MIN_INTERVAL_MIN * MINUTE) {
      routeC = `skip:${Math.round((now - lastPush) / 60000)}m since last push`;
    } else {
      try {
        const relative = `usage-beats/${pcClean}.jsonl`;
        const candidate = JSON.parse(beatLine);
        candidate.routes = { B: routeB, C: 'ok' };
        const { pushed, error: pushError } = (io.publishRows ?? publishFleetHeartbeatRows)({ home, repo: path.resolve(import.meta.dirname, '..'), relative, rows: [JSON.stringify(candidate)], keep: 500, now, exec: io.gitExec });
        if (pushed) {
          routeC = 'ok';
          const newState = readUsageBeatState(home);
          newState.lastPushAt = nowISO;
          writeUsageBeatState(newState, home);
        } else {
          routeC = `error:${redactSecrets(String(pushError?.message || 'push-failed')).slice(0, 80)}`;
        }
      } catch (error) {
        routeC = `error:${redactSecrets(String(error.message || '')).slice(0, 80)}`;
      }
    }
  } else {
    routeC = 'skip:selftest';
  }

  // Rebuild beatLine with route results
  const parsed = JSON.parse(beatLine);
  parsed.routes = { B: routeB, C: routeC };
  const finalLine = JSON.stringify(parsed);

  // Overwrite the last line in the local file with routes filled in
  const localContent = fs.readFileSync(localBeatFile, 'utf8').trim().split('\n');
  localContent[localContent.length - 1] = finalLine;
  fs.writeFileSync(localBeatFile, localContent.join('\n') + '\n');

  // Route B: also update the heartbeat file with the final line
  if (routeB === 'ok' && desktopDir) {
    try {
      const hbFile = path.join(desktopDir, `heartbeat-${pcClean}.json`);
      writeInPlace(hbFile, finalLine + '\n');
    } catch { /* best-effort */ }
  }

  const exitOk = routeB === 'ok' || routeC === 'ok' || localOk;
  return { beatLine: finalLine, pc: pcClean, account, usage: parsed.usage, routes: parsed.routes, exitOk, failReason };
}

async function main(io = {}) {
  const opts = usageBeatOptions();
  const home = io.home ?? process.env.ORGIAST_HOME ?? os.homedir();
  if (opts.selftest) {
    // Self-test: check that imports work and paths resolve
    const pc = opts.pc || os.hostname().match(/^(\d{3})/)?.[1] || '011';
    const result = await runUsageBeat({ home, pc, now: Date.now(), io: { skipRouteC: true } });
    return { ...result, selftest: true };
  }
  return await runUsageBeat({ home, pc: opts.pc, now: Date.now() });
}

export { runUsageBeat };

if (isEntry(import.meta.url)) {
  const opts = usageBeatOptions();
  try {
    const result = await main();
    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      const status = result.exitOk ? 'ok' : 'fail';
      console.log(`usage-beat ${result.pc}: ${status} (B=${result.routes.B}, C=${result.routes.C})`);
    }
    process.exitCode = result.exitOk ? 0 : 1;
  } catch (error) {
    const msg = redactSecrets(String(error.message || error)).slice(0, 200);
    if (opts.json) console.log(JSON.stringify({ error: msg }));
    else console.error(`usage-beat error: ${msg}`);
    process.exitCode = 1;
  }
}
