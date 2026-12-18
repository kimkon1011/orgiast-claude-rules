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
    const row = judge(pc, data, data?.partnerData, pathResults, { home: HOME, now });

    // 自動アクション
    if (doActions && row.status !== '当日値' && row.estimate !== '復旧を待機中') {
      // fleet-mail アクション
      if (row.action.includes('fleet-mail')) {
        if (deduplicateAction(pc, 'fleet-mail', dedupState, { now })) {
          await sendFleetMail(pc, row);
        }
      }
      // kim-inbox アクション
      if (row.action.includes('kim-inbox')) {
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

async function sendFleetMail(pc, row) {
  // fleet-mail の呼び出し（非同期・失敗は無視）
  try {
    const { spawn } = await import('node:child_process');
    const script = new URL('./fleet-mail.mjs', import.meta.url);
    // 優先: usage-beat の実行を依頼
    const body = `【使用量ボード自動通知】PC ${pc} の使用量が取得できません。
原因: ${row.cause}
アクション: node ~/.claude/nightly-repo/tools/usage-beat.mjs --once を実行し、register-usage-beat.ps1 -Ensure でタスクを登録してください。

詳細: ${row.action}
見込み: ${row.estimate}`;

    spawn(process.execPath, [script.pathname, '--to', pc, '--subject', `使用量ボード: PC${pc} の使用量取得`, '--body', body], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 30_000,
    });
  } catch (e) {
    console.error(`fleet-mail 送信失敗: ${e.message?.slice(0, 100)}`);
  }
}

async function sendKimInbox(pc, row) {
  try {
    const { spawn } = await import('node:child_process');
    const script = new URL('./kim-inbox.mjs', import.meta.url);
    const body = `【使用量ボード・人の確認待ち】
PC ${pc} の電源・ネットワーク・Claude Code ログインを確認してください。
原因: ${row.cause}
対応手順:
1. PC が起動しているか確認
2. ネットワーク接続を確認
3. node ~/.claude/nightly-repo/tools/usage-beat.mjs --once を実行
4. powershell.exe -File ~/.claude/nightly-repo/tools/register-usage-beat.ps1 -Ensure
5. node ~/.claude/nightly-repo/tools/register-usage-board.ps1 -Ensure`;

    spawn(process.execPath, [script.pathname, '--add', body], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 30_000,
    });
  } catch (e) {
    console.error(`kim-inbox 送信失敗: ${e.message?.slice(0, 100)}`);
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

  for (const pc of pcs) {
    const alts = alt[pc] || ['fleet-git'];
    const pcData = { pc, account: '' };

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
        const result = pathC.byPc?.[pc];
        if (result) {
          pcData.lastHeartbeatAt = result.at;

          if (result.usage && result.usage.sevenDay !== undefined) {
            pcData.heartbeatUsage = result.usage;
            pcData.source = '道C（心拍内の usage）';
            // 値としてコピー
            if (result.usage.takenAt) pcData.takenAt = result.usage.takenAt;
            if (result.usage.sevenDay !== undefined) pcData.weekPct = result.usage.sevenDay;
            if (result.usage.sevenDayResetsAt) pcData.weekResetAt = result.usage.sevenDayResetsAt;
          }

          if (result.usageBeats?.length > 0) {
            const lastBeat = result.usageBeats.at(-1);
            if (lastBeat?.usage) {
              if (!pcData.heartbeatUsage) pcData.heartbeatUsage = {};
              if (lastBeat.usage.weekPct !== undefined) pcData.heartbeatUsage.sevenDay = lastBeat.usage.weekPct;
              if (lastBeat.usage.weekResetAt) pcData.heartbeatUsage.sevenDayResetsAt = lastBeat.usage.weekResetAt;
              if (lastBeat.usage.valueTakenAt) pcData.heartbeatUsage.takenAt = lastBeat.usage.valueTakenAt;
              pcData.source = '道C（usage-beats）';
            }
            if (lastBeat?.usage?.result === 'failed') {
              pcData.usageApiFailed = lastBeat.usage.failReason || '不明';
              pcData.retryAfterUntil = lastBeat.usage.retryAfterUntil;
            }
          }

          if (result.stalledLog?.length > 0) {
            const last = result.stalledLog.at(-1);
            if (last?.account && !pcData.account) pcData.account = last.account;
          }

          if (result.usageBeats?.length > 0) {
            const lastBeat = result.usageBeats.at(-1);
            if (lastBeat?.account && !pcData.account) pcData.account = lastBeat.account;
          }
        }

        // partner 探索もこの道で可能
        if (altStep === 'partner' && pcData.partner) break;
        break;
      }
    }

    dataByPc[pc] = pcData;
  }

  // 相方データの埋め込み
  for (const [pc, pcData] of Object.entries(dataByPc)) {
    pcData.partnerData = Object.values(dataByPc).find(candidate => candidate.pc !== pc && (
      (pcData.account && candidate.account && pcData.account === candidate.account) ||
      (pcData.weekResetAt && candidate.weekResetAt && pcData.weekResetAt === candidate.weekResetAt)
    ));
  }

  return { dataByPc, pathResults };
}

main().catch(e => {
  console.error(e.message || String(e));
  process.exit(1);
});
