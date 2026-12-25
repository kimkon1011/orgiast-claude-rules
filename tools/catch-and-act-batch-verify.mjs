#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeBatchClassifier } from './catch-and-act.mjs';
import { isEntry } from './is-entry.mjs';

const PROVIDERS = new Set(['glm', 'deepseek', 'groq']);

export function selectSample(items, count = 40) {
  const eligible = Object.values(items || {}).filter(item => !item.message?.automated && PROVIDERS.has(item.classification?.method));
  const byKind = new Map();
  for (const item of eligible) {
    const kind = item.classification.kind;
    if (!byKind.has(kind)) byKind.set(kind, []);
    byKind.get(kind).push(item);
  }
  for (const rows of byKind.values()) rows.sort((a, b) => Date.parse(b.message.ts) - Date.parse(a.message.ts));
  const selected = [], used = new Set(), cap = Math.ceil(count / 5);
  for (const rows of byKind.values()) for (const item of rows.slice(0, cap)) { selected.push(item); used.add(item); }
  if (selected.length < count) {
    const rest = eligible.filter(item => !used.has(item)).sort((a, b) => Date.parse(b.message.ts) - Date.parse(a.message.ts));
    selected.push(...rest.slice(0, count - selected.length));
  }
  return selected.slice(0, count);
}

export function compareResults(sample, results) {
  let compared = 0, kindMatch = 0, deadlineMatch = 0, nullCount = 0;
  const confusion = {}, providers = {};
  for (let i = 0; i < sample.length; i++) {
    const before = sample[i].classification, after = results[i];
    if (!after) { nullCount++; continue; }
    compared++; providers[after.method] = (providers[after.method] || 0) + 1;
    confusion[`${before.kind}->${after.kind}`] = (confusion[`${before.kind}->${after.kind}`] || 0) + 1;
    if (before.kind === after.kind) kindMatch++;
    const a = before.deadline, b = after.deadline;
    if ((!a && !b) || (a && b && Math.abs(Date.parse(a) - Date.parse(b)) <= 3600000)) deadlineMatch++;
  }
  return { compared, kindMatch, kindMatchRate: compared ? kindMatch / compared : null, deadlineMatch,
    deadlineMatchRate: compared ? deadlineMatch / compared : null, nullCount, confusion, providers };
}

export async function verify({ home = process.env.ORGIAST_HOME || os.homedir(), sample = 40, batchSize = 20, out, classify } = {}) {
  batchSize = Math.max(1, Math.min(20, Number.parseInt(batchSize, 10) || 20));
  const file = path.join(home, '.claude/catch-and-act/state.json');
  const state = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const selected = selectSample(state.items, sample), batch = classify || makeBatchClassifier({ home, batchSize });
  const oldJob = process.env.ORGIAST_JOB; process.env.ORGIAST_JOB = 'catch-and-act-verify';
  const results = [];
  try {
    for (let i = 0; i < selected.length; i += batchSize) results.push(...await batch(selected.slice(i, i + batchSize).map(item => item.message)));
  } finally { if (oldJob === undefined) delete process.env.ORGIAST_JOB; else process.env.ORGIAST_JOB = oldJob; }
  const report = { at: new Date().toISOString(), sample: selected.length, batchSize, batches: Math.ceil(selected.length / batchSize),
    ...compareResults(selected, results) };
  const json = JSON.stringify(report, null, 2) + '\n';
  if (out) fs.writeFileSync(out, json);
  return report;
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2), value = flag => args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
  verify({ sample: Number(value('--sample') || 40), batchSize: Number(value('--batch-size') || 20), out: value('--out') })
    .then(report => console.log(JSON.stringify(report))).catch(error => { console.error(error.message); process.exitCode = 1; });
}
