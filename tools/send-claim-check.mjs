#!/usr/bin/env node
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { normalizeRecipient } from './lib/send-approval.mjs';

export function readRecords(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim();
  if (!text) return [];
  const records = text.startsWith('[') ? JSON.parse(text) : text.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  if (!Array.isArray(records)) throw new Error('記録は配列またはJSONLで指定してください');
  return records;
}

export function makeRecords(audit, cards = []) {
  const records = [...cards];
  for (const row of audit) {
    if (cards.some(card => card.chatID === row.chatID && Date.parse(card.sentAt) === Date.parse(row.sentAt))) continue;
    records.push({ recipient: row.recipient, aliases: row.aliases || [], chatID: row.chatID, network: row.network,
      path: row.path || 'beeper', sentAt: row.sentAt, approval: row.approval || (row.code === 'APPROVED' ? 'approved' : 'none'),
      approvalRef: row.approvalRef || null, delivered: row.delivered || 'unconfirmed' });
  }
  return records;
}

function claimsIn(sentence) {
  // 過去発言の引用は現在の送信状態の主張ではない。位置を保ったまま伏せて経路判定の index を維持する。
  const unquoted = sentence.replace(/「[^」]*」|『[^』]*』/g, quoted => ' '.repeat(quoted.length));
  // 否定表現を先に丸ごと拾い、内部の「承認を得」を肯定として二重計上しない。
  const re = /承認を経ず|承認なし|承認を得ず|承認を得ないまま|事前承認を経ずに|未承認|承認を経ていません|承認(?:済|を得|あり|され|の上|がありました|はありました)|確認カードで(?:の)?承認|カードの承認|着信(?:まで)?(?:を)?確認|確認済み|届いています/g;
  return [...unquoted.matchAll(re)].map(match => ({ index: match.index, text: match[0], kind:
    /経ず|なし|得ず|得ない|未承認|経ていません/.test(match[0]) ? 'none' : /着信|確認済み|届いて/.test(match[0]) ? 'delivered' : 'approved' }));
}

function claimPath(sentence, index, text) {
  if (/^(?:確認カードで|カードの承認)/.test(text)) return 'messenger-card';
  const words = [...sentence.slice(0, index).matchAll(/Beeper|送り直|再送|カード|Messenger(?:で|送信)|メール/gi)];
  const word = words.at(-1)?.[0];
  if (!word) return null;
  if (/Beeper|送り直|再送/i.test(word)) return 'beeper';
  return word === 'メール' ? 'gmail' : 'messenger-card';
}

export function checkClaims(report, records) {
  const violations = [], checked = new Set();
  for (const sentence of String(report).split(/[。\r\n]+/).map(s => s.trim()).filter(Boolean)) {
    const claims = claimsIn(sentence);
    if (!claims.length) continue;
    const normalized = normalizeRecipient(sentence);
    const generalized = /同じく|いずれも|全員|全て|すべて|.名とも|両方|どちらも/.test(sentence);
    let recipients = [...new Set(records.filter(r => [r.recipient, ...(r.aliases || [])]
      .some(name => normalizeRecipient(name) && normalized.includes(normalizeRecipient(name)))).map(r => r.recipient))];
    if (!recipients.length && generalized) recipients = [...new Set(records.map(r => r.recipient))];
    if (!recipients.length) {
      // 宛先（または「全員」等のひとまとめの語）がない文は送信状態の主張として扱わない。
      const named = sentence.match(/(?:^|[※\s])([\p{L}\p{N}・　 ]{1,30}(?:さん|様|氏))(?:へ|に|[:：])/u)?.[1]?.trim();
      if (named) violations.push({ code: 'NO_RECORD', sentence, recipient: named, records: [] });
      continue;
    }
    for (const claim of claims) {
      const route = claimPath(sentence, claim.index, claim.text);
      const all = records.filter(r => recipients.includes(r.recipient) && (!route || r.path === route));
      if (generalized && new Set(all.map(r => claim.kind === 'delivered' ? r.delivered : r.approval)).size > 1) {
        violations.push({ code: 'GENERALIZED', sentence, recipient: recipients.join('・'), records: all });
      }
      for (const recipient of recipients) {
        const selected = records.filter(r => r.recipient === recipient && (!route || r.path === route));
        selected.forEach(r => checked.add(r));
        const add = code => violations.push({ code, sentence, recipient, records: selected });
        if (!selected.length) { add('NO_RECORD'); continue; }
        if (selected.length > 1 && !route) add('AMBIGUOUS_MULTI_RECORD');
        if (selected.some(r => claim.kind === 'none' ? r.approval !== 'none' : claim.kind === 'approved'
          ? !['approved', 'approved-edited'].includes(r.approval) : r.delivered !== 'yes')) add('CLAIM_MISMATCH');
      }
    }
  }
  return { ok: !violations.length, violations, records: [...checked] };
}

export function recordsTable(records) {
  const cell = s => String(s ?? '').replace(/\|/g, '\\|').replace(/[\r\n]/g, ' ');
  return ['| 宛先 | 経路 | 時刻 | 承認 | 着信 |', '| --- | --- | --- | --- | --- |',
    ...records.map(r => `| ${[r.recipient, r.path, r.sentAt, r.approval, r.delivered].map(cell).join(' | ')} |`)].join('\n');
}

export async function main(argv = process.argv.slice(2), { output = console.log } = {}) {
  const arg = key => { const i = argv.indexOf(key); return i < 0 ? undefined : argv[i + 1]; };
  if (argv[0] === 'records') {
    if (!arg('--audit')) throw new Error('records --audit <見張り結果JSONL> [--cards <カード記録>]');
    const rows = makeRecords(readRecords(arg('--audit')), arg('--cards') || arg('--records') ? readRecords(arg('--cards') || arg('--records')) : []);
    const text = argv.includes('--json') ? JSON.stringify(rows, null, 2) : rows.map(r => JSON.stringify(r)).join('\n');
    if (arg('--out')) fs.writeFileSync(arg('--out'), text + '\n'); else output(text);
    return 0;
  }
  if (argv[0] !== 'check' || !arg('--report') || !arg('--records')) throw new Error('check --report <報告文> --records <記録> [--json]');
  const result = checkClaims(fs.readFileSync(arg('--report'), 'utf8'), readRecords(arg('--records')));
  output(argv.includes('--json') ? JSON.stringify(result) : result.ok ? recordsTable(result.records)
    : result.violations.map(v => `${v.code}: ${v.sentence}\n対象: ${v.recipient}\n${recordsTable(v.records)}`).join('\n'));
  return result.ok ? 0 : 3;
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = await main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
