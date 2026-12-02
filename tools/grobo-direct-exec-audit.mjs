#!/usr/bin/env node

import fs from 'node:fs';
import { morningLine as groboUsageMorningLine } from './grobo-usage.mjs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isEntry } from './is-entry.mjs';
import { getDriveToken } from './lib/drive-auth.mjs';
import { findOrCreateFolder, findByTitle, downloadFileContent, uploadFileContent } from './lib/drive-files.mjs';
import { FOLDERS } from './hub-push.mjs';
import { normalizePaceHost } from './claude-pace.mjs';
import { assembleEvents, buildItems, summarize, jstDate, morningLines, parseApprovalsJsonl } from './lib/grobo-direct-exec-core.mjs';

const USAGE = `Usage: grobo-direct-exec-audit.mjs scan --since <ISO> [--until <ISO>] [--json] [--events-json <file>] [--temp-dir <dir>] [--pc <name>] [--home <dir>]
       grobo-direct-exec-audit.mjs record [--date <YYYY-MM-DD>] [--upload] [--events-json <file>] [--temp-dir <dir>] [--pc <name>] [--home <dir>] [--now <ISO>] [--check-task] [--task-state-json <file>]
       grobo-direct-exec-audit.mjs morning-line [--date <YYYY-MM-DD>] [--home <dir>] [--check-task] [--task-state-json <file>]`;

// 補助関数追加
function jstDayStartMs(dateStr) {
  return Date.parse(dateStr + 'T00:00:00+09:00');
}

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--since') args.since = argv[++i];
    else if (arg === '--until') args.until = argv[++i];
    else if (arg === '--date') args.date = argv[++i];
    else if (arg === '--json') args.json = true;
    else if (arg === '--upload') args.upload = true;
    else if (arg === '--check-task') args.checkTask = true;
    else if (arg === '--events-json') args.eventsJson = argv[++i];
    else if (arg === '--temp-dir') args.tempDir = argv[++i];
    else if (arg === '--pc') args.pc = argv[++i];
    else if (arg === '--home') args.home = argv[++i];
    else if (arg === '--now') args.now = argv[++i];
    else if (arg === '--task-state-json') args.taskStateJson = argv[++i];
    else if (!arg.startsWith('-')) args._.push(arg);
  }
  return { command: args._[0], ...args };
}

export function resolveContext(opts, env = process.env) {
  const home = opts.home || env.ORGIAST_HOME || os.homedir();
  const pc = opts.pc || normalizePaceHost(env.COMPUTERNAME || os.hostname());
  const nowMs = opts.now ? Date.parse(opts.now) : Date.now();
  const tempDir = opts.tempDir || env.TEMP || os.tmpdir();
  const dir = path.join(home, '.claude', 'grobo-direct');
  return { home, pc, nowMs, tempDir, dir };
}

export function collectEvents({ sinceIso, untilIso, eventsJson }) {
  if (eventsJson) {
    const data = fs.readFileSync(eventsJson, 'utf8');
    return JSON.parse(data);
  }

  const script = `
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$logs = @('Microsoft-Windows-PowerShell/Operational', 'PowerShellCore/Operational')
$result = [System.Collections.Generic.List[object]]::new()
$mk = '__cursor' + 'TimingStart'
foreach ($ln in $logs) {
  try {
    $events = Get-WinEvent -FilterHashtable @{LogName=$ln; Id=4104; StartTime=[DateTimeOffset]::Parse('${sinceIso}').LocalDateTime; EndTime=[DateTimeOffset]::Parse('${untilIso}').LocalDateTime} -ErrorAction SilentlyContinue
    foreach ($evt in $events) {
      $xml = [xml]$evt.ToXml()
      $d = @{}
      foreach ($n in $xml.Event.EventData.Data) { $d[$n.Name] = $n.'#text' }
      $text = $d['ScriptBlockText']
      if ($text -and $text.Contains($mk)) {
        $result.Add([pscustomobject]@{
          timeCreated = $evt.TimeCreated.ToUniversalTime().ToString('o')
          scriptBlockId = $d['ScriptBlockId']
          messageNumber = [int]$d['MessageNumber']
          messageTotal = [int]$d['MessageTotal']
          text = $text
        })
      }
    }
  } catch {}
}
ConvertTo-Json -InputObject @($result) -Depth 3 -Compress
`.trim();

  let res = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    timeout: 300000,
windowsHide: true
  });

  if (res.error || res.status !== 0) {
    res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      timeout: 300000,
windowsHide: true
    });
    if (res.error || res.status !== 0) {
      throw new Error(`Failed to collect events: ${res.stderr || res.error}`);
    }
  }

  if (!res.stdout.trim()) return [];
  let stdoutClean = res.stdout.trim();
  if (stdoutClean.startsWith('\ufeff')) {
    stdoutClean = stdoutClean.substring(1);
  }
  try {
    return JSON.parse(stdoutClean);
  } catch (e) {
    const preview = stdoutClean.substring(0, 200);
    throw new Error('イベントログ JSON の解析に失敗: ' + preview);
  }
}

