#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { resolveReports } from './lib/route-registry.mjs';
import { checkOriginalText, formatOriginalFinding, renderCorrectedPresentation } from './lib/original-text-check.mjs';
import { createOriginalResolver } from './lib/original-text-resolve.mjs';
import { loadCorrections, recordCorrection, extractLedgerRefs } from './lib/ledger-corrections.mjs';

export async function main(args = process.argv.slice(2)) {
  const value = flag => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
  if (args.includes('--help')) {
    console.log('使い方: node tools/original-text-check.mjs --file <提示文.md> [--json] [--reports <dir>] [--original <ref>=<ファイル>]... [--no-record]');
    return 0;
  }
  if (!value('--file')) throw new Error('--file <提示文.md> が必要です（--help で使い方）');
  const reports = value('--reports') || resolveReports(), overrides = new Map();
  for (let i = 0; i < args.length; i++) if (args[i] === '--original') {
    const spec = args[++i], split = spec?.indexOf('=') ?? -1;
    if (split < 1 || !spec.slice(split + 1)) throw new Error('--original は <ref>=<ファイル> で指定してください');
    overrides.set(spec.slice(0, split), spec.slice(split + 1));
  }
  const live = createOriginalResolver();
  const result = await checkOriginalText(fs.readFileSync(value('--file'), 'utf8'), {
    corrections: loadCorrections(reports), resolveOriginal: ref => overrides.has(ref.raw)
      ? { text: fs.readFileSync(overrides.get(ref.raw), 'utf8'), source: ref.raw } : live(ref),
  });
  if (!result.ok && !args.includes('--no-record')) for (const item of result.items) for (const correction of item.corrections) {
    recordCorrection(reports, correction, { ledgerRefs: extractLedgerRefs(item.text) });
  }
  if (args.includes('--json')) console.log(JSON.stringify(result, null, 2));
  else if (result.ok) console.log('原文照合: 合格');
  else {
    console.log('原文照合: 差し戻し（K-050）');
    for (const row of result.findings.filter(row => row.severity === 'reject').slice(0, 3)) console.log(formatOriginalFinding(row));
    for (const item of result.items) for (const correction of item.corrections) console.log(`差し替え用の文:\n${renderCorrectedPresentation(item, correction)}`);
    console.log(`台帳の訂正: ${path.join(reports, 'ledger-corrections', 'status.md')}${args.includes('--no-record') ? '（記録抑止）' : ''}`);
  }
  return result.ok ? 0 : 2;
}

if (isEntry(import.meta.url)) main().then(code => { process.exitCode = code; }).catch(() => {
  console.error('原文照合: 差し戻し（K-050）\n入力または訂正記録を読み書きできません。引数・ファイル・権限を確認してください。');
  process.exitCode = 2;
});
