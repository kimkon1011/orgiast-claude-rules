#!/usr/bin/env node
/**
 * Compare isolated copies (Node 24.14+, Git; no dependencies).
 * node tools/perf-proof.mjs --baseline <dir> --candidate <dir>
 *   --module impl.mjs --export work --args '[40000]' --runs 5 --warmup 1
 * Or use --command '<cmd>' instead of --module/--export/--args.
 * Options: --min-improve 0.05 --max-mem-regress 0.10 --show-diff --json report.json
 * Every invocation uses a fresh child; warmups are discarded child invocations,
 * not JIT warmups within measured processes. Commands include startup time.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpath, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';

export function median(values) {
  if (!values.length || values.some(v => !Number.isFinite(v))) {
    throw new Error('median requires nonempty finite numbers');
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const memoryMedian = values => {
  const known = values.filter(v => v !== null && Number.isFinite(v));
  return known.length ? median(known) : null;
};

export function decideVerdict({ baseline, candidate, minImprove, maxMemRegress }) {
  const b = median(baseline.times), c = median(candidate.times);
  const bm = memoryMedian(baseline.mem), cm = memoryMedian(candidate.mem);
  const runtimeRatio = c / b;
  const memRatio = bm > 0 && cm !== null ? cm / bm : null;
  const noisy = side => (Math.max(...side.times) - Math.min(...side.times)) / median(side.times) > 0.5;
  let verdict = 'inconclusive', reason = 'insufficient-improvement';
  if (baseline.hash !== candidate.hash || !baseline.hashStable || !candidate.hashStable) {
    verdict = 'incorrect'; reason = 'output-mismatch';
  } else if (noisy(baseline) || noisy(candidate)) {
    reason = 'noisy';
  } else if (memRatio !== null && memRatio > 1 + maxMemRegress && cm - bm > 4 * 1024 ** 2) {
    verdict = 'regressed'; reason = 'memory';
  } else if (runtimeRatio <= 1 - minImprove) {
    verdict = 'improved'; reason = 'runtime';
  } else if (runtimeRatio >= 1 + minImprove) {
    verdict = 'regressed'; reason = 'runtime';
  }
  return { verdict, reason, baselineMedianMs: b, candidateMedianMs: c,
    runtimeRatio, memRatio, speedup: b / c };
}

function capture(executable, args, cwd) {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const child = spawn(executable, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const stdout = [], stderr = [];
    child.stdout.on('data', chunk => stdout.push(chunk));
    child.stderr.on('data', chunk => stderr.push(chunk));
    child.on('error', reject);
    child.on('close', (code, signal) => resolve({ code, signal,
      wallMs: performance.now() - start, stdout: Buffer.concat(stdout),
      stderr: Buffer.concat(stderr).toString('utf8').slice(0, 2000) }));
  });
}

const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function internalRun(options) {
  let measurement;
  try {
    const args = JSON.parse(options.args ?? '[]');
    if (!Array.isArray(args)) throw new Error('--args must be a JSON array');
    if (!options.module || !path.isAbsolute(options.module)) throw new Error('--module must be absolute');
    const mod = await import(pathToFileURL(options.module).href);
    const fn = mod[options.export];
    if (typeof fn !== 'function') throw new Error(`Missing function export: ${options.export}`);
    if (global.gc) global.gc();
    const before = process.memoryUsage();
    const t0 = performance.now();
    const result = await fn(...args);
    const wallMs = performance.now() - t0;
    const after = process.memoryUsage();
    const serialized = JSON.stringify(result);
    if (serialized === undefined) throw new Error('Result is not JSON serializable');
    measurement = { ok: true, wallMs, rssBefore: before.rss, rssAfter: after.rss,
      heapUsedBefore: before.heapUsed, heapUsedAfter: after.heapUsed,
      resultHash: hash(serialized), resultBytes: Buffer.byteLength(serialized) };
  } catch (error) {
    measurement = { ok: false, error: error.message };
  }
  // A leading newline also handles target code that writes without a newline.
  process.stdout.write(`\nPERF_RESULT ${JSON.stringify(measurement)}\n`);
}

function numberOption(options, key, fallback, integer = false) {
  const n = options[key] === undefined ? fallback : Number(options[key]);
  if (options[key] === '' || !Number.isFinite(n) || n < 0 || (integer && !Number.isSafeInteger(n))) {
    throw new Error(`--${key} must be a nonnegative ${integer ? 'integer' : 'number'}`);
  }
  return n;
}

async function modulePath(dir, relative) {
  if (path.isAbsolute(relative)) throw new Error('--module must be relative');
  const absolute = await realpath(path.resolve(dir, relative));
  const rel = path.relative(dir, absolute);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error('--module must stay within each work directory');
  }
  return absolute;
}

async function getDiff(baseline, candidate) {
  const run = async format => {
    const result = await capture('git', ['diff', '--no-index', '--no-ext-diff', '--no-textconv',
      '--no-color', format, '--', baseline, candidate]);
    if (result.code !== 0 && result.code !== 1) throw new Error(`git diff failed: ${result.stderr}`);
    return result;
  };
  const stat = await run('--stat');
  const patch = await run('--patch');
  return { hasChanges: stat.code === 1, stat: stat.stdout.toString('utf8'), patch: patch.stdout.toString('utf8') };
}

async function main() {
  try {
    const strings = ['baseline', 'candidate', 'module', 'export', 'args', 'command', 'runs',
      'warmup', 'min-improve', 'max-mem-regress', 'json'];
    const { values: options } = parseArgs({ options: {
      ...Object.fromEntries(strings.map(key => [key, { type: 'string' }])),
      'show-diff': { type: 'boolean' }, 'internal-run': { type: 'boolean' }
    } });
    if (options['internal-run']) { await internalRun(options); return; }
    if (!options.baseline || !options.candidate) throw new Error('Required: --baseline <dir> --candidate <dir>');
    const mode = options.command !== undefined ? 'command' : 'module';
    if (mode === 'command' && (!options.command.trim() || ['module', 'export', 'args'].some(k => options[k] !== undefined))) {
      throw new Error('--command cannot be combined with --module/--export/--args');
    }
    if (mode === 'module' && (!options.module || !options.export)) throw new Error('Required: --module <relpath> --export <fn> or --command <cmd>');
    const args = JSON.parse(options.args ?? '[]');
    if (!Array.isArray(args)) throw new Error('--args must be a JSON array');
    const runs = Math.max(3, numberOption(options, 'runs', 5, true));
    const warmup = numberOption(options, 'warmup', 1, true);
    const minImprove = numberOption(options, 'min-improve', 0.05);
    const maxMemRegress = numberOption(options, 'max-mem-regress', 0.10);
    const dirs = await Promise.all([options.baseline, options.candidate].map(async dir => {
      const resolved = await realpath(dir);
      if (!(await stat(resolved)).isDirectory()) throw new Error(`Not a directory: ${dir}`);
      return resolved;
    }));
    if (dirs[0] === dirs[1]) throw new Error('Use two isolated work directories');
    const modules = mode === 'module' ? await Promise.all(dirs.map(dir => modulePath(dir, options.module))) : [];
    const diff = await getDiff(...dirs);
    const samples = [[], []];
    async function run(index) {
      const result = mode === 'module'
        ? await capture(process.execPath, ['--expose-gc', fileURLToPath(import.meta.url), '--internal-run',
          '--module', modules[index], '--export', options.export, '--args', JSON.stringify(args)], dirs[index])
        : await capture(process.platform === 'win32' ? 'cmd.exe' : '/bin/sh',
          process.platform === 'win32' ? ['/d', '/s', '/c', options.command] : ['-c', options.command], dirs[index]);
      if (result.code !== 0) throw new Error(`Child failed (${result.code ?? result.signal}): ${result.stderr}`);
      if (mode === 'command') return { wallMs: result.wallMs, rssAfter: null,
        resultHash: hash(result.stdout), resultBytes: result.stdout.length, stderr: result.stderr };
      const lines = [...result.stdout.toString('utf8').matchAll(/^PERF_RESULT (.+)$/gm)];
      if (!lines.length) throw new Error('Child did not emit PERF_RESULT');
      const measurement = JSON.parse(lines.at(-1)[1]);
      if (!measurement.ok) throw new Error(`Module failed: ${measurement.error}`);
      return { ...measurement, stderr: result.stderr };
    }
    // Alternate order to reduce systematic drift; never benchmark concurrently.
    for (let i = 0; i < warmup + runs; i++) {
      for (const index of i % 2 ? [1, 0] : [0, 1]) {
        const sample = await run(index);
        if (i >= warmup) samples[index].push(sample);
      }
    }
    const aggregates = samples.map(values => ({ times: values.map(v => v.wallMs),
      mem: values.map(v => v.rssAfter ?? null), hash: values[0].resultHash,
      hashStable: values.every(v => v.resultHash === values[0].resultHash) }));
    const decision = decideVerdict({ baseline: aggregates[0], candidate: aggregates[1], minImprove, maxMemRegress });
    const summaries = aggregates.map((side, i) => ({ dir: dirs[i], medianMs: median(side.times),
      minMs: Math.min(...side.times), maxMs: Math.max(...side.times), memMedian: memoryMedian(side.mem), hash: side.hash,
      hashStable: side.hashStable, samples: samples[i] }));
    const { baselineMedianMs, candidateMedianMs, ...verdict } = decision;
    const report = { schemaVersion: 1, mode, runs, warmup, baseline: summaries[0], candidate: summaries[1],
      ...verdict, correct: aggregates[0].hashStable && aggregates[1].hashStable && aggregates[0].hash === aggregates[1].hash,
      diff, createdAt: new Date().toISOString() };
    if (options.json) await writeFile(options.json, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`perf-proof: ${decision.verdict} (${decision.reason})`);
    for (const [i, label] of ['baseline ', 'candidate'].entries()) {
      const s = summaries[i];
      console.log(`  ${label}: median ${s.medianMs.toFixed(3)}ms  (min ${s.minMs.toFixed(3)} max ${s.maxMs.toFixed(3)})  hash ${s.hash.slice(0, 12)}`);
    }
    console.log(`  speedup  : ${decision.speedup.toFixed(2)}x   runtimeRatio ${decision.runtimeRatio.toFixed(3)}   memRatio ${decision.memRatio?.toFixed(3) ?? 'n/a'}`);
    console.log(`  diff     : ${diff.stat.trim().split('\n')[0] || 'no changes'}`);
    if (options['show-diff']) console.log(diff.patch);
    console.log(decision.verdict === 'improved' ? 'apply: diff を確認し、candidate の変更だけを適用する' : 'apply: しない（証拠不足）');
    process.exitCode = { improved: 0, regressed: 2, inconclusive: 3, incorrect: 4 }[decision.verdict];
  } catch (error) {
    console.error(`perf-proof: ${error.message}`);
    process.exitCode = 1;
  }
}

if (isEntry(import.meta.url)) main();