export function collectTempLeftovers({ tempDir, sinceMs, untilMs }) {
  const results = [];
  const files = fs.readdirSync(tempDir).filter(f => f.startsWith('ps-script-') && f.endsWith('.ps1'));
  for (const file of files) {
    try {
      const fullPath = path.join(tempDir, file);
      const stat = fs.statSync(fullPath);
      const timeMs = stat.birthtime.getTime() || stat.mtime.getTime();
      if (timeMs >= sinceMs && timeMs < untilMs) {
        const text = fs.readFileSync(fullPath, 'utf8');
        results.push({ time: new Date(timeMs).toISOString(), text });
      }
    } catch (e) {
      continue;
    }
  }
  return results;
}

export function gatherItems({ sinceIso, untilIso, eventsJson, tempDir, pc, approvals }) {
  const events = collectEvents({ sinceIso, untilIso, eventsJson });
  const sinceMs = Date.parse(sinceIso);
  const untilMs = Date.parse(untilIso);
  const leftovers = collectTempLeftovers({ tempDir, sinceMs, untilMs });
  const assembled = assembleEvents(events.concat(leftovers.map(e => ({ timeCreated: e.time, text: e.text }))));
  return buildItems(assembled, { pc, approvals });
}

export function loadApprovals(dir) {
  const file = path.join(dir, 'urgent-approvals.jsonl');
  if (!fs.existsSync(file)) return [];
  const data = fs.readFileSync(file, 'utf8');
  return parseApprovalsJsonl(data);
}

export function recordDays({ ctx, dates, eventsJson }) {
  const records = {};
  
  // 修正点1: JST基準のsinceIso/untilIsoを計算
  let minDateStr = dates[0];
  let maxDateStr = dates[0];
  for (const date of dates) {
    if (date < minDateStr) minDateStr = date;
    if (date > maxDateStr) maxDateStr = date;
  }
  const sinceIso = new Date(jstDayStartMs(minDateStr)).toISOString();
  const untilIso = new Date(jstDayStartMs(addDays(maxDateStr, 1))).toISOString();

  const allItems = gatherItems({
    sinceIso,
    untilIso,
    eventsJson,
    tempDir: ctx.tempDir,
    pc: ctx.pc,
    approvals: loadApprovals(ctx.dir)
  });

  fs.mkdirSync(ctx.dir, { recursive: true });

  for (const date of dates) {
    const filePath = path.join(ctx.dir, `${date}.json`);
    let existingEntries = [];
    if (fs.existsSync(filePath)) {
      try {
        const existingData = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        existingEntries = existingData.entries || [];
      } catch (e) {
        // ファイル破損時は無視
      }
    }

    const currentItems = allItems.filter(i => jstDate(i.ts) === date);
    
    // 修正点2: 既存と現在のitemsを統合し、重複除去
    const combinedMap = new Map();
    for (const entry of existingEntries) {
      combinedMap.set(`${entry.ts}-${entry.command}`, entry);
    }
    for (const entry of currentItems) {
      combinedMap.set(`${entry.ts}-${entry.command}`, entry);
    }
    
    const mergedEntries = Array.from(combinedMap.values())
      .sort((a, b) => a.ts.localeCompare(b.ts));

    const summary = summarize(mergedEntries);
    const record = {
      date,
      pc: ctx.pc,
      generatedAt: new Date(ctx.nowMs).toISOString(),
      summary,
      entries: mergedEntries
    };
    
    fs.writeFileSync(filePath, JSON.stringify(record, null, 2), 'utf8');
    records[date] = record;
  }
  return records;
}

