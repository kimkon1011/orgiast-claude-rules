#!/usr/bin/env node
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { check, correctionIssue, formatResult, readLedger } from './recurring-delivery-coverage.mjs';

const home = process.env.ORGIAST_HOME || homedir();
const statePath = join(home, 'gb-reports', 'recurring-delivery', 'state.json');

async function notifyInbox(text) {
  const { addItem } = await import('./kim-inbox.mjs');
  const item = await addItem(home, { kind: 'info', source: 'recurring-delivery-watch', text });
  if (!item.id || item.forwardError) throw Error(item.forwardError || 'kim-inbox に登録できませんでした');
}

function readState(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

export async function watch({ ledger, now = new Date(), listNames,
  stateFile = statePath, notify = notifyInbox } = {}) {
  const previous = readState(stateFile);
  const active = new Map();
  const lines = [];
  let results;
  try {
    if (ledger === undefined) ledger = readLedger();
    results = await check({ ledger, now }, { listNames });
  } catch (error) {
    // 台帳全体を読めない間も各行の既報は残す。
    for (const [key, value] of Object.entries(previous)) active.set(key, value);
    results = [{ id: ':ledger', ok: false, error: error.message }];
  }
  // checkedAt は日本時間の暦日。7日経過の翌日から知らせる。
  const today = new Date(+new Date(now) + 9 * 3600000).toISOString().slice(0, 10);
  for (const [i, gap] of results.entries()) {
    if (gap.acceptance === 'correction-requested') {
      const a = ledger.entries[i].acceptance;
      const c = a.correction;
      if (c?.what && c.dueAt && c.owner) {
        const key = gap.id + ':correction';
        const hash = createHash('sha256').update(JSON.stringify([c.what, c.dueAt])).digest('hex');
        const overdue = today > c.dueAt;
        const daily = key + ':' + today;
        active.set(key, hash);
        if (overdue) active.set(daily, hash);
        if (previous[overdue ? daily : key] !== hash)
          lines.push('[recurring-delivery] ' + gap.id + (overdue ? ' 期限超過 ' : ' ') + correctionIssue(a));
      }
    }
    if (gap.acceptance === 'pending') {
      const entry = ledger.entries[i];
      const key = gap.id + ':acceptance';
      const { checkedAt } = entry.acceptance;
      if (previous[key] === checkedAt || Date.parse(today) - Date.parse(checkedAt) > 7 * 86400000) {
        active.set(key, checkedAt);
        if (previous[key] !== checkedAt) {
          const delivery = gap.ok && gap.expected.length ? '届いているが、' : '';
          lines.push('[recurring-delivery] ' + gap.id + ' ' + delivery + '受け手が使えたか未確認（' +
            entry.recipient + '、確認日 ' + checkedAt + '） 用途: ' + entry.purpose);
        }
      }
    }
    if (gap.ok) continue;
    // 取得失敗を全期間の欠けと誤認せず、前回の欠けの既報も維持する。
    if (gap.error) {
      if (Object.hasOwn(previous, gap.id)) active.set(gap.id, previous[gap.id]);
      const key = gap.id + ':error';
      const count = previous[key] ?? 0;
      active.set(key, Math.min(count + 1, 2));
      if (count === 1) lines.push(gap.id === ':ledger' ? '[recurring-delivery] 台帳の確認エラー: ' + gap.error
        : formatResult(ledger.entries[i], gap));
      continue;
    }
    if (!gap.missing.length && !gap.missingItems.length) continue;
    const signature = [gap.id, gap.missing];
    if (gap.missingItems.length) signature.push(gap.missingItems);
    const hash = createHash('sha256').update(JSON.stringify(signature)).digest('hex');
    active.set(gap.id, hash);
    if (previous[gap.id] !== hash) lines.push(formatResult(ledger.entries[i], { ...gap, formIssue: undefined }));
  }
  if (lines.length) await notify(lines.join('\n'));
  // 通知成功後だけ確定。解消した欠けは再発時に再通知する。
  const state = JSON.stringify(Object.fromEntries(active), null, 2);
  if (state !== JSON.stringify(previous, null, 2)) {
    mkdirSync(dirname(stateFile), { recursive: true });
    const temp = stateFile + '.' + randomUUID() + '.tmp';
    writeFileSync(temp, state, { flag: 'wx' });
    renameSync(temp, stateFile);
  }
  return { results, notified: lines.length > 0 };
}

if (isEntry(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { json: { type: 'boolean' } } });
    const report = await watch();
    const issues = report.results.filter(g => !g.ok);
    if (issues.length && values.json) console.log(JSON.stringify(report));
    else for (const g of issues) console.log('[recurring-delivery] ' + g.id + ' ' + (g.error || [g.formIssue, ...g.missing, ...g.missingItems].filter(Boolean).join(', ')));
    if (issues.some(g => g.error)) process.exitCode = 1;
  } catch (error) {
    console.error('[recurring-delivery] 見張り失敗: ' + error.message);
    process.exitCode = 1;
  }
}
