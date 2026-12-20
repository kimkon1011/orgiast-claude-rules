#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { resolveReports } from './lib/route-registry.mjs';
import { checkOrderSpec, extractOriginalSpec, renderSpec, deadlineTime } from './lib/order-spec-check.mjs';
import { ledgerPath, readLedger, writeLedger, initLedger, rerouteLedger, rerouteMessage, revalidateLedger, setSpecItem, refreshState } from './lib/order-spec-ledger.mjs';

export function main(args = process.argv.slice(2)) {
  const value = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
  const has = name => args.includes(`--${name}`);
  const required = name => { const result = value(name); if (!result || result.startsWith('--')) throw new Error(`--${name} が必要です`); return result; };
  const operations = ['init', 'set', 'constraint', 'conditions', 'reroute', 'revalidate', 'render', 'check', 'template'].filter(name => has(name) && !(name === 'constraint' && has('revalidate')));
  if (operations.length !== 1) throw new Error('操作を1つ指定してください: --init|--set|--constraint|--conditions|--reroute|--revalidate|--render|--check|--template');
  const operation = operations[0], reports = value('reports') || resolveReports(), key = value('key');
  const now = new Date();
  const originalFile = value('original-file');
  if (operation === 'check') {
    const result = checkOrderSpec(fs.readFileSync(required('file'), 'utf8'), { ledger: key ? readLedger(reports, key) : undefined,
      original: originalFile ? extractOriginalSpec(fs.readFileSync(originalFile, 'utf8'), undefined, { item: value('item') }) : undefined, now });
    console.log(has('json') ? JSON.stringify(result, null, 2) : result.ok ? '注文仕様チェック: 合格' : result.findings.map(row => `${row.code}: ${row.message}（${row.item}）`).join('\n'));
    return result.ok ? 0 : 2;
  }
  if (['init', 'template'].includes(operation)) {
    const file = required('original-file');
    const ledger = initLedger(operation === 'template' ? 'template' : required('key'), fs.readFileSync(file, 'utf8'), { item: value('item'), ref: value('original-ref') || `file:${path.resolve(file)}`, now });
    if (operation === 'template') console.log(renderSpec(ledger));
    else {
      if (fs.existsSync(ledgerPath(reports, key))) throw new Error('台帳は既にあります。既存の events を保持して --set/--reroute で更新してください');
      writeLedger(reports, ledger); console.log(`作成: ${key}`);
    }
    return 0;
  }
  const ledger = readLedger(reports, required('key'));
  if (operation === 'render') { console.log(renderSpec(ledger)); return 0; }
  const changes = {};
  if (value('vendor') !== undefined) changes.vendor = required('vendor');
  if (value('cap') !== undefined) {
    changes.cap = Number(required('cap').replaceAll(',', ''));
    if (!Number.isFinite(changes.cap) || changes.cap < 0) throw new Error('--cap は0以上の金額にしてください');
  }
  if (value('deadline') !== undefined) {
    changes.deadline = required('deadline');
    if (!Number.isFinite(deadlineTime(changes.deadline, now))) throw new Error('--deadline は有効な日時にしてください');
  }
  if (operation === 'set') setSpecItem(ledger, { attr: required('attr'), value: required('value'), origin: required('origin'), evidence: value('evidence') });
  if (operation === 'constraint') {
    const id = required('id');
    if (!/^[\w-]+$/u.test(id)) throw new Error('--id の形式が不正です');
    if (ledger.constraints.some(row => row.id === id)) throw new Error('既存の制約は書き換えず、新しいIDで登録してください');
    if (!changes.vendor || changes.cap === undefined) throw new Error('--vendor と --cap が必要です');
    ledger.constraints.push({ id, text: required('text'), ...changes, deadline: changes.deadline || null });
  }
  if (operation === 'conditions') {
    if (Object.keys(ledger.conditions).length) throw new Error('条件変更は --reroute を使ってください');
    if (!changes.vendor || changes.cap === undefined) throw new Error('--vendor と --cap が必要です');
    ledger.conditions = changes;
  }
  if (operation === 'reroute') {
    if (!Object.keys(changes).length) throw new Error('変更する --vendor/--cap/--deadline が必要です');
    rerouteLedger(ledger, changes, now);
  } else if (operation === 'revalidate') revalidateLedger(ledger, { attr: required('attr'), quote: required('quote'), decision: required('decision'), constraint: value('constraint'), reason: value('reason') }, now);
  else ledger.events.push({ at: now.toISOString(), type: operation, ...(operation === 'set' ? { item: { ...ledger.items.find(row => row.attr === value('attr')) } } : operation === 'constraint' ? { constraint: { ...ledger.constraints.at(-1) } } : { conditions: { ...ledger.conditions } }) });
  refreshState(ledger); writeLedger(reports, ledger);
  if (operation === 'reroute' && ledger.state === 'revalidate_required') { console.log(rerouteMessage(ledger)); return 2; }
  console.log(`更新: ${key} (${ledger.state})`);
  return 0;
}
if (isEntry(import.meta.url)) {
  try { process.exitCode = main(); }
  catch (error) { console.error(`order-spec: ${error.message}`); process.exitCode = 2; }
}
