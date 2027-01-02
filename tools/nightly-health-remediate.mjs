#!/usr/bin/env node
import { publishSeatPr } from './pr-land.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isEntry } from './is-entry.mjs';
import { redactAll } from './lib/redact.mjs';
import { notifyKim } from './notify-kim.mjs';
import { addDecision } from './pending-decisions.mjs';
import { appendLineWithRetry } from './lib/append-line.mjs';
import { getScheduledTaskInfo, startScheduledTask, stopScheduledTask } from './lib/scheduled-task.mjs';
import { playbooks as defaultPlaybooks } from './lib/remediate-playbooks/index.mjs';
import { parseDeferred } from './lib/executor-gate.mjs';

const DAY = 86400000;
export function normalizeMessage(value) { return String(value || '').replace(/\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d)?/g, '<time>').replace(/\b\d+\b/g, '<n>').replace(/\s+/g, ' ').trim(); }
export function anomalyFingerprint(anomaly) { return crypto.createHash('sha256').update(`${anomaly.label}|${normalizeMessage(anomaly.message)}`).digest('hex').slice(0, 16); }
export function slugify(value) { return String(value).normalize('NFKD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 40) || 'nightly-health'; }

export function getTodayJstStartMs(nowDate = new Date()) {
  const d = nowDate instanceof Date ? nowDate : new Date(nowDate);
  if (Number.isNaN(d.getTime())) return NaN;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const parts = formatter.formatToParts(d);
  const year = parts.find((p) => p.type === 'year').value;
  const month = parts.find((p) => p.type === 'month').value;
  const day = parts.find((p) => p.type === 'day').value;
  return Date.parse(`${year}-${month}-${day}T00:00:00+09:00`);
}

export function isRanAtTodayJst(ranAtStr, nowDate = new Date()) {
  if (!ranAtStr) return false;
  const ranAtMs = Date.parse(ranAtStr);
  if (Number.isNaN(ranAtMs)) return false;
  const startMs = getTodayJstStartMs(nowDate);
  if (Number.isNaN(startMs)) return false;
  return ranAtMs >= startMs;
}

/** 予算・件数上限で後回しになった項目を翌晩先頭に回すための安定ソート。 */
export function orderAnomaliesForRun(anomalies, prior, fingerprintOf = anomalyFingerprint) {
  const latestByFp = new Map();
  for (const row of prior || []) {
    if (!row?.fingerprint) continue;
    // skipped は重複排除の記録であり処理の実体ではないため、最新判定から除外する。
    // （最新が skipped だと、その前の予算切れ deferred が隠れて tier 1 が 0 件になる）
    if (row.outcome === 'skipped') continue;
    const prev = latestByFp.get(row.fingerprint);
    const rowMs = Date.parse(row.ranAt);
    if (!prev || (!Number.isNaN(rowMs) && rowMs >= (Date.parse(prev.ranAt) || 0))) {
      latestByFp.set(row.fingerprint, row);
    }
  }
  const isBudgetDeferred = (row) => {
    if (!row || row.outcome !== 'deferred') return false;
    const reason = String(row.reason || '');
    return reason.includes('予算') || reason.includes('上限');
  };
  return anomalies
    .map((anomaly, index) => {
      const fingerprint = fingerprintOf(anomaly);
      const latest = latestByFp.get(fingerprint);
      let tier = 2;
      let ranAtMs = 0;
      if (!latest) tier = 0;
      else if (isBudgetDeferred(latest)) {
        tier = 1;
        ranAtMs = Date.parse(latest.ranAt) || 0;
      }
      return { anomaly, index, tier, ranAtMs };
    })
    .sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (a.tier === 1 && a.ranAtMs !== b.ranAtMs) return a.ranAtMs - b.ranAtMs;
      return a.index - b.index;
    })
    .map(({ anomaly }) => anomaly);
}

