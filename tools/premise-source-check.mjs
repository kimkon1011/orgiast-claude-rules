#!/usr/bin/env node
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { checkPremiseSources, formatPremiseFinding, PREMISE_EXAMPLE } from './lib/premise-source-check.mjs';
import { createOriginalResolver } from './lib/original-text-resolve.mjs';
import { createPremiseJudge } from './lib/premise-check.mjs';

const USAGE = '使い方: node tools/premise-source-check.mjs --file <提示文.md> [--json] [--source <ref>=<ファイル>]... [--providers deepseek,kimi] [--no-judge]';

export async function main(args = process.argv.slice(2), deps = {}) {
  const value = flag => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
  if (args.includes('--help')) {
    console.log(USAGE);
    return 0;
  }
  const file = value('--file');
  if (!file) {
    console.error('--file <提示文.md> が必要です（--help で使い方）');
    return 2;
  }
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    console.error(`提示文を読めません: ${error.message}`);
    return 2;
  }
  const overrides = new Map();
  for (let i = 0; i < args.length; i++) if (args[i] === '--source') {
    const spec = args[++i], split = spec?.indexOf('=') ?? -1;
    if (split < 1 || !spec.slice(split + 1)) {
      console.error('--source は <ref>=<ファイル> で指定してください');
      return 2;
    }
    overrides.set(spec.slice(0, split), spec.slice(split + 1));
  }
  const live = deps.resolveSource ?? createOriginalResolver();
  const resolveSource = async ref => {
    if (overrides.has(ref.raw)) return { text: fs.readFileSync(overrides.get(ref.raw), 'utf8'), source: ref.raw };
    return live(ref);
  };
  const noJudge = args.includes('--no-judge');
  const providers = (value('--providers') || 'deepseek,kimi').split(',').map(s => s.trim()).filter(Boolean);
  const judge = noJudge ? null : (deps.judge ?? createPremiseJudge());

  const result = await checkPremiseSources(text, { resolveSource, judge, providers });
  if (args.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!result.target) {
    console.log('前提照合: 対象外（他者の案＋推奨なし）');
  } else if (result.ok) {
    console.log('前提照合: 合格');
  } else {
    console.log('前提照合: 差し戻し（K-077）');
    for (const finding of result.findings.filter(f => f.severity === 'reject')) console.log(formatPremiseFinding(finding));
    console.log(`書き方の例:\n${PREMISE_EXAMPLE}`);
  }
  return result.ok ? 0 : 1;
}

if (isEntry(import.meta.url)) {
  main().then(code => { process.exitCode = code; }).catch(error => {
    console.error(error.message);
    process.exitCode = 2;
  });
}
