#!/usr/bin/env node
/** node tools/cpuprofile-top.mjs <file.cpuprofile> [--top 10] [--json] */
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';

async function main() {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true,
      options: { top: { type: 'string', default: '10' }, json: { type: 'boolean' }, help: { type: 'boolean' } } });
    if (values.help) { console.log('Usage: cpuprofile-top.mjs <file.cpuprofile> [--top 10] [--json]'); return; }
    if (positionals.length !== 1) throw new Error('Usage: cpuprofile-top.mjs <file.cpuprofile> [--top 10] [--json]');
    const top = Number(values.top);
    if (!Number.isSafeInteger(top) || top < 1) throw new Error('--top must be a positive integer');
    const profile = JSON.parse(await readFile(positionals[0], 'utf8'));
    if (!profile || !Array.isArray(profile.nodes) || !Array.isArray(profile.samples) || !Array.isArray(profile.timeDeltas)) {
      throw new Error('Invalid CPU profile: nodes, samples and timeDeltas must be arrays');
    }
    const nodes = new Map();
    for (const node of profile.nodes) {
      if (!node || !Number.isInteger(node.id) || !node.callFrame || nodes.has(node.id)) throw new Error('Invalid CPU profile node');
      const { functionName, url, lineNumber } = node.callFrame;
      if (typeof functionName !== 'string' || typeof url !== 'string' || !Number.isInteger(lineNumber)) throw new Error('Invalid callFrame');
      nodes.set(node.id, { functionName, url, lineNumber, selfMs: 0 });
    }
    let totalMs = 0;
    for (let i = 0; i < profile.samples.length; i++) {
      const node = nodes.get(profile.samples[i]);
      const delta = profile.timeDeltas[i] ?? 0;
      if (!node || !Number.isFinite(delta) || delta < 0) throw new Error('Invalid sample or timeDelta');
      node.selfMs += delta / 1000;
      totalMs += delta / 1000;
    }
    const rows = [...nodes.values()].sort((a, b) => b.selfMs - a.selfMs).slice(0, top)
      .map(node => ({ ...node, percent: totalMs ? node.selfMs / totalMs * 100 : 0 }));
    if (values.json) console.log(JSON.stringify(rows, null, 2));
    else {
      console.log('        ms        %  functionName  url:line');
      for (const row of rows) {
        console.log(`${row.selfMs.toFixed(3).padStart(10)} ${row.percent.toFixed(2).padStart(8)}  ${row.functionName || '(anonymous)'}  ${row.url}:${row.lineNumber + 1}`);
      }
    }
  } catch (error) {
    console.error(`cpuprofile-top: ${error.message}`);
    process.exitCode = 1;
  }
}

if (isEntry(import.meta.url)) main();
