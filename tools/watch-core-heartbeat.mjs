#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { appendOrder } from './order-append.mjs';
import { isEntry } from './is-entry.mjs';
import { reports, readJson, writeAtomic } from './lib/watch-files.mjs';

function record(dir, options, at) {
  const { job, pc = process.env.ORGIAST_PC || os.hostname(), core, reason } = options;
  const intervalMin = Number(options['interval-min']);
  if (![job, pc].every(s => s && /^[\p{L}\p{N}._-]+$/u.test(s) && !s.includes('__')) ||
      !Number.isFinite(intervalMin) || intervalMin <= 0 || !['ran', 'skipped'].includes(core)) {
    throw new Error('job, pc, interval-min, core を確認してください');
  }
  const file = path.join(dir, `${pc}__${job}.json`);
  const prev = readJson(file, {});
  const state = { job, pc, intervalMin, lastRecordAt: at,
    lastCoreRanAt: core === 'ran' ? at : prev.lastCoreRanAt ?? null,
    lastStatus: core, lastReason: reason ?? null,
    consecutiveSkips: core === 'ran' ? 0 : (prev.consecutiveSkips ?? 0) + 1 };
  writeAtomic(file, state);
  return state;
}

function detect(state, now) {
  const { lastCoreRanAt, lastRecordAt, intervalMin, consecutiveSkips } = state;
  const interval = intervalMin * 60000;
  const types = [];
  if (now - Date.parse(lastCoreRanAt || lastRecordAt) > interval * 2) types.push('core_stale');
  if (consecutiveSkips >= 2) types.push('consecutive_skips');
  if (now - Date.parse(lastRecordAt) > interval * 3) types.push('record_stale');
  return types;
}

function render(alerts, at) {
  if (!alerts.length) return `異常なし（${at}）\n`;
  const cell = s => String(s ?? '未記録').replaceAll('|', '\\|').replace(/[\r\n]+/g, ' ');
  return ['|検出時刻|PC|ジョブ|種類|最後の理由|最後に本体を実行した時刻|',
    '|---|---|---|---|---|---|',
    ...alerts.map(a => '|' + [at, a.pc, a.job, a.type, a.lastReason, a.lastCoreRanAt].map(cell).join('|') + '|'),
  ].join('\n') + '\n';
}

// order-append の指示IDは ASCII のみ。日本語のジョブ名は本文にも残す。
function orderIdPart(s) {
  return s.replace(/[^a-zA-Z0-9._-]/gu, c => '_' + c.codePointAt(0).toString(16) + '_');
}

function notify(state, types, now, dir, append) {
  const { pc, job, lastCoreRanAt, lastRecordAt } = state;
  const stamp = new Date(+now + 9 * 3600000).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  const id = `${stamp}-${orderIdPart(pc)}-watch-core-stale-${orderIdPart(job)}`;
  const hours = time => ((now - Date.parse(time)) / 3600000).toFixed(1);
  const core = lastCoreRanAt ? `本体停止 ${hours(lastCoreRanAt)}時間` : '本体実行記録なし';
  const last = lastRecordAt ? `、最終記録から${hours(lastRecordAt)}時間` : "";
  const body = `指示ID: ${id}\n${job}（${types.join(', ')}）${core}${last}。本体を実行し watch-core-heartbeat record --core ran で記録してください。`;
  const result = append(path.join(dir, `order-${pc}.md`), body);
  if (result?.problems?.length) throw new Error(result.problems.join(' / '));
}

export function main([command, ...args], {
  dir = process.env.WATCH_HEARTBEAT_DIR || path.join(reports, 'watch-heartbeat'),
  expected, orderDir = path.dirname(dir), append = appendOrder, now = new Date(), log = console.log,
} = {}) {
  const { values } = parseArgs({ args, options: {
    job: { type: 'string' }, pc: { type: 'string' }, 'interval-min': { type: 'string' },
    core: { type: 'string' }, reason: { type: 'string' }, now: { type: 'string' },
    json: { type: 'boolean' }, 'notify-order': { type: 'boolean' },
  } });
  if (command === 'record') {
    log(JSON.stringify(record(dir, values, now.toISOString())));
    return 0;
  }
  if (command !== 'audit') throw new Error('record / audit を指定してください');
  if (values.now) now = new Date(values.now);
  const at = now.toISOString();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'notified.json');
  const notified = readJson(file, {});
  const alerts = [];
  const pending = [];
  expected ??= readJson(new URL('../config/watch-core-expected.json', import.meta.url));
  const targets = new Map(expected.map(job => [`${job.pc}__${job.job}.json`, job]));
  for (const name of fs.readdirSync(dir).filter(n => /^.+__.+\.json$/.test(n))) {
    targets.set(name, null);
  }
  for (const [name, missing] of targets) {
    const state = missing ?? readJson(path.join(dir, name));
    const types = missing ? ['never_recorded'] : detect(state, now);
    alerts.push(...types.map(type => ({ ...state, type, detectedAt: at })));
    if (!types.length) {
      if (Object.hasOwn(notified, name)) {
        delete notified[name];
        writeAtomic(file, notified);
      }
    } else if (values['notify-order'] && (!notified[name] || now - Date.parse(notified[name]) >= 86400000)) {
      pending.push({ state, types, name });
    }
  }
  const report = targets.size ? render(alerts, at) : '監視対象が0件（異常の有無は判定できない）\n';
  writeAtomic(path.join(dir, 'ALERTS.md'), report);
  log(values.json ? JSON.stringify(alerts) : report.trimEnd());
  for (const { state, types, name } of pending) {
    try {
      notify(state, types, now, orderDir, append);
      notified[name] = at;
      writeAtomic(file, notified);
    } catch (error) { console.error(name, error.message); }
  }
  return alerts.length ? 2 : 0;
}

if (isEntry(import.meta.url)) process.exitCode = main(process.argv.slice(2));
