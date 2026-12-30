#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { isEntry } from './is-entry.mjs';
import { dialogMetrics, readJson, writeJson } from './lib/stuck-dialog-state.mjs';
import { listScheduledTasks } from './lib/scheduled-task.mjs';
import { expectationLog, expectationSuccess, logIsStale } from './lib/health-signals.mjs';
import { sessionEvidence, resumeEvidence } from './lib/stall-session-evidence.mjs';
import { resolveFleetLabel } from './lib/fleet-label.mjs';
import { providerCooldownMs } from './codex-cooldown.mjs';
import { detectFailedJob } from './stall-sweeper.mjs';

const row = (kind, symptom, evidence, cause, nextAction, extra = {}) => ({ kind, symptom, evidence, cause, nextAction, ...extra });
export function probePort({ host = '127.0.0.1', port }) {
  if (!['127.0.0.1','::1','localhost'].includes(host) || !Number.isInteger(port) || port < 1 || port > 65535) return Promise.reject(new Error('ローカルサーバー設定の host/port が不正'));
  return new Promise(resolve => {
    const socket = net.createConnection({ host, port });
    const finish = error => { socket.destroy(); resolve({ listening: !error, error }); };
    socket.setTimeout(500, () => finish('ETIMEDOUT'));
    socket.once('connect', () => finish(null)); socket.once('error', e => finish(e.code));
  });
}
function jsonLines(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file,'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}
function expectationTask(exp) {
  if (exp.task) return exp.task;
  // Registration scripts consistently name log-backed jobs Orgiast + the
  // kebab-case log basename in PascalCase (for example fleet-agent.log).
  if (!exp.log?.endsWith('.log')) return null;
  return `Orgiast${exp.log.slice(0, -4).split('-').filter(Boolean).map(part => part[0].toUpperCase() + part.slice(1)).join('')}`;
}
export async function scan({ home = process.env.ORGIAST_HOME || process.env.USERPROFILE || os.homedir(), now = Date.now(), platform = process.platform,
  expectations = readJson(new URL('./nightly-health-expectations.json',import.meta.url), []), taskQuery = listScheduledTasks, probe = probePort,
  label = resolveFleetLabel(home), save = false, repoSyncStuckHours = 6 } = {}) {
  now = Number(now);
  const rows = [], observations = [], sources = [], dir = path.join(home,'.claude');
  let scheduledTasks = null;
  const source = async (name, fn) => {
    try { await fn(); sources.push({ name, ok: true }); }
    catch(e) { rows.push(row('scan_error','診断できない項目',`${name}: ${e.message}`,'設定破損・権限不足・照会失敗','nightly-health-remediate で照会失敗を調査')); sources.push({name,ok:false}); }
  };
  await source('stuck-dialog', () => {
    if (platform !== 'win32') return;
    const metrics = dialogMetrics(home,now);
    const expectation = expectations.find(e => e.task === 'OrgiastStuckDialogWatch');
    if (metrics.stuckDialogs24h > 0) rows.push(row('stuck_dialog','操作を止める画面',`24時間=${metrics.stuckDialogs24h}件; ${path.join(dir,'logs','stuck-dialog')}`,'拡張子なし起動・クラッシュ。直前候補は因果関係未確定','監視が終了を試行。nightly-health-remediate で証拠から起動元を修復',{expectation}));
    if (!metrics.stuckDialogWatcherOk) rows.push(row('watcher_dead','画面監視が停止・異常',`heartbeat=${metrics.stuckDialogWatcherAt || '未作成'}`,'未登録・無効化・照会/終了失敗','監視タスクを再登録・開始して heartbeat を確認',{expectation}));
  });
  await source('scheduled-tasks', async () => {
    if (platform !== 'win32') return;
    const tasks = (await taskQuery()).filter(t => /(?:^|\\)Orgiast/.test(t.taskName));
    scheduledTasks = tasks;
    for (const failure of detectFailedJob(tasks, now)) rows.push(row('task_failed',failure.title,`${failure.reason}; ${failure.eventTime}; ${failure.location}`,'前回実行が異常終了','nightly-health-remediate でログと終了コードを調査',{expectation: expectations.find(e => failure.taskName.endsWith(e.task || '\0'))}));
    for (const t of tasks) {
      const exp = expectations.find(e => t.taskName.endsWith(e.task || '\0'));
      if (exp && (exp.ignore === true || (exp.fleetLabel && exp.fleetLabel !== label) || (exp.platform && exp.platform !== platform))) {
        observations.push(row('task_skipped','この席の担当ではないため無効（設計どおり）',`${t.taskName}: state=${t.state}; fleetLabel=${exp.fleetLabel ?? 'なし'}, label=${label}`,'fleetLabel 不一致のため無効化','設計どおり無効なので対応不要'));
        continue;
      }
      const cycle = t.cycleMinutes || (exp?.maxAgeHours ? exp.maxAgeHours*60 : null);
      const futureFirst = t.neverRun && Date.parse(t.nextRunTime) > now;
      const overdueNext = Date.parse(t.nextRunTime) > Date.UTC(2000,0,1) && now - Date.parse(t.nextRunTime) > 600000;
      const windowed = Number.isFinite(t.windowMinutes) && t.windowMinutes > 0 && t.windowMinutes < 1440;
      const nextScheduledAhead = Number.isFinite(Date.parse(t.nextRunTime)) && Date.parse(t.nextRunTime) > Date.UTC(2000,0,1) && Date.parse(t.nextRunTime) > now;
      const staleLast = Boolean(cycle) && now - Date.parse(t.t) > cycle * 60000 * 2 && !(windowed && nextScheduledAhead);
      if (!futureFirst && !t.running && (t.state === 'Disabled' || overdueNext || (t.neverRun && cycle) || staleLast)) rows.push(row('task_missed','定期タスクが未実行',`${t.taskName}: state=${t.state}, last=${t.t}, next=${t.nextRunTime}, cycle=${cycle ?? '不明'}分`,'無効化・スリープ・起動拒否','nightly-health-remediate で登録と稼働条件を確認',{expectation:exp}));
    }
  });
  await source('repo-sync', () => {
    const logsDir = path.join(dir,'logs');
    if (!fs.existsSync(logsDir)) return;
    const recentDates = new Set();
    const date = new Date(now);
    for (let daysAgo = 0; daysAgo < 3; daysAgo++) {
      const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysAgo);
      recentDates.add(`${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`);
    }
    const entries = [];
    for (const file of fs.readdirSync(logsDir)) {
      const match = file.match(/^nightly-bootstrap-(\d{4}-\d{2}-\d{2})(?:\.\d+)?\.log$/);
      if (!match || !recentDates.has(match[1])) continue;
      const logPath = path.join(logsDir,file);
      for (const line of fs.readFileSync(logPath,'utf8').split(/\r?\n/)) {
        const parsed = line.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) \/ リポ同期 \/ (.+)$/);
        if (!parsed) continue;
        const [,year,month,day,hour,minute,second,result] = parsed;
        entries.push({ at: new Date(+year,+month-1,+day,+hour,+minute,+second).getTime(), stamp: `${year}-${month}-${day} ${hour}:${minute}:${second}`, result, logPath });
      }
    }
    entries.sort((a,b) => a.at-b.at);
    const lastOk = entries.filter(entry => entry.result.startsWith('ok:')).at(-1);
    const failures = entries.filter(entry => entry.at > (lastOk?.at ?? -Infinity) && /^(?:skip:dirty|ng:HEAD)/.test(entry.result));
    const stopped = failures[0];
    if (!stopped || now-stopped.at < repoSyncStuckHours*3600000) return;
    const latest = failures.at(-1);
    rows.push(row('repo_sync_stuck','nightly-repo の main 同期が止まっている',`${stopped.logPath}: 最後のok=${lastOk?.stamp || '未確認'}; 停止開始=${stopped.stamp}; 該当行=${failures.length}; 最新=${latest.result}`,'未コミット変更で rescue ブランチに張り付き・HEAD 不一致','rescue ブランチへ退避済みか確認し、作業ツリーを origin/main に戻す（削除せず退避）',
      { lastSynced: lastOk?.result.match(/^ok:origin\/main ([0-9a-f]+)/)?.[1] }));
  });
  for (const exp of expectations.filter(e => !e.ignore && (!e.fleetLabel || e.fleetLabel === label) && (!e.platform || e.platform === platform))) {
    await source(`log:${exp.label}`, () => {
      const log = expectationLog(home,exp);
      const task = expectationTask(exp);
      if (!log && task && scheduledTasks && !scheduledTasks.some(t => t.taskName.endsWith(task))) return;
      const success = expectationSuccess(home, exp), stamp = Date.parse(success?.at);
      const stateFresh = Number.isFinite(stamp) && stamp <= now && !logIsStale(stamp, exp.maxAgeHours, now);
      if ((!log || logIsStale(log.mtimeMs,exp.maxAgeHours,now)) && !stateFresh) rows.push(row('log_stale',`${exp.label}の稼働確認が古い`,`${log?.file || exp.log || exp.pattern}: 更新=${log ? new Date(log.mtimeMs).toISOString() : '未作成'}; 成功state=${success?.at || '未確認'}; 期待=${exp.maxAgeHours}時間以内`,'ログと成功stateの両方が古い・未確認','nightly-health の既存ログ修復経路で確認',{expectation:exp}));
    });
  }
  await source('heartbeats', () => {
    const root=path.join(dir,'heartbeat');
    for (const file of fs.existsSync(root) ? fs.readdirSync(root).filter(f=>f.endsWith('.json')) : []) {
      if (file === 'stuck-dialog-watch.json') continue;
      const hb=readJson(path.join(root,file));
      const stamp=hb.finishedAt || hb.startedAt;
      if (hb.cycleMinutes > 0 && (!Number.isFinite(Date.parse(stamp)) || now-Date.parse(stamp)>hb.cycleMinutes*120000 || hb.ok===false)) rows.push(row('heartbeat_stale',`${hb.job || file}の生存報告停止`,`${file}: ${stamp || '日時なし'}; ok=${hb.ok}; 周期=${hb.cycleMinutes}分`,'処理停止・前回失敗','nightly-health-remediate でジョブを調査'));
    }
  });
  await source('local-servers', async () => {
    const config=readJson(path.join(dir,'stall-scan-servers.json'),readJson(new URL('./stall-scan-servers.json',import.meta.url)));
    for (const server of config.servers.filter(s=>!s.fleetLabel || s.fleetLabel===label)) {
      const result=await probe(server);
      if (!result.listening) rows.push(row('server_down',`${server.name}へ接続できない`,`${server.host || '127.0.0.1'}:${server.port} ${result.error}`,'サーバー停止・ポート設定違い',server.repairHint || 'nightly-health-remediate で起動設定とログを調査'));
    }
  });
  await source('provider-cooldowns', () => {
    const file = path.join(dir,'provider-cooldown.json');
    for (const [provider, state] of Object.entries(readJson(file))) {
      if (providerCooldownMs(provider, now, file) <= 0) continue;
      observations.push(row('cooldown',`${provider}の利用待ち`,`${file}: until=${new Date(Number(state.until)).toISOString()}; reason=${state.reason || 'limit'}`,'利用制限（故障とは別）','既存 executor-gate が期限まで保留し、利用可能な別レーンへ回す',{remediate:false}));
    }
  });
  await source('stalled-sessions', async () => {
    const ledger=readJson(path.join(dir,'stalled-session-resume.json'));
    const closed=readJson(path.join(dir,'session-closed-ledger.json'),{sessions:{}});
    const candidates = Object.entries(ledger.sessions || {}).filter(([id,s]) => !closed.sessions?.[id] && (s.noProgress>0 || s.attempts?.at(-1)?.outcome==='error'));
    const transcripts = await sessionEvidence(home, candidates.map(([id]) => id));
    for (const [id,s] of candidates) {
      const evidence = resumeEvidence(s, transcripts.get(id));
      (evidence.stalled ? rows : observations).push(row(evidence.kind,evidence.stalled ? '再開しても進まない会話' : '再開履歴の照合',`session=${id}; noProgress=${s.noProgress}; ${evidence.reason}; last=${JSON.stringify(s.attempts?.at(-1) || {})}`,'再開履歴と現在の会話を照合','履歴だけで現在の停滞・完了を断定しない',{remediate:evidence.stalled}));
    }
    const file=path.join(dir,'stall-sweeper-log.jsonl'), latest=new Map();
    for (const s of jsonLines(file)) latest.set(s.id,s);
    for (const s of latest.values()) if (s.kind==='stalled_session' && !closed.sessions?.[s.id] && (s.result==='失敗' || (s.result==='実行中' && now-Date.parse(s.t)>3600000))) rows.push(row('session_stalled','停滞会話の処理が未完了',`${file}: ${s.id} ${s.t} ${s.result} ${s.error || ''}`,'再開失敗・処理中断','stall-sweeper が次回の巡回で再確認'));
  });
  const result={ at:new Date(now).toISOString(), rows, observations, sources };
  if(save) writeJson(path.join(dir,'stall-scan.json'),result);
  return result;
}
export function asAnomalies(result) {
  return result.rows.filter(r=>r.remediate!==false && r.kind!=='log_stale').map(r=>({type:r.kind,label:r.symptom,message:`${r.evidence} / 原因候補: ${r.cause} / 次: ${r.nextAction}`,expectation:r.expectation || null}));
}
export function sessionSummary(home, now=Date.now()) {
  try {
    const cached=readJson(path.join(home,'.claude','stall-scan.json'));
    if (!cached.rows?.length && !cached.observations?.length) return '';
    const age=now-Date.parse(cached.at);
    const rows = (cached.rows || []).filter(r => r.remediate !== false);
    return `停滞診断${age>30*3600000?'（古い結果・再確認が必要）':''}: ${rows.length}件 / ${rows.slice(0,3).map(r=>r.symptom).join('、')}。参考情報=${(cached.observations?.length || 0) + (cached.rows?.length || 0) - rows.length}件。node tools/stall-scan.mjs で根拠を確認。`;
  } catch { return '停滞診断: 保存結果を読めません。node tools/stall-scan.mjs で再確認。'; }
}
export function formatTable(result) {
  const cell=s=>String(s).replace(/[\r\n|]/g,' ');
  return ['| 症状 | 根拠(実データ) | 原因候補 | 自動で次にやること |','| --- | --- | --- | --- |',...[...result.rows, ...(result.observations || []).map(r => ({...r, symptom:`参考（停滞件数外）: ${r.symptom}`}))].map(r=>`| ${[r.symptom,r.evidence,r.cause,r.nextAction].map(cell).join(' | ')} |`)].join('\n');
}
if(isEntry(import.meta.url)) scan({save:true}).then(r=>console.log(process.argv.includes('--json')?JSON.stringify(r,null,2):formatTable(r))).catch(e=>{console.error(e.message);process.exitCode=1;});
