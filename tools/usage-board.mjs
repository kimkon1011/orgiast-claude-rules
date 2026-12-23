#!/usr/bin/env node
// usage-board.mjs — 使用量ボード。各PCの使用量を複数の道から読み、判定して出力する。

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { parseArgs } from 'node:util';
import {
  parseUsageMd,
  readPathA, readPathB, readPathC, readLocal,
  judge, invariantCheck, loadDedupState, saveDedupState, deduplicateAction,
  formatBoardMd, formatBoardJson, writeAtomic, discoverDriveDesktopDir,
  todayJst, isoToJstHm,
} from './lib/usage-board-core.mjs';

const CONFIG_PATH = new URL('../config/usage-board.json', import.meta.url);
const HOME = os.homedir();
const REPORTS_DIR = path.join(HOME, 'gb-reports');
const BOARD_MD = path.join(REPORTS_DIR, 'usage-board.md');
const BOARD_JSON = path.join(REPORTS_DIR, 'usage-board.json');

async function main() {
  // 引数解析
  const args = parseArgs({
    options: {
      actions: { type: 'boolean', default: false },
      'no-actions': { type: 'boolean', default: false },
      summary: { type: 'string' },
      'this-pc': { type: 'string', default: '011' },
    },
    allowPositionals: false,
  });

  const doActions = args.values.actions && !args.values['no-actions'];
  const thisPc = args.values['this-pc'];

  // config 読み込み
  let config;
  try {
    config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch (e) {
    console.error(`設定ファイルの読み込みに失敗: ${e.message}`);
    process.exit(1);
  }
  config.thisPc = thisPc;

  const pcs = config.pcs || [];
  const now = Date.now();

  // 全PC読み取り
  const { dataByPc, pathResults } = await readAllPcs(config, { home: HOME, now });

  // 自動アクションの重複抑止状態
  const dedupState = doActions ? loadDedupState({ home: HOME }) : { actions: [] };

  // 各PCの判定
  const rows = [];
  for (const pc of pcs) {
    const data = dataByPc[pc];
    const row = judge(pc, data, data?.partnerData, pathResults, { home: HOME, now, accounts: config.accounts || {} });

    // 自動アクション
    if (doActions) {
      if (!dedupState.stallSince) dedupState.stallSince = {};
      if (row.status === '復旧中' && row.cause.includes('停止疑い')) dedupState.stallSince[pc] ??= now;
      else delete dedupState.stallSince[pc];
    }
    if (doActions && row.status === '復旧中') {
      // fleet-mail アクション
      if (row.action.includes('fleet-mail')) {
        if (deduplicateAction(pc, 'fleet-mail', dedupState, { now })) {
          await sendFleetMail(pc, row, config);
        }
      }
      // kim-inbox アクション（停止継続2時間以上）
      if (dedupState.stallSince[pc] && (now - dedupState.stallSince[pc]) >= 2 * 60 * 60 * 1000) {
        if (deduplicateAction(pc, 'kim-inbox', dedupState, { now })) {
          await sendKimInbox(pc, row);
        }
      }
    }

    rows.push(row);
  }

  // 不変条件チェック
  try {
    invariantCheck(rows);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }

  // 出力
  const generatedAt = new Date().toISOString();
  const md = formatBoardMd(generatedAt, pathResults, rows);
  const json = formatBoardJson(generatedAt, pathResults, rows);

  // usage-board.md
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  writeAtomic(BOARD_MD, md);

  // usage-board.json
  writeAtomic(BOARD_JSON, JSON.stringify(json, null, 2));

  // 道Bの同期フォルダへ
  const syncDir = discoverDriveDesktopDir({ home: HOME });
  if (syncDir) {
    const syncFile = path.join(syncDir, 'usage-board.md');
    writeAtomic(syncFile, md);
  }

  // 道C（GitHub fleet-heartbeat）にも1行 JSON で残す。ふわは Drive が読めなくてもここを読める
  try {
    const { publishFleetHeartbeatRows } = await import('./lib/stalled-session-hourly.mjs');
    publishFleetHeartbeatRows({ home: HOME, repo: path.resolve(import.meta.dirname, '..'), relative: `usage-board/${thisPc}.jsonl`, rows: [JSON.stringify(json)], keep: 150 });
  } catch (e) {
    console.error(`道C への書き出し失敗: ${String(e?.message || e).slice(0, 120)}`);
  }

  // --summary
  if (args.values.summary) {
    const summaryFile = path.resolve(args.values.summary);
    const section = `## 使用量ボード（${new Date(Date.now() + 9 * 60 * 60_000).toISOString().replace('T', ' ').slice(0, 16)} JST）\n\n${md.split('## 使用量一覧')[1] || md}\n\n`;
    fs.appendFileSync(summaryFile, section, 'utf8');
  }

  // 重複抑止状態を保存
  if (doActions) {
    saveDedupState(dedupState, { home: HOME });
  }

  // 標準出力
  console.log(md);
  console.log(`\n--- JSON ---\n${JSON.stringify(json, null, 2)}`);
}

async function sendFleetMail(pc, row, config) {
  try {
    const { execFileSync } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const os = await import('node:os');
    const fs = await import('node:fs');
    const path = await import('node:path');

    const label = (config.fleetMailTo && config.fleetMailTo[pc]) || pc;
    const body = `【使用量ボード・自動依頼】${pc} の使用量が取れていません。\n原因: ${row.cause}\nお願い: 次の2つを実行し、結果を返信してください。\n1. node ~/.claude/nightly-repo/tools/usage-beat.mjs --once --json\n2. powershell -NoProfile -ExecutionPolicy Bypass -File ~/.claude/nightly-repo/tools/register-usage-beat.ps1 -Ensure\n見込み: ${row.estimate}`;
    const tmpFile = path.join(os.tmpdir(), `fleet-mail-${pc}-${Date.now()}.txt`);
    fs.writeFileSync(tmpFile, body, 'utf8');

    const args = [fileURLToPath(new URL('./fleet-mail.mjs', import.meta.url)), '--send', '--to', label, '--kind', 'note', '--why', `使用量ボード: ${pc} の使用量取得の復旧依頼`, '--body-file', tmpFile];
    if (process.env.USAGE_BOARD_DRY_RUN === '1') {
      args.push('--dry-run');
    }
    execFileSync(process.execPath, args, { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
    console.error(`fleet-mail 送信成功: ${pc}`);
  } catch (e) {
    console.error(`fleet-mail 送信失敗(${pc}): ${e.message?.slice(0, 100)}`);
  }
}

async function sendKimInbox(pc, row) {
  try {
    const { execFileSync } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const os = await import('node:os');
    const fs = await import('node:fs');
    const path = await import('node:path');

    const body = `【使用量ボード】${pc} が2時間以上止まっています（${row.cause}）。\nお願い: ${pc} の電源・ネット接続・Claude Code のログインを見てください。\n戻れば10分以内に usage-board が自動で当日値に戻します。`;
    const tmpFile = path.join(os.tmpdir(), `kim-inbox-${pc}-${Date.now()}.txt`);
    fs.writeFileSync(tmpFile, body, 'utf8');

    const dryRun = process.env.USAGE_BOARD_DRY_RUN === '1';
    if (dryRun) {
      console.error(`dry-run kim-inbox: ${body.split('\n')[0]}`);
      return;
    }
    execFileSync(process.execPath, [fileURLToPath(new URL('./kim-inbox.mjs', import.meta.url)), '--add', 'ask', '--body-file', tmpFile, '--dedupe-key', `usage-board-stall-${pc}`, '--source', 'usage-board'], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
    console.error(`kim-inbox 送信成功: ${pc}`);
  } catch (e) {
    console.error(`kim-inbox 送信失敗(${pc}): ${e.message?.slice(0, 100)}`);
  }
}

async function readAllPcs(config, { home = HOME, now = Date.now() } = {}) {
  const alt = config.alt || {};
  const pcs = config.pcs || [];

  // 各道の実行
  const pathAPromise = readPathA(pcs, config, { home });
  const pathB = readPathB(pcs, { home });
  let pathC;
  try {
    pathC = await readPathC(pcs, { home, now });
  } catch (e) {
    pathC = { ok: false, reason: e.message?.slice(0, 100) || String(e), byPc: {} };
  }

  let pathA;
  try {
    pathA = await pathAPromise;
  } catch (e) {
    pathA = { ok: false, reason: e.message?.slice(0, 100) || String(e), byPc: {} };
  }

  const pathResults = { A: pathA, B: pathB, C: pathC };
  const dataByPc = {};

  // 日付抽出用小さな関数
  function extractDate(str) {
    if (!str) return null;
    if (/Td{2}:d{2}/.test(str) && !Number.isNaN(Date.parse(str))) return todayJstStr(Date.parse(str));
    const m = str.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
    if (!m) return null;
    return `${m[1]}-${m[2]}-${m[3]}`;
  }
  function todayJstStr(nowMs) {
    const d = new Date(nowMs + 9 * 60 * 60 * 1000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }
  const todayStr = todayJstStr(now);

  for (const pc of pcs) {
    const alts = alt[pc] || ['fleet-git'];
    const pcData = { pc, account: '' };

    // 道Cの心拍情報は常に読む
    const cResult = pathC.byPc?.[pc];
    if (cResult) {
      pcData.lastHeartbeatAt = cResult.at;

      // 道Cの usage-beats 末尾から lastBeatAt
      if (cResult.usageBeats?.length > 0) {
        const lastBeat = cResult.usageBeats.at(-1);
        if (lastBeat?.at) pcData.lastBeatAt = lastBeat.at;
        if (lastBeat?.account && !pcData.account) pcData.account = lastBeat.account;
        if (lastBeat?.usage?.result === 'failed') {
          pcData.usageApiFailed = lastBeat.usage.failReason || '不明';
          pcData.retryAfterUntil = lastBeat.usage.retryAfterUntil;
        }
      }

      // 道BのheartbeatJsonも候補
      const bBeat = pathB.byPc?.[pc]?.heartbeatJson;
      if (bBeat) {
        try {
          const parsed = JSON.parse(bBeat);
          if (parsed?.at) {
            const bTime = new Date(parsed.at).getTime();
            const cTime = pcData.lastBeatAt ? new Date(pcData.lastBeatAt).getTime() : 0;
            if (!pcData.lastBeatAt || bTime > cTime) {
              pcData.lastBeatAt = parsed.at;
            }
          }
        } catch (e) { /* ignore */ }
      }

      if (cResult.stalledLog?.length > 0) {
        const last = cResult.stalledLog.at(-1);
        if (last?.account && !pcData.account) pcData.account = last.account;
      }
    }

    for (const altStep of alts) {
      if (altStep === 'local' && String(pc) === String(config.thisPc)) {
        const local = readLocal(pc, { home });
        if (local.ok && local.text) {
          const parsed = parseUsageMd(local.text, pc);
          Object.assign(pcData, parsed);
          pcData.source = '手元';
          break;
        }
      }

      if (altStep === 'drive-api') {
        const result = pathA.byPc?.[pc];
        if (result?.usageMd) {
          const parsed = parseUsageMd(result.usageMd, pc);
          Object.assign(pcData, parsed);
          pcData.source = '道A (Drive API)';
          break;
        }
      }

      if (altStep === 'drive-desktop') {
        const result = pathB.byPc?.[pc];
        if (result?.usageMd) {
          const parsed = parseUsageMd(result.usageMd, pc);
          Object.assign(pcData, parsed);
          pcData.source = '道B (Drive for desktop)';
          break;
        }
      }

      if (altStep === 'fleet-git' || altStep === 'partner') {
        if (cResult) {
          if (cResult.usage && cResult.usage.sevenDay !== undefined) {
            pcData.heartbeatUsage = cResult.usage;
            pcData.source = '道C（心拍内の usage）';
            if (cResult.usage.takenAt) pcData.takenAt = cResult.usage.takenAt;
            if (cResult.usage.sevenDay !== undefined) pcData.weekPct = cResult.usage.sevenDay;
            if (cResult.usage.sevenDayResetsAt) pcData.weekResetAt = cResult.usage.sevenDayResetsAt;
          }

          if (cResult.usageBeats?.length > 0) {
            const lastBeat = cResult.usageBeats.at(-1);
            if (lastBeat?.usage) {
              if (!pcData.heartbeatUsage) pcData.heartbeatUsage = {};
              if (lastBeat.usage.weekPct !== undefined) pcData.heartbeatUsage.sevenDay = lastBeat.usage.weekPct;
              if (lastBeat.usage.weekResetAt) pcData.heartbeatUsage.sevenDayResetsAt = lastBeat.usage.weekResetAt;
              if (lastBeat.usage.valueTakenAt) pcData.heartbeatUsage.takenAt = lastBeat.usage.valueTakenAt;
              pcData.source = '道C（usage-beats）';
            }
          }
        }

        if (altStep === 'partner' && pcData.partner) break;
        break;
      }
    }

    // 10分心拍だけの台も週間値として扱う（相方候補・当日判定に使う）
    if (pcData.weekPct === undefined && pcData.heartbeatUsage?.sevenDay !== undefined) {
      pcData.weekPct = pcData.heartbeatUsage.sevenDay;
      pcData.weekResetAt = pcData.heartbeatUsage.sevenDayResetsAt;
      pcData.takenAt = pcData.heartbeatUsage.takenAt;
    }

    // 設定の account を正本にし、usage-<PC>.md の取得時刻・失敗理由・最後のリセット時刻を拾う
    normalizePcData(pcData, { pathB, pathA, accounts: config.accounts || {}, parseUsageMd, now });

    dataByPc[pc] = pcData;
  }

  // 相方データの埋め込み（仕様3）
  for (const [pc, pcData] of Object.entries(dataByPc)) {
    pcData.partnerData = undefined;
    if (!pcData.account) continue;

    const candidates = Object.values(dataByPc).filter(c => c.pc !== pc && c.account === pcData.account);
    if (candidates.length === 0) continue;

    // 当日の週間値を持つものを優先
    const todayCandidates = candidates.filter(c => {
      const d = c.weekPct !== undefined ? (c.takenAt || c.heartbeatUsage?.takenAt) : null;
      return d && extractDate(d) === todayStr;
    });

    pcData.partnerData = (todayCandidates.length > 0 ? todayCandidates : candidates)[0];
  }

  return { dataByPc, pathResults };
}

function normalizePcData(pcData, { pathB, pathA, accounts, parseUsageMd, now }) {
  // 1. accounts による上書き
  const account = accounts[pcData.pc];
  if (typeof account === 'string') {
    pcData.account = account;
  }

  // 2. 無効値の削除
  if (pcData.weekResetAt === '未取得' || (typeof pcData.weekResetAt === 'string' && !/\d/.test(pcData.weekResetAt))) {
    delete pcData.weekResetAt;
  }
  if (typeof pcData.weekPct !== 'number') {
    delete pcData.weekPct;
  }
  if (pcData.weekPct === undefined) {
    delete pcData.takenAt;
  }

  // usage-<PC>.md 本文の取得
  const usageMd = pathB?.byPc?.[pcData.pc]?.usageMd ?? pathA?.byPc?.[pcData.pc]?.usageMd ?? null;

  if (usageMd !== null) {
    // JST→ISO 変換関数
    const jstToIso = (str) => {
      const m = str.match(
        /^(\d{4})[-\/](\d{2})[-\/](\d{2})\s(\d{2}):(\d{2})(?::(\d{2}))?\s(?:JST)?/
      );
      if (!m) return null;
      const [, y, mo, d, h, mi, s] = m;
      const jsDate = new Date(
        Date.UTC(+y, +mo - 1, +d, +h - 9, +mi, s ? +s : 0)
      );
      if (isNaN(jsDate.getTime())) return null;
      return jsDate.toISOString();
    };

    // 3a. 「- 取得時刻: ...」を探して lastBeatAt を更新
    const takenMatch = usageMd.match(/-\s*取得時刻\s*:\s*(.+)/);
    if (takenMatch) {
      const iso = jstToIso(takenMatch[1].trim());
      if (iso && (!pcData.lastBeatAt || iso > pcData.lastBeatAt)) {
        pcData.lastBeatAt = iso;
      }
    }

    // 3b. 「- 理由: ...」に 429/失敗/未取得 が含まれ weekPct が無ければ usageApiFailed に書き込み
    if (pcData.weekPct === undefined) {
      const reasonMatch = usageMd.match(/-\s*理由\s*:\s*(.+)/);
      if (reasonMatch) {
        const reason = reasonMatch[1].trim();
        if (/429|失敗|未取得/.test(reason)) {
          pcData.usageApiFailed = reason.slice(0, 80);
        }
      }
    }

    // 3c. parseUsageMd の結果から lastKnownResetAt を取得
    const parsed = parseUsageMd(usageMd, pcData.pc);
    if (parsed && typeof parsed.weekResetAt === 'string' && /\d/.test(parsed.weekResetAt)) {
      // 過去のリセット時刻は前の週の情報なので、枠の食い違い判定に使わない
      const resetIso = jstToIso(parsed.weekResetAt);
      if (resetIso && Date.parse(resetIso) > now) pcData.lastKnownResetAt = parsed.weekResetAt;
    }
  }

  return pcData;
}

main().catch(e => {
  console.error(e.message || String(e));
  process.exit(1);
});
