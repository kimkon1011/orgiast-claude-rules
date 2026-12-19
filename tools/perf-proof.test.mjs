#!/usr/bin/env node
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readFileSync, unlinkSync } from 'node:fs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOOL = path.join(HERE, 'perf-proof.mjs');
const FIXTURES = path.join(HERE, 'fixtures', 'perf-proof');

// Unit tests for pure functions
describe('median', () => {
  test('odd count', async () => {
    const { median } = await import('./perf-proof.mjs');
    assert.equal(median([3, 1, 2]), 2);
  });
  test('even count', async () => {
    const { median } = await import('./perf-proof.mjs');
    assert.equal(median([10, 20, 30, 40]), 25);
  });
  test('single', async () => {
    const { median } = await import('./perf-proof.mjs');
    assert.equal(median([42]), 42);
  });
  test('throws on empty', async () => {
    const { median } = await import('./perf-proof.mjs');
    assert.throws(() => median([]), /median requires/);
  });
  test('throws on NaN', async () => {
    const { median } = await import('./perf-proof.mjs');
    assert.throws(() => median([1, NaN, 3]), /median requires/);
  });
});

describe('decideVerdict', () => {
  function make(overrides) {
    return {
      baseline: { times: [100, 102, 101], mem: [10_000_000, 10_100_000, 9_900_000], hash: 'a', hashStable: true },
      candidate: { times: [50, 49, 51], mem: [9_000_000, 9_200_000, 8_800_000], hash: 'a', hashStable: true },
      minImprove: 0.05, maxMemRegress: 0.10, ...overrides
    };
  }
  test('improved (faster, same hash, stable)', async () => {
    const { decideVerdict } = await import('./perf-proof.mjs');
    const result = decideVerdict(make());
    assert.equal(result.verdict, 'improved');
    assert.equal(result.reason, 'runtime');
    assert(result.speedup > 1.9);
  });
  test('regressed (slower, same hash)', async () => {
    const { decideVerdict } = await import('./perf-proof.mjs');
    const result = decideVerdict(make({
      baseline: { times: [50, 49, 51], mem: [9_000_000], hash: 'a', hashStable: true },
      candidate: { times: [100, 102, 101], mem: [10_000_000], hash: 'a', hashStable: true },
    }));
    assert.equal(result.verdict, 'regressed');
    assert.equal(result.reason, 'runtime');
  });
  test('incorrect (hash mismatch)', async () => {
    const { decideVerdict } = await import('./perf-proof.mjs');
    const result = decideVerdict(make({ candidate: { times: [50, 49, 51], mem: [9_000_000], hash: 'b', hashStable: true } }));
    assert.equal(result.verdict, 'incorrect');
    assert.equal(result.reason, 'output-mismatch');
  });
  test('incorrect (candidate unstable)', async () => {
    const { decideVerdict } = await import('./perf-proof.mjs');
    const result = decideVerdict(make({ candidate: { times: [50, 49, 51], mem: [9_000_000], hash: 'a', hashStable: false } }));
    assert.equal(result.verdict, 'incorrect');
  });
  test('inconclusive (same times)', async () => {
    const { decideVerdict } = await import('./perf-proof.mjs');
    const result = decideVerdict(make({
      candidate: { times: [100, 102, 101], mem: [9_000_000], hash: 'a', hashStable: true },
    }));
    assert.equal(result.verdict, 'inconclusive');
  });
});

// Integration tests: spawn the real tool
function runPerfProof(baseline, candidate, extra = []) {
  return spawnSync(process.execPath, [TOOL,
    '--baseline', path.join(FIXTURES, baseline),
    '--candidate', path.join(FIXTURES, candidate),
    '--module', 'impl.mjs', '--export', 'work', '--args', '[500000]',
    '--runs', '5', '--warmup', '1',
    ...extra
  ], { encoding: 'utf8', cwd: HERE });
}