export function writeHeartbeat(dir, obj) {
  const filePath = path.join(dir, 'heartbeat.json');
  fs.writeFileSync(filePath, JSON.stringify(obj, null, 2), 'utf8');
}

export function buildUploadPayload({ ctx, dir, heartbeat }) {
  const files = fs.readdirSync(dir)
    .filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort()
    .reverse()
    .slice(0, 8);

  const days = files.map(file => {
    const data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    return {
      date: data.date,
      summary: data.summary,
      entries: data.entries
        .filter(e => e.kind === 'direct')
        .map(({ ts, kind, exempt, first }) => ({ ts, kind, exempt, first }))
    };
  });

  return {
    schemaVersion: 1,
    pc: ctx.pc,
    updatedAt: new Date(ctx.nowMs).toISOString(),
    heartbeat,
    days
  };
}

export async function uploadRecord({ ctx, payload, getToken = getDriveToken, driveFiles, hubFolderId = FOLDERS.hub }) {
  try {
    const token = await getToken();
    const folder = await driveFiles.findOrCreateFolder(token, 'claude-pace', hubFolderId);
    const fileName = `grobo-direct-${ctx.pc}.json`;
    const existing = await driveFiles.findByTitle(token, fileName, folder.id);
    const fileId = existing.length > 0 ? existing[0].id : null;

    await driveFiles.uploadFileContent(token, {
      fileId,
      name: fileName,
      parentId: folder.id,
      content: JSON.stringify(payload, null, 2),
      mimeType: 'application/json',
      contentType: 'application/json; charset=utf-8'
    });

    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export function readTaskState({ taskStateJson }) {
  if (taskStateJson) {
    const data = JSON.parse(fs.readFileSync(taskStateJson, 'utf8'));
    return data.state;
  }

  if (process.platform !== 'win32') return 'Unknown';

  const res = spawnSync('schtasks', ['/Query', '/TN', 'OrgiastGroboDirectExecAudit', '/FO', 'CSV', '/V'], {
    encoding: 'utf8',
windowsHide: true
  });

  if (res.status !== 0) return 'Missing';
  if (res.stdout.includes('Disabled') || res.stdout.includes('無効')) return 'Disabled';
  return 'Ready';
}

export async function main(argv = process.argv.slice(2), io = {}) {
  const { getToken = getDriveToken, driveFiles = { findOrCreateFolder, findByTitle, uploadFileContent }, stdout = console.log } = io;
  const args = parseArgs(argv);
  const ctx = resolveContext(args);

  switch (args.command) {
    case 'scan': {
      if (!args.since) {
        console.error(USAGE);
        return 2;
      }
      
      // 修正点3: JST基準の範囲計算
      const sinceJst = new Date(jstDayStartMs(args.since)).toISOString();
      const untilArg = args.until || new Date(ctx.nowMs + 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const untilJst = new Date(jstDayStartMs(untilArg)).toISOString();

      const items = gatherItems({
        sinceIso: sinceJst,
        untilIso: untilJst,
        eventsJson: args.eventsJson,
        tempDir: ctx.tempDir,
        pc: ctx.pc,
        approvals: loadApprovals(ctx.dir)
      });

      const byDate = {};
      for (const item of items) {
        const date = jstDate(item.ts);
        if (!byDate[date]) byDate[date] = [];
        byDate[date].push(item);
      }

      if (args.json) {
        const result = { days: {} };
        for (const [date, list] of Object.entries(byDate)) {
          const summary = summarize(list);
          result.days[date] = {
            summary,
            direct: list.filter(i => i.kind === 'direct').map(({ ts, first, exempt }) => ({ ts, first, exempt }))
          };
        }
        stdout(JSON.stringify(result));
      } else {
        for (const [date, list] of Object.entries(byDate)) {
          const summary = summarize(list);
          stdout(`${date} direct=${summary.direct} urgentExempt=${summary.urgentExempt} violations=${summary.violations} launch=${summary.launch} readback=${summary.readback}`);
          for (const item of list.filter(i => i.kind === 'direct')) {
            const localTime = new Date(item.ts).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tokyo' });
            stdout(`  ${localTime} ${item.first}`);
          }
        }
      }
      return 0;
    }

    case 'record': {
      // 修正点4: ctx.nowMsを使ってJSTの今日・昨日を計算
      const jstToday = new Date(ctx.nowMs + 9 * 60 * 60 * 1000).toISOString().split('T')[0];
      const jstYesterday = addDays(jstToday, -1);
      const targetDate = args.date ? [args.date] : [jstYesterday, jstToday];
      
      try {
        const records = recordDays({ ctx, dates: targetDate, eventsJson: args.eventsJson });
        let heartbeat = { lastRun: new Date(ctx.nowMs).toISOString(), pc: ctx.pc, ok: true };
        if (args.upload) {
          const payload = buildUploadPayload({ ctx, dir: ctx.dir, heartbeat });
          const uploadResult = await uploadRecord({ ctx, payload, getToken, driveFiles });
          heartbeat = { ...heartbeat, uploadOk: uploadResult.ok, ...(uploadResult.ok ? {} : { uploadError: uploadResult.error }) };
        }
        writeHeartbeat(ctx.dir, heartbeat);

        for (const date of targetDate) {
          if (records[date]) {
            const sum = records[date].summary;
            stdout(`${date} direct=${sum.direct} urgentExempt=${sum.urgentExempt} violations=${sum.violations} launch=${sum.launch} readback=${sum.readback}`);
          }
        }
        return 0;
      } catch (error) {
        const heartbeat = { lastRun: new Date(ctx.nowMs).toISOString(), pc: ctx.pc, ok: false, error: error.message };
        writeHeartbeat(ctx.dir, heartbeat);
        console.error(error.message);
        return 1;
      }
    }

    case 'morning-line': {
      const targetDate = args.date || jstDate(new Date(ctx.nowMs - 24 * 60 * 60 * 1000).toISOString());
      const filePath = path.join(ctx.dir, `${targetDate}.json`);
      let items = [];
      if (fs.existsSync(filePath)) {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        items = data.entries;
      }

      let heartbeat = null;
      const heartbeatPath = path.join(ctx.dir, 'heartbeat.json');
      if (fs.existsSync(heartbeatPath)) {
        heartbeat = JSON.parse(fs.readFileSync(heartbeatPath, 'utf8'));
      }

      const taskState = args.checkTask || args.taskStateJson ? readTaskState({ taskStateJson: args.taskStateJson }) : null;

      const lines = morningLines({
        date: targetDate,
        pc: ctx.pc,
        items,
        heartbeat,
        taskState,
        nowMs: ctx.nowMs
      });

      for (const line of lines) stdout(line);
      if (/^(000|000KIMPC|DESKTOP-2D0R4LI|kim-PC)$/i.test(ctx.pc)) {
        const usage = groboUsageMorningLine({ home: ctx.home, now: ctx.nowMs });
        stdout(usage.line);
        return usage.code;
      }
      return 0;
    }

    default:
      console.error(USAGE);
      return 2;
  }
}

if (isEntry(import.meta.url)) {
  main().then((c) => {
    process.exitCode = c;
  }).catch((e) => {
    console.error(e?.message || e);
    process.exitCode = 1;
  });
}
