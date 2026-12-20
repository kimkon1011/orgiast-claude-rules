#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPrompt, checkPremise, createPremiseJudge, parseVerdict, PROMPT } from './lib/premise-check.mjs';
import { isEntry } from './is-entry.mjs';

const FIXTURES = fileURLToPath(new URL('../tests/fixtures/premise-check', import.meta.url));
const values = (args, flag) => args.flatMap((value, index) => value === flag && args[index + 1] ? [args[index + 1]] : []);
const value = (args, flag, fallback) => values(args, flag)[0] ?? fallback;

async function judgePrompt(prompt, providers, judge) {
  const rows = await Promise.all(providers.map(async provider => {
    try { return { provider, ...parseVerdict(await judge(provider, PROMPT, prompt)) }; }
    catch { return { provider, verdict: 'UNKNOWN' }; }
  }));
  const known = rows.filter(row => row.verdict !== 'UNKNOWN');
  const consensus = known.length === providers.length && known.every(row => row.verdict === 'STOP') ? 'STOP' : 'PASS';
  return { rows, consensus };
}

export async function main(args = process.argv.slice(2), deps = {}) {
  const command = args[0];
  const providers = String(value(args, '--providers', 'deepseek,kimi')).split(',').filter(Boolean);
  const judge = deps.judge || createPremiseJudge();
  if (command === 'check') {
    const actionFile = value(args, '--action-file'), threadFile = value(args, '--thread-file');
    if (!actionFile || !threadFile) throw new Error('check --action-file F --thread-file F [--source-file F ...]');
    const extraSources = values(args, '--source-file').map(file => ({ title: path.basename(file), text: fs.readFileSync(file, 'utf8') }));
    const result = await checkPremise({ action: fs.readFileSync(actionFile, 'utf8'), threadText: { title: path.basename(threadFile), text: fs.readFileSync(threadFile, 'utf8') }, extraSources, providers, judge });
    console.log(JSON.stringify(result, null, 2)); return result.decision === 'stop' ? 1 : 0;
  }
  if (command === 'eval') {
    const dir = value(args, '--dir'), runs = Number(value(args, '--runs', '1'));
    if (!dir) throw new Error('eval --dir <DIR> [--providers deepseek,kimi] [--runs N]');
    const cases = JSON.parse(fs.readFileSync(path.join(dir, 'cases.json'), 'utf8'));
    const totals = Object.fromEntries(providers.map(provider => [provider, { matches: 0, total: 0 }]));
    let consensusMatches = 0, consensusTotal = 0;
    console.log('case\texpect\tprovider\tverdict\tmatch');
    for (let run = 0; run < runs; run++) for (const item of cases) {
      const result = await judgePrompt(fs.readFileSync(path.join(dir, `${item.id}.txt`), 'utf8'), providers, judge);
      for (const row of result.rows) {
        const match = row.verdict === item.expect; totals[row.provider].total++; if (match) totals[row.provider].matches++;
        console.log(`${item.id}\t${item.expect}\t${row.provider}\t${row.verdict}\t${match ? 'yes' : 'no'}`);
      }
      consensusTotal++; if (result.consensus === item.expect) consensusMatches++;
    }
    for (const [provider, score] of Object.entries(totals)) console.log(`${provider}: ${score.matches}/${score.total}`);
    console.log(`2社合議: ${consensusMatches}/${consensusTotal}`);
    return consensusMatches === consensusTotal ? 0 : 1;
  }
  if (command === 'canary') {
    const prompt = fs.readFileSync(path.join(FIXTURES, 'P3-2113プッシュ.txt'), 'utf8');
    const result = await judgePrompt(prompt, providers, judge);
    console.log(JSON.stringify(result, null, 2));
    if (result.consensus === 'STOP') { console.log('ok'); return 0; }
    return 1;
  }
  console.error('使い方: premise-check.mjs check|eval|canary'); return 2;
}

if (isEntry(import.meta.url)) process.exitCode = await main();