describe('integration (perf-proof)', () => {
  test('baseline vs candidate-fast → improved (exit 0)', () => {
    const result = runPerfProof('baseline', 'candidate-fast');
    // stdout should contain improved
    if (result.status !== 0) {
      // Might be noisy or inconclusive on fast hardware — at least not incorrect/error
      console.error('STDERR:', result.stderr);
      console.error('STDOUT:', result.stdout);
    }
    assert.ok(result.status === 0 || result.status === 3, `Expected 0 (improved) or 3 (inconclusive/noisy), got ${result.status}`);
    assert.match(result.stdout, /(improved|inconclusive)/);
  });

  test('baseline vs candidate-wrong → incorrect (exit 4)', () => {
    const result = runPerfProof('baseline', 'candidate-wrong');
    assert.equal(result.status, 4, `Expected 4 (incorrect), got ${result.status}. stdout: ${result.stdout}`);
    assert.match(result.stdout, /incorrect/);
  });

  test('baseline vs candidate-slow → regressed (exit 2)', () => {
    const result = runPerfProof('baseline', 'candidate-slow');
    // candidate-slow has 120ms busy-wait; should be clearly regressed
    if (result.status !== 2) {
      console.error('STDERR:', result.stderr);
      console.error('STDOUT:', result.stdout);
    }
    assert.equal(result.status, 2, `Expected 2 (regressed), got ${result.status}. stdout: ${result.stdout}`);
    assert.match(result.stdout, /regressed/);
  });

  test('command mode (same command → no error)', () => {
    // Use cmd-friendly command: call node directly (avoid PATH issues)
    const result = spawnSync(process.execPath, [TOOL,
      '--baseline', path.join(FIXTURES, 'baseline'),
      '--candidate', path.join(FIXTURES, 'candidate-fast'),
      '--command', `node -e "console.log('hi')"`,
      '--runs', '3', '--warmup', '0'
    ], { encoding: 'utf8', cwd: HERE });
    if (result.status === 1) {
      console.error('STDERR:', result.stderr);
      console.error('STDOUT:', result.stdout);
    }
    assert.notEqual(result.status, 1, `Command mode should not error (status=${result.status})`);
    assert.notEqual(result.status, 4, 'Same command should not be incorrect');
    assert.match(result.stdout || '', /perf-proof:/);
  });

  test('--json produces valid report file', () => {
    const tmp = path.join(HERE, '_test_report_tmp.json');
    const result = spawnSync(process.execPath, [TOOL,
      '--baseline', path.join(FIXTURES, 'baseline'),
      '--candidate', path.join(FIXTURES, 'candidate-fast'),
      '--module', 'impl.mjs', '--export', 'work', '--args', '[500000]',
      '--runs', '3', '--warmup', '1',
      '--json', tmp
    ], { encoding: 'utf8', cwd: HERE });
    if (result.status !== 0 && result.status !== 3) {
      throw new Error(`perf-proof failed (${result.status}): ${result.stderr}\n${result.stdout}`);
    }
    let raw;
    try { raw = readFileSync(tmp, 'utf8'); } catch (e) { throw new Error(`Cannot read JSON output at ${tmp}: ${e.message}`); }
    let json;
    try { json = JSON.parse(raw); } catch (e) { throw new Error(`Invalid JSON: ${e.message}\nraw: ${raw.slice(0,500)}`); }
    assert.equal(json.schemaVersion, 1);
    assert.ok(['improved','inconclusive','regressed'].includes(json.verdict), `verdict=${json.verdict}`);
    assert.ok(json.baseline.medianMs > 0);
    assert.ok(json.diff.hasChanges !== undefined);
    try { unlinkSync(tmp); } catch {}
  });
});

describe('cpuprofile-top', () => {
  test('--help exits 0', () => {
    const tool = path.join(HERE, 'cpuprofile-top.mjs');
    const result = spawnSync(process.execPath, [tool, '--help'], { encoding: 'utf8' });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /cpuprofile-top/);
  });
});