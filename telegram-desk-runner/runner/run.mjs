import { accounts, defaultPc, knownPc, urgent } from '../src/routing.js';
import { readPace, paceDecision, unknown } from './pace.mjs';
import { configuredShare } from './share.mjs';
import { openBridges } from './inbox-bridge.mjs';
import { inboxCli, openBacklog } from './backlog.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { createClient, ApiError } from './client.mjs';
import { configuredEngines, createRouting } from './routing.mjs';
import { pickup, runJob } from './job.mjs';
import { openJournal } from './journal.mjs';
import { openLedger } from './ledger.mjs';
import { createLedgerWriter } from './followup.mjs';
import { runnerVersion, redact, tail } from '../src/commands.js';
import { execute as runCmd } from './cmds.mjs';
import { HEARTBEAT_MS, WAKE_MS, RESCAN_MS } from '../src/timing.js';

const rootDir = join(import.meta.dirname, '..', '.desk-runner');

// OS がプロセス終了時に解放する。前回の異常終了で古い PID ファイルを残さない。
export function lockRunner(root) {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(root, 'runner.sqlite'));
  try {
    db.exec('BEGIN IMMEDIATE');
    return () => db.close();
  } catch {
    db.close();
    throw new Error('ランナーのロックを取得できません。二重起動を確認してください');
  }
}