function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
function readLedger(file) { try { return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(JSON.parse); } catch { return []; } }
function redactValue(value) {
  if (typeof value === 'string') return redactAll(value);
  if (Array.isArray(value)) return value.map(redactValue);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactValue(item)]));
  return value;
}
function command(exe, args, options = {}) { const result = spawnSync(exe, args, { encoding: 'utf8', windowsHide: true, ...options }); return { status: result.status, stdout: result.stdout || '', stderr: result.stderr || '', error: result.error }; }
function ymd(now) { return now.toISOString().slice(0, 10).replaceAll('-', ''); }

export async function runRemediation({
  home = process.env.ORGIAST_HOME || os.homedir(), now = new Date(), dryRun = false, json = false,
  noWait = false, waitMin = process.env.NIGHTLY_REMEDIATE_WAIT_MIN, pollMs = process.env.NIGHTLY_REMEDIATE_WAIT_POLL_MS,
  repo = path.resolve(import.meta.dirname, '..'), playbooks = defaultPlaybooks, run = command,
  notify = notifyKim, decision = addDecision, maxCodex = 3, maxMinutes = 45,
  clock = Date.now, budgetMinutes = process.env.NIGHTLY_REMEDIATE_BUDGET_MIN,
  taskApi = { get: getScheduledTaskInfo, start: startScheduledTask, stop: stopScheduledTask }
} = {}) {
  const configuredBudget = Number(budgetMinutes);
  maxMinutes = Math.min(maxMinutes, Number.isFinite(configuredBudget) && configuredBudget > 0 ? configuredBudget : 80);
  const started = clock();
  const remainingMs = () => maxMinutes * 60000 - (clock() - started);
  const laneTimeout = () => {
    if (remainingMs() < 5 * 60000) throw new Error('remediation-budget-deferred');
    return Math.floor((remainingMs() - 3 * 60000) / 1000) * 1000;
  };
  const logFile = path.join(home, '.claude', 'logs', 'nightly-health-remediate.log');
  // run-hidden.vbs redirects stdout to logFile and holds a Windows write handle.
  // Retrying that handle cannot succeed until this process exits. Keep a durable
  // sibling record and let the wrapper write the same line through stdout.
  const eventsLogFile = logFile.replace(/\.log$/, '.events.log');
  let wrapperOwnsLog = false;
  const appendLog = async (line) => {
    if (!wrapperOwnsLog) {
      try { await appendLineWithRetry(logFile, line, { attempts: 1 }); return; }
      catch (error) { if (error.code !== 'EBUSY') throw error; wrapperOwnsLog = true; }
    }
    console.log(line);
    await appendLineWithRetry(eventsLogFile, line);
  };
  const appendEvent = async (eventObj, line) => {
    const jsonl = typeof eventObj === 'string' ? eventObj : JSON.stringify(eventObj);
    try { await appendLineWithRetry(eventsLogFile, jsonl); }
    catch (error) { console.error(`WARN events.log追記失敗: ${redactAll(error?.message ?? error)}`); }
    if (line) {
      console.log(line);
      if (!wrapperOwnsLog) {
        try { await appendLineWithRetry(logFile, line, { attempts: 1 }); }
        catch (error) { if (error.code === 'EBUSY') wrapperOwnsLog = true; else console.error(`WARN ログ追記失敗: ${redactAll(error?.message ?? error)}`); }
      }
    }
  };

  const healthFile = path.join(home, '.claude', '.nightly-health-last.json');
  let input = readJson(healthFile, { anomalies: [] });

  const parsedWaitMin = Number(waitMin);
  const effectiveWaitMin = Number.isFinite(parsedWaitMin) && parsedWaitMin > 0 ? parsedWaitMin : 25;
  const parsedPollMs = Number(pollMs);
  const effectivePollMs = Number.isFinite(parsedPollMs) && parsedPollMs > 0 ? parsedPollMs : 30000;

  if (!noWait && !isRanAtTodayJst(input.ranAt, now)) {
    const startWaitIso = new Date(clock()).toISOString();
    await appendEvent(
      { event: 'remediate.wait_for_health', status: 'start', ranAt: startWaitIso, ranAtInput: input.ranAt || null, waitMin: effectiveWaitMin, pollMs: effectivePollMs },
      `${startWaitIso} remediate.wait_for_health start (ranAt: ${input.ranAt || 'none'}, max ${effectiveWaitMin}m)`
    );

    const waitDeadline = clock() + effectiveWaitMin * 60000;
    let fresh = false;
    while (clock() < waitDeadline) {
      await new Promise((resolve) => setTimeout(resolve, effectivePollMs));
      input = readJson(healthFile, { anomalies: [] });
      if (isRanAtTodayJst(input.ranAt, now)) {
        fresh = true;
        break;
      }
    }

    if (fresh) {
      const endWaitIso = new Date(clock()).toISOString();
      await appendEvent(
        { event: 'remediate.wait_for_health', status: 'completed', ranAt: endWaitIso, ranAtInput: input.ranAt || null },
        `${endWaitIso} remediate.wait_for_health completed (ranAt: ${input.ranAt || 'none'})`
      );
    } else {
      const endWaitIso = new Date(clock()).toISOString();
      await appendEvent(
        { event: 'remediate.wait_for_health', status: 'timeout', stale_input: true, ranAt: endWaitIso, ranAtInput: input.ranAt || null },
        `${endWaitIso} remediate.wait_for_health timeout stale_input (ranAt: ${input.ranAt || 'none'})`
      );
    }
  }

  const anomalies = Array.isArray(input.anomalies) ? input.anomalies : [];
  if (!anomalies.length) {
    // A healthy/no-op run must also advance the monitored heartbeat.
    if (!dryRun) {
      try { await appendLog(`${now.toISOString()} remediation started`); }
      catch (error) { console.error(`WARN ログ追記失敗: ${redactAll(error?.message ?? error)}`); }
    }

    const result = { exitCode: 0, fixed: [], prs: [], escalated: [], deferred: [], budgetSkipped: [], suppressed: [], skipped: [], plan: [] };
    const cacheTime = input.ranAt || 'キャッシュなし';
    if (json) console.log(JSON.stringify({ ...result, message: `ok:異常なし（${cacheTime}）` }, null, 2));
    else console.log(`ok:異常なし（${cacheTime}）`);
    return result;
  }
  const ledgerFile = path.join(home, '.claude', 'nightly-health-remediate-ledger.jsonl');
  const prior = readLedger(ledgerFile);
  const result = { exitCode: 0, fixed: [], prs: [], escalated: [], deferred: [], budgetSkipped: [], suppressed: [], skipped: [], plan: [] };
  const tasks = { get: (name) => taskApi.get(name), start: (name) => taskApi.start(name), stop: (name) => taskApi.stop(name) };
  const record = async (anomaly, outcome, extra = {}) => {
    const row = redactValue({ fingerprint: anomalyFingerprint(anomaly), label: anomaly.label, outcome, ...extra, ranAt: now.toISOString() });
    if (!dryRun) {
      const line = `${row.ranAt} ${outcome} ${anomaly.label}${extra.playbook ? ` (${extra.playbook})` : ''}${extra.prUrl ? ` ${extra.prUrl}` : ''}`;
      try { await appendLineWithRetry(ledgerFile, JSON.stringify(row)); }
      catch (error) { console.error(`WARN 台帳追記失敗: ${redactAll(error?.message ?? error)}`); }
      try { await appendLog(line); }
      catch (error) { console.error(`WARN ログ追記失敗: ${redactAll(error?.message ?? error)}`); console.log(line); }
    }
    return row;
  };
  const fileDecision = (text) => { try { decision({ source: 'nightly-health-remediate', text }, { home, now }); } catch (error) { console.error(`WARN decision記録失敗: ${redactAll(error?.message ?? error)}`); } };
  const context = {
    now, tasks, reranToday: false,
    repairDialogWatcher: () => {
      const result = run(process.execPath, [path.join(repo, 'tools', 'register-stuck-dialog-task.mjs')], { cwd: repo });
      if (result.status !== 0) throw new Error(result.stderr || 'watcher registration failed');
    },
    async verifyDialogWatcher() {
      for (let i = 0; i < 12; i++) {
        const heartbeat = readJson(path.join(home, '.claude', 'heartbeat', 'stuck-dialog-watch.json'), {});
        if (heartbeat.ok && Date.parse(heartbeat.finishedAt) >= now.getTime()) return true;
        await new Promise(resolve => setTimeout(resolve, 2500));
      }
      return false;
    },
    readRepoFile: (file) => fs.readFileSync(path.resolve(repo, file), 'utf8'),
    async waitForLogAdvance(log, minutes) {
      const file = path.join(home, '.claude', 'logs', log); const before = fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0;
      for (let i = 0; i < minutes * 12; i += 1) { await new Promise((resolve) => setTimeout(resolve, 5000)); if (fs.existsSync(file) && fs.statSync(file).mtimeMs > before) return true; }
      return false;
    }
  };
  let codexCount = 0;
  const plan = (anomaly, action, detail = '') => {
    const text = `PLAN ${anomaly.label}: ${action}${detail ? `(${detail})` : ''}`;
    result.plan.push({ label: anomaly.label, action, reason: detail || undefined, text });
    if (!json) console.log(text);
  };
  const defer = async (anomaly, reason) => result.deferred.push(await record(anomaly, dryRun ? 'deferred' : 'deferred', { reason }));
  const seenThisRun = new Set();
  const orderedAnomalies = orderAnomaliesForRun(anomalies, prior, anomalyFingerprint);
  for (const raw of orderedAnomalies) {
    const anomaly = { ...raw, logTail: redactAll(raw.logTail || ''), message: redactAll(raw.message || ''), laneReason: redactAll(raw.laneReason || '') };
    const fingerprint = anomalyFingerprint(anomaly);
    if (seenThisRun.has(fingerprint)) { result.skipped.push(await record(anomaly, 'skipped', { reason: '同一実行内で処理済み' })); continue; }
    seenThisRun.add(fingerprint);
    if (prior.some((row) => row.fingerprint === fingerprint && now - new Date(row.ranAt) < DAY)) { result.skipped.push(await record(anomaly, 'skipped', { reason: '同日処理済み' })); continue; }
    // 部品の故障はコード修理では直らないため、playbook・Codex・git worktree へ渡さず切り離しへ回す
    if (anomaly.type === 'disk_hardware_error') {
      if (prior.some((row) => row.fingerprint === fingerprint && row.outcome === 'escalated' && now - new Date(row.ranAt) < 3 * DAY)) {
        result.deferred.push(await record(anomaly, 'deferred', { reason: '切り離しの依頼済み（3日以内）' }));
      } else if (dryRun) plan(anomaly, 'escalate', '部品の故障のため、コード修理ではなく影響の切り離し（R-1686）');
      else {
        fileDecision(`何が起きた: ${anomaly.label} — ${anomaly.message}\n次の手: 担当の Claude Code が R-1686 に沿って、交換を待たず影響の切り離しを始める`);
        result.escalated.push(await record(anomaly, 'escalated', { reason: '部品の故障。影響の切り離し（R-1686）が必要' }));
      }
      continue;
    }
    let handled = false;
    for (const playbook of playbooks) {
      try {
        if (!await playbook.match(anomaly, context)) continue;
        if (dryRun) { plan(anomaly, `playbook=${playbook.name}`); handled = true; break; }
        const applied = await playbook.apply(anomaly, context);
        const verified = applied.outcome !== 'unhandled' && await playbook.verify(anomaly, context, applied);
        if (!verified) continue;
        const bucket = applied.outcome === 'suppressed' ? result.suppressed : result.fixed;
        bucket.push(await record(anomaly, applied.outcome, { playbook: playbook.name, note: applied.note })); handled = true; break;
      } catch (error) {
        result.playbookErrors ??= [];
        result.playbookErrors.push(await record(anomaly, 'playbook-error', { playbook: playbook.name, reason: redactAll(error?.message ?? error) }));
        handled = true; break;
      }
    }
    if (handled) continue;
    const history = prior.filter((row) => row.fingerprint === fingerprint);
    const recentPr = history.findLast?.((row) => row.outcome === 'pr' && now - new Date(row.ranAt) < 3 * DAY)
      || [...history].reverse().find((row) => row.outcome === 'pr' && now - new Date(row.ranAt) < 3 * DAY);
    const recentEscalation = history.some((row) => row.outcome === 'escalated' && now - new Date(row.ranAt) < 3 * DAY);
    const repeatedlyUnfixed = history.filter((row) => ['deferred', 'pr'].includes(row.outcome) && now - new Date(row.ranAt) < 7 * DAY).length >= 2;
    if (anomaly.laneReason) {
      const reason = anomaly.laneReason;
      if (dryRun) plan(anomaly, 'escalate', reason);
      else {
        fileDecision(`何が起きた: ${anomaly.label} — ${anomaly.message}\nPlaybook判定: ${reason}\n判断してほしい1点: 手動対応を優先するか。`);
        result.escalated.push(await record(anomaly, 'escalated', { reason }));
      }
      continue;
    }
    if (recentPr) {
      const open = run('gh', ['pr', 'list', '--state', 'open', '--search', fingerprint, '--json', 'url'], { cwd: repo });
      let isOpen = true;
      if (open.status === 0) { try { isOpen = JSON.parse(open.stdout || '[]').length > 0; } catch { isOpen = true; } }
      if (isOpen) {
        const reason = open.status === 0 ? '同じfingerprintのPRがopenでマージ待ち' : 'PR状態を確認できないため安全側で持ち越し';
        if (dryRun) plan(anomaly, 'deferred', reason); else await defer(anomaly, reason);
        continue;
      }
    }
    if (recentEscalation) {
      const reason = '前回のescalatedから3日間の冷却中';
      if (dryRun) plan(anomaly, 'deferred', reason); else await defer(anomaly, reason);
      continue;
    }
    if (repeatedlyUnfixed) {
      const reason = '過去7日に2回以上deferred/prを経て再発';
      if (dryRun) plan(anomaly, 'escalate', reason);
      else {
        fileDecision(`何が起きた: ${anomaly.label} — ${anomaly.message}\n何を試した: 過去7日に自動修理または持ち越しを2回以上実施\n判断してほしい1点: 手動対応を優先するか。`);
        result.escalated.push(await record(anomaly, 'escalated', { reason }));
      }
      continue;
    }
    // Codex が保留(上限・無人割当)で返した項目は、retryAt まで再試行しない。失敗でも deferred(持ち越し)にも数えない。
    const quotaWait = history.findLast?.((row) => row.outcome === 'quota_deferred') || [...history].reverse().find((row) => row.outcome === 'quota_deferred');
    if (quotaWait && Number(quotaWait.retryAt) > now.getTime()) {
      const reason = `Codex保留中(${quotaWait.reason}): ${new Date(Number(quotaWait.retryAt)).toISOString()} 以降に再試行`;
      if (dryRun) plan(anomaly, 'deferred', reason); else result.deferred.push({ fingerprint, label: anomaly.label, outcome: 'quota_deferred', reason });
      continue;
    }
    const overCount = codexCount >= maxCodex;
    const overTime = remainingMs() < 5 * 60000;
    if (overCount || overTime) {
      const reason = overCount ? '1回3件の修理上限に到達' : `${maxMinutes}分の全体予算: 残り5分未満`;
      if (dryRun) plan(anomaly, 'deferred', reason);
      else result.budgetSkipped.push(await record(anomaly, 'deferred', { reason }));
      continue;
    }
    if (dryRun) { codexCount += 1; plan(anomaly, 'codex'); continue; }
    {
      codexCount += 1;
      const slug = `${slugify(anomaly.expectation?.tool || anomaly.label)}-${fingerprint.slice(0, 6)}`;
      const branch = `autofix/${ymd(now)}-${slug}`;
      const worktree = path.join(home, '.claude', 'remediate-worktrees', `${slug}-${ymd(now)}`);
      const promptFile = path.join(os.tmpdir(), `nightly-remediate-${process.pid}-${fingerprint}.txt`);
      const prompt = redactAll(`夜間ジョブ異常を修復してください。\nlabel: ${anomaly.label}\nmessage: ${anomaly.message}\ntool: ${anomaly.expectation?.tool || '要調査'}\nredacted log tail:\n${anomaly.logTail}\n\n真因を特定し最小差分で直す。回帰テストを tools/*.test.mjs に追加。node --test tools/*.test.mjs tools/lib/*.test.mjs が全緑になること。コミットメッセージは fix(${slug}): … 。push はしない。`);
      fs.mkdirSync(path.dirname(worktree), { recursive: true }); fs.writeFileSync(promptFile, prompt, 'utf8');
      let laneReason = '';
      let deferredInfo = null;
      try {
        const added = run('git', ['worktree', 'add', worktree, '-b', branch, 'origin/main'], { cwd: repo });
        if (added.status !== 0) throw new Error(added.stderr || 'worktree add failed');
        const timeout = laneTimeout();
        const codex = run(process.execPath, [path.join(repo, 'tools', 'codex-do.mjs'), '--prompt-file', promptFile, '--cwd', worktree, '--timeout', String(timeout / 1000), '--origin', 'unattended', '--kind', 'implement'], { cwd: repo, timeout, env: { ...process.env, ORGIAST_CALLER: 'nightly-health-remediate.mjs' } });
        let coded = codex;
        // 終了コード75は保留(上限中/無人割当超過)。失敗ではないので、retryAt を控えて cheap-code へ回す。
        const deferred = parseDeferred(codex.status, codex.stdout);
        if (deferred) { deferredInfo = deferred; console.error(`[nightly-health-remediate] codex 保留(${deferred.reason}): ${new Date(deferred.retryAt).toISOString()} 以降`); }
        if (codex.status !== 0) coded = run(process.execPath, [path.join(repo, 'tools', 'cheap-code.mjs'), '--provider', 'auto', '--prompt-file', promptFile, '--cwd', worktree], { cwd: repo, timeout: laneTimeout() });
        if (coded.status !== 0) throw new Error(`修理レーン失敗 codex exit ${codex.status}: ${redactAll(codex.stderr).slice(-200)} / cheap-code exit ${coded.status}: ${redactAll(coded.stderr).slice(-200)}`);
        const testTimeout = laneTimeout();
        const tested = run(process.execPath, ['--test', 'tools/*.test.mjs', 'tools/lib/*.test.mjs'], { cwd: worktree, timeout: Math.min(20 * 60000, testTimeout) });
        if (tested.status !== 0) throw new Error(`回帰テスト失敗: ${tested.stderr.slice(0, 300)}`);
        const bodyFile = path.join(os.tmpdir(), `nightly-remediate-pr-${process.pid}.txt`);
        fs.writeFileSync(bodyFile, redactAll(`fingerprint: ${fingerprint}\n\n異常: ${anomaly.label}: ${anomaly.message}\n\n変更点: Codexによる最小修復\n検証: 全テスト成功\n`), 'utf8');
        const published = publishSeatPr({ cwd: worktree, home, branch, title: `fix(${slug}): ${anomaly.label} を自動修復`, bodyFile,
          run: (file, args, options) => {
            const value = run(file, args, { cwd: worktree, timeout: 120000, ...options });
            if (value.error || value.status !== 0) throw new Error(`${file} ${args[0]} failed`);
            return String(value.stdout || '').trim();
          } });
        if (published) { result.prs.push(await record(anomaly, 'pr', { prUrl: published.url })); handled = true; continue; }
        const pushed = run('git', ['push', '-u', 'origin', branch], { cwd: worktree, timeout: 120000 }); if (pushed.status !== 0) throw new Error(pushed.stderr);
        const pr = run('gh', ['pr', 'create', '--title', `fix(${slug}): ${anomaly.label} を自動修復`, '--body-file', bodyFile], { cwd: worktree });
        if (pr.status !== 0) throw new Error(pr.stderr); const prUrl = pr.stdout.trim();
        result.prs.push(await record(anomaly, 'pr', { prUrl })); handled = true;
      } catch (error) { laneReason = redactAll(error.message || error); }
      finally { run('git', ['worktree', 'remove', '--force', worktree], { cwd: repo }); try { fs.unlinkSync(promptFile); } catch {} }
      if (handled) continue;
      if (laneReason === 'remediation-budget-deferred') {
        await defer(anomaly, '残り予算不足のため次回へ持ち越し');
        continue;
      }
      if (deferredInfo) {
        result.deferred.push(await record(anomaly, 'quota_deferred', { reason: deferredInfo.reason, retryAt: deferredInfo.retryAt }));
        continue;
      }
      anomaly.laneReason = laneReason;
    }
    const reason = anomaly.laneReason || 'Codexとcheap-codeの修理レーンが失敗';
    fileDecision(`何が起きた: ${anomaly.label} — ${anomaly.message}\n何を試した: Playbookと自動修理レーン（${reason}）\n判断してほしい1点: 自動修理を待たず手動対応を優先するか。`);
    result.escalated.push(await record(anomaly, 'escalated', { reason }));
  }
  if (!dryRun && (result.fixed.length || result.prs.length || result.escalated.length || result.suppressed.length)) {
    const lines = [`🛠 夜間ジョブ異常の自動修復（${now.toISOString().slice(0, 10)}）`, `直った: ${result.fixed.length}件 — ${result.fixed.map((x) => `${x.label}（${x.playbook}）`).join('、') || 'なし'}`, `PR作成: ${result.prs.length}件 — ${result.prs.map((x) => `${x.label} → ${x.prUrl}`).join('、') || 'なし'}`, `次回へ持ち越し: ${result.deferred.length}件`, `人の判断待ち: ${result.escalated.length}件 — ${result.escalated.map((x) => `${x.label}: ${x.reason}`).join('、') || 'なし'}`, `誤検知として除外: ${result.suppressed.length}件`, '台帳: ~/.claude/logs/nightly-health-remediate.log'];
    const text = lines.join('\n'), hash = crypto.createHash('sha256').update(text).digest('hex');
    const stateFile = path.join(home, '.claude', '.nightly-health-remediate-state.json'), state = readJson(stateFile, {});
    if (!(state.hash === hash && now - new Date(state.sentAt) < DAY)) { await notify(text, { home }); fs.writeFileSync(stateFile, JSON.stringify({ hash, sentAt: now.toISOString() })); }
  }
  if (json) console.log(JSON.stringify(result, null, 2));
  else {
    let summary = `fixed=${result.fixed.length} pr=${result.prs.length} deferred=${result.deferred.length} escalated=${result.escalated.length} suppressed=${result.suppressed.length}`;
    if (result.budgetSkipped.length) summary += ` budget_skipped=${result.budgetSkipped.length}`;
    console.log(summary);
  }
  return result;
}

if (isEntry(import.meta.url)) runRemediation({ dryRun: process.argv.includes('--dry-run'), json: process.argv.includes('--json'), noWait: process.argv.includes('--no-wait') }).then((r) => { process.exitCode = r.exitCode; }).catch((e) => { console.error(redactAll(e.stack || e)); process.exitCode = 1; });
