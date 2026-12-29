#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { check, destinationId, readLedger, validateEntry } from './recurring-delivery-coverage.mjs';

export function declaresRecurringDelivery(text) {
  return /定期ジョブ|定期便|毎月\s*(?:[0-9０-９〇◯○一二三四五六七八九十]+|末)日/.test(text)
    || /(?:毎月|毎週|毎日|毎年|定期的に|今後は)[^。！？]*(?:入れます|置きます|送ります|報告します|共有します)/.test(text);
}

function targetKey(kind, id) {
  return kind === 'mail' ? 'mail:' + id.toLowerCase() : 'drive-folder:' + id;
}

// URL中のID、ラベル付きID、単独のIDを完全一致で照合する。
function targets(text, entries) {
  const keys = new Set();
  for (const [address] of text.matchAll(/[\w.+%-]+@[\w-]+(?:\.[\w-]+)+/g)) keys.add(targetKey('mail', address));
  for (const [, id] of text.matchAll(/(?:\/folders\/|[?&]id=|folderId["'：:=\s]+|フォルダID[：:=\s]*)([\w-]+)/gi)) {
    keys.add(targetKey('drive-folder', id));
  }
  const tokens = new Set(text.match(/[\w-]+/g));
  for (const e of entries) {
    const d = e?.destination;
    if (d?.kind === 'drive-folder' && tokens.has(d.folderId)) keys.add(targetKey(d.kind, d.folderId));
  }
  return [...keys];
}

function matches(entries, target) {
  return entries.filter(e => !validateEntry(e).length && targetKey(e.destination.kind, destinationId(e.destination)) === target);
}

export function gateVerdict(text, ledger, gaps) {
  if (!declaresRecurringDelivery(text)) return { ok: true };
  const entries = ledger.entries;
  const keys = targets(text, entries);
  if (!keys.length) return { ok: false, reason: '届け先のフォルダIDまたはメールアドレスを特定できません' };
  for (const target of keys) {
    const found = matches(entries, target);
    if (!found.length) return { ok: false, reason: target + ' の有効な登録がありません' };
    for (const { id } of found) {
      const gap = gaps.find(g => g.id === id);
      if (entries.filter(e => e?.id === id).length !== 1) return { ok: false, reason: id + ' が重複しています' };
      if (gap?.ok !== true || gap.missing?.length) {
        return { ok: false, reason: id + ' ' + (gap?.error || gap?.missing?.join(', ') || '網羅性未確認') };
      }
    }
  }
  return { ok: true };
}

export async function runGate(text, options = {}) {
  if (!declaresRecurringDelivery(text)) return { ok: true };
  const ledger = options.ledger ?? readLedger();
  const entries = targets(text, ledger.entries).flatMap(target => matches(ledger.entries, target));
  const gaps = entries.length ? await check({ ledger: { entries }, now: options.now }, options) : [];
  return gateVerdict(text, ledger, gaps);
}

if (isEntry(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { file: { type: 'string' } } });
    if (!values.file) throw Error('--file に報告文を指定してください');
    const verdict = await runGate(readFileSync(values.file, 'utf8'));
    if (!verdict.ok) throw Error(verdict.reason);
    console.log('[recurring-delivery] 合格');
  } catch (error) {
    console.error('[recurring-delivery] 報告を保留: ' + error.message);
    console.error('台帳へ coverageStart つきで登録し、check を合格させてから報告すること。');
    console.error('登録例: code --wait config/recurring-delivery.json （entries に追加）');
    console.error('node tools/recurring-delivery-coverage.mjs validate');
    console.error('node tools/recurring-delivery-coverage.mjs check');
    process.exitCode = 2;
  }
}