export function createRunner({ root = rootDir, call, engine, engines = engine ? undefined : configuredEngines(), worker = '窓口担当',
  pc, account = accounts[pc], paceDir, usageFile, share, maxJobs = 6, reportMs = 60_000,
  pollMs = WAKE_MS, heartbeatMs = HEARTBEAT_MS, timeoutMs = 45 * 60_000, concurrency = 1,
  executeCommand = runCmd, commandWait = sleep, retryAfterMs = 15 * 60_000, verify, now = Date.now, leaseNow = Date.now, wait = sleep, ledgerWrite, inbox, bridgeEnv = {}, push, knowledgeOptions } = {}) {
  if (pc !== undefined && (!knownPc(pc) || account !== accounts[pc])) throw Error('担当PC設定が不正です');
  for (const n of [maxJobs,reportMs,pollMs, heartbeatMs, timeoutMs, concurrency, retryAfterMs]) {
    if (!Number.isSafeInteger(n) || n < 1 || n > 2_147_483_647) throw new Error('実行設定が不正です');
  }
  const remote = pc !== undefined && pc !== defaultPc;
  let pace = unknown(), previousMode;
  const routing = engines && createRouting(engines, now, call, pc, () => paceDecision(pace).claudeBlocked);
  const perTicket = !!(engines?.claude && engines.codex);
  const paceBlocked = mode => mode?.claudeBlocked && !engines?.codex;
  let retryAt = 0, seen = null;
  // next の1回の結果を空き枠へ順に渡す。同じ印で1件ずつDBを読み直さない。
  const queue = new Map();
  async function scan(signal, journal, ledger, readWake) {
    const version = await readWake();
    const started = now();
    const mode = pc && paceDecision(pace,journal.starts(),maxJobs);
    if (paceBlocked(mode) || pc && routing?.login().loggedIn === false) {
      // 取得休止中も台帳の回収は止めない。
      if (pc === defaultPc && (version && version !== seen || started-journal.lastCheck() >= RESCAN_MS)) {
        ledger.scan(call);
        seen = version;
        journal.checked(started);
      }
      previousMode = 'blocked';
      return;
    }
    const elapsed = started - journal.lastCheck();
    if (previousMode === mode?.urgentOnly && (!version || version === seen) && elapsed >= 0 && elapsed < RESCAN_MS) return;
    const rows = await call('next', pc ? { pc,urgentOnly:false } : {}, signal);
    previousMode = mode?.urgentOnly;
    if (pc) queue.clear();
    if (!pc || pc === defaultPc) ledger.scan(call);
    for (const record of journal.pending()) queue.set(record.token, { record });
    for (const row of rows) {
      if (row.status === '依頼中' || row.statusReason === '心拍切れ') queue.set(row.id, { id: row.id, caseId:row.caseId ?? row.id, dueAt:row.dueAt, internal: !!row.incidentId });
    }
    // 確認中の書き込みを消さない。開始前に読めた版だけを処理済みとする。
    if (version) seen = version;
    journal.checked(started);
  }

  async function execute(claim, signal, journal) {
    const outcome = await runJob({ ...claim, now, paceDir, usageFile, call, engine, routing, root, share, knowledgeOptions, journal, signal, verify, heartbeatMs, timeoutMs, leaseNow });
    if (['text', 'human', 'url', 'proposed', 'failed'].includes(outcome.state)) journal.clearPauses(claim.lease.id);
    if (claim.resume && !outcome.pause && outcome.state !== 'waiting') {
      queue.delete(claim.lease.token);
      journal.remove(claim.lease.token);
    }
    if (!outcome.pause) return outcome;
    const remaining = outcome.retryAt - now();
    const resumeAt = remaining > 0 ? outcome.retryAt : now() + retryAfterMs;
    if (perTicket) {
      const { id, token } = claim.lease;
      journal.defer(id, resumeAt);
      queue.set(claim.resume ? token : id, claim.resume ? { record:claim.resume } : { id, caseId:claim.row.caseId ?? id, dueAt:claim.row.dueAt, internal:!!claim.row.incidentId });
      return { state:'paused', reason:outcome.pause, retryAt:resumeAt };
    }
    retryAt = Math.max(retryAt, resumeAt);
    seen = null;
    return { state: 'paused', reason: outcome.pause, retryAt };
  }

  async function run({ signal, once = false } = {}) {
    const unlock = lockRunner(root);
    const stop = new AbortController();
    const active = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
    const running = new Map();
    const busyCases = new Set();
    let reportTimer, reporting;
    let journal, ledger, failure, backlog, bridges, timer, checking, inboxVersion, lastWake = -Infinity;
    let cmdVersion, receiving, pending = false, blockedUntil = 0, timerVersion;
    let syncing, shortCommands = Promise.resolve();
    const syncTasks = new Set();
    async function finishCommand(item) {
      const sync = item.kind === 'sync-now';
      if (sync && syncing) {
        return sendResult(item,{ ok:true, output:'すでに同期中です（開始時刻 '+syncing.startedAt+'）' });
      }
      if (sync) syncing = { kind:item.kind, startedAt:new Date(now()).toISOString() };
      let result;
      try {
        result = await executeCommand(item.kind,item.args,{ paceDir, now, root, login:routing?.login, signal:active, currentCommand:sync ? undefined : syncing });
      } catch { result = { ok:false, error:'用件の実行に失敗しました' }; }
      finally { if (sync) syncing = undefined; }
      return sendResult(item,result);
    }
    async function sendResult(item,result) {
      const body = { pc, id:item.id, ok:result.ok, output:tail(redact(result.output)), error:redact(result.error) };
      for (let attempt = 0; attempt <= 3 && !active.aborted; attempt++) {
        try {
          if (attempt) await commandWait(2000*attempt,undefined,{ signal:active });
          await call('cmdDone',body,AbortSignal.any([active,AbortSignal.timeout(10000)]));
          return;
        } catch (e) { if (e.status === 409) return; }
      }
    }

    // 受け取りは実行・結果送信を待たない。短い用件同士だけ順番を保つ。
    function commandError() {
      console.warn('用件の処理に失敗しました');
    }
    function dispatch(item) {
      if (item.kind === 'sync-now') {
        const task = finishCommand(item).catch(commandError).finally(() => syncTasks.delete(task));
        syncTasks.add(task);
      } else {
        shortCommands = shortCommands.then(() => {
          if (!active.aborted) return finishCommand(item);
        }).catch(commandError);
      }
    }
    async function settleCommands() {
      await receiving;
      await Promise.allSettled([shortCommands,...syncTasks]);
    }

    function receive() {
      if (!pc || active.aborted || now() < blockedUntil) return;
      pending = true;
      receiving ??= drain().finally(() => { receiving = null; });
      return receiving;
    }
    async function drain() {
      while (pending && !active.aborted) {
        pending = false;
        let items;
        try {
          items = await call('cmdNext',{ pc, version:runnerVersion },AbortSignal.any([active,AbortSignal.timeout(10000)]));
        } catch (e) {
          if ([400,403].includes(e.status)) {
            blockedUntil = now()+600000;
            console.warn('窓口が cmdNext を拒否しました。命令受けを10分休みます');
          }
          cmdVersion = null;
          return;
        }
        if (!Array.isArray(items)) return;
        if (items.length === 5) pending = true;
        for (const item of items) {
          if (active.aborted) return;
          dispatch(item);
        }
      }
    }

    // 主ループと独立タイマーで、進行中の問い合わせと直近の返事を共用する。
    function readWake(background = false) {
      if (checking) return checking;
      if (!background && timerVersion && now()-lastWake < WAKE_MS) {
        const { version } = timerVersion;
        timerVersion = null;
        return version;
      }
      timerVersion = null;
      lastWake = now();
      checking = call('wake',pc ? { pc } : {},active).then(({ version,cmd }) => {
        if (background) timerVersion = { version };
        if (backlog && !active.aborted) {
          const changed = version && inboxVersion !== version;
          if (version) inboxVersion = version;
          backlog.tick(changed);
        }
        if (pc && cmd && cmd !== cmdVersion && now() >= blockedUntil) {
          cmdVersion = cmd;
          receive();
        }
        return version;
      }).finally(() => { checking = null; });
      return checking;
    }
    try {
      journal = openJournal(root, now);
      if (pc) {
        async function report(initial = false) {
          await routing?.check(active,journal);
          pace = await readPace(paceDir,now());
          const login = routing?.login() ?? { loggedIn:true,expiresAt:null };
          const hold = paceBlocked(paceDecision(pace));
          const reportPace = { ...pace,hold,until:hold ? pace.until : null };
          const result = await call('heartbeat',{ pc,account,login,pace:reportPace,share:share?.status() ?? 'off',version:runnerVersion },
            AbortSignal.any([active,AbortSignal.timeout(10000)])).catch(() => {});
          if (initial || result?.cmds > 0) receive();
        }
        await report(true);
        reportTimer = setInterval(() => {
          reporting ??= report().catch(() => {}).finally(() => { reporting = null; });
        },reportMs);
      }
      if (!remote) {
        ledger = openLedger(root, { now, write: ledgerWrite, signal: active });
        ledger.kick();
      }
      if (pc === '000') {
        bridges = openBridges(root,{ env:bridgeEnv,call,now,signal:active,push });
        bridges?.tick();
      }
      if (!remote && inbox) {
        try {
          backlog = openBacklog(root, { call, cli:inbox, now, signal:active, bridge:bridges?.inbox });
        } catch { console.warn('未決の待ち行を開けませんでした'); }
      }
      if (!once && (pc || backlog)) timer = setInterval(() => {
        bridges?.tick();
        backlog?.tick();
        if (!checking && now()-lastWake >= WAKE_MS) readWake(true).catch(() => {});
      },WAKE_MS);
      if (!perTicket) retryAt = Math.max(retryAt, journal.quotaReset());
      function forbidden(error) {
        if (error.status !== 403) return false;
        previousMode = 'blocked';
        console.warn('窓口が操作を拒否しました。次の巡回で再試行します');
        return true;
      }
      async function poll() {
        if (pc) pace = await readPace(paceDir,now());
        await scan(active, journal, ledger, readWake);
        let result = { state: 'empty' };
        for (const [key, { record, id, dueAt, caseId, internal }] of [...queue].sort((a,b) => Number(!!a[1].internal) - Number(!!b[1].internal))) {
          const mode = pc && paceDecision(pace,journal.starts(),maxJobs);
          if (paceBlocked(mode) || pc && routing?.login().loggedIn === false) break;
          if (internal && (mode?.stop || mode?.urgentOnly && !urgent({dueAt},now()))) continue;
          if (running.size >= (pc && pace.status === 'unknown' ? 1 : concurrency) || active.aborted || retryAt > now()) break;
          if (busyCases.has(caseId) || record && running.has(record.token)) continue;
          if (perTicket) {
            const until = journal.retryAt(id ?? record.lease.id);
            if (until > now()) {
              result = { state:'paused', retryAt:until };
              continue;
            }
          }
          queue.delete(key);
          let claim;
          if (record) {
            claim = await pickup(record, { call, journal, signal: active });
            if (claim.state) {
              if (claim.state !== 'waiting') result = claim;
              continue;
            }
          } else {
            try {
              claim = await call('claim', { id, worker, pc, urgentOnly:mode && internal && mode.urgentOnly, requestId: randomUUID(), snapshot: true }, active);
            } catch (error) {
              if (error.status !== 409) throw error;
              result = { state: 'lost' };
              continue;
            }
          }
          if (pc && !record && claim.row.incidentId && !urgent(claim.row,now())) journal.started();
          const work = execute(claim, active, journal);
          if (once) return await work;
          const token = claim.lease.token;
          const activeCase = claim.row.caseId ?? claim.row.id;
          busyCases.add(activeCase);
          running.set(token, work.then(outcome => {
            if (outcome.reason) console.warn('ログインまたは利用枠の確認待ちです。再試行予定', new Date(outcome.retryAt).toISOString());
          }).catch(error => {
            if (forbidden(error)) return;
            failure = error;
            stop.abort();
          }).finally(() => { busyCases.delete(activeCase); running.delete(token); }));
        }
        return result;
      }
      while (!active.aborted) {
        await routing?.check(active, journal);
        if (retryAt > now()) {
          if (once) return { state: 'paused', retryAt };
          await wait(Math.min(retryAt - now(), 600_000), undefined, { signal: active });
          continue;
        }
        const started = now();
        try {
          const result = await poll();
          if (once) return result;
        } catch (error) {
          if (!forbidden(error)) throw error;
          if (once) return { state: 'forbidden' };
        }
        const untilCheck = previousMode === 'blocked' ? pollMs : journal.lastCheck() + RESCAN_MS - now();
        await wait(Math.max(0, Math.min(started + pollMs - now(), untilCheck)), undefined, { signal: active });
      }
      if (failure) throw failure;
    } catch (error) {
      if (!signal?.aborted) throw failure ?? error;
    } finally {
      if (once && !active.aborted) await ledger?.settle();
      clearInterval(reportTimer);
      clearInterval(timer);
      if (once) { await reporting; await settleCommands(); }
      if (once) await backlog?.close();
      stop.abort();
      if (!once) await backlog?.close();
      await bridges?.close();
      await Promise.allSettled(running.values());
      await reporting;
      await settleCommands();
      await ledger?.close();
      journal?.close();
      unlock();
    }
  }
  return { run };
}

if (import.meta.main) {
  const stop = new AbortController();
  for (const event of ['SIGINT', 'SIGTERM']) process.once(event, () => stop.abort());
  const env = process.env;
  try {
    const pc = env.RUNNER_PC || env.FOLLOWUP_PC;
    if (!knownPc(pc)) throw Error('RUNNER_PC が必要です');
    const runner = createRunner({
      pc,bridgeEnv:env,account:env.RUNNER_ACCOUNT,paceDir:env.RUNNER_PACE_DIR,
      maxJobs:Number(env.RUNNER_MAX_JOBS_PER_HOUR ?? 6),share:configuredShare(env,pc),
      call: createClient({ endpoint: env.WORKER_URL, secret: env.WORKER_SECRET || env.RUNNER_SECRET }),
      engines: configuredEngines(env),
      // 全票の転記と未決の回収は従来の窓口PCだけが受け持つ。
      ledgerWrite: pc === defaultPc ? createLedgerWriter({ownerPc:env.FOLLOWUP_PC || pc}) : undefined,
      inbox: pc === defaultPc ? inboxCli() : undefined,
      pollMs: Number(env.RUNNER_POLL_MS ?? WAKE_MS), concurrency: Number(env.RUNNER_CONCURRENCY ?? 1),
      timeoutMs: Number(env.RUNNER_TIMEOUT_MS ?? 2_700_000), retryAfterMs: Number(env.RUNNER_RETRY_MS ?? 900_000),
    });
    await runner.run({ signal: stop.signal });
  } catch (error) {
    console.error(error instanceof ApiError ? '窓口が操作を拒否しました。接続設定を確認してください。'
      : 'ランナーを停止しました。設定・作業フォルダ・二重起動を確認してください。');
    process.exitCode = 1;
  }
}
