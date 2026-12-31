import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { recordRepair } from './lane-repair-log.mjs';

const stubNotify = async () => ({ delivered: 'none' });
const NOW = 1_700_000_000_000;

function makeTempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lane-repair-log-test-'));
}

function setupHealth(home, overrides = {}) {
  const dir = path.join(home, '.claude');
  fs.mkdirSync(dir, { recursive: true });
  const laneState = { alive: false, reason: 'probe_failed:stale', ...overrides };
  fs.writeFileSync(path.join(dir, 'lane-health.json'), JSON.stringify({
    lanes: { 'test-lane': laneState },
  }));
}

function call(home, result, extra = {}) {
  return recordRepair({
    lane: 'test-lane', tried: 'test', result, home, now: NOW, notify: stubNotify, ...extra,
  });
}

describe('recordRepair reason resolution', () => {
  it('probe_failed:stale + probeReason → unfixable succeeds', async (t) => {
    const home = makeTempHome();
    t.after(() => fs.rmSync(home, { recursive: true }));
    setupHealth(home, { reason: 'probe_failed:stale', probeReason: 'dead:physical_operation' });

    const row = await call(home, 'unfixable');
    assert.equal(row.result, 'unfixable');

    // Verify lane-repair-log.jsonl was written
    const jsonl = fs.readFileSync(path.join(home, '.claude/lane-repair-log.jsonl'), 'utf8').trim();
    assert.ok(jsonl);
    assert.equal(JSON.parse(jsonl).result, 'unfixable');
  });

  it('probe_failed (no :stale suffix) + probeReason → unfixable succeeds', async (t) => {
    const home = makeTempHome();
    t.after(() => fs.rmSync(home, { recursive: true }));
    setupHealth(home, { reason: 'probe_failed', probeReason: 'dead:physical_operation' });

    const row = await call(home, 'unfixable');
    assert.equal(row.result, 'unfixable');
  });

  it('probe_failed:stale without probeReason → throws 原因が未分類', async (t) => {
    const home = makeTempHome();
    t.after(() => fs.rmSync(home, { recursive: true }));
    setupHealth(home, { reason: 'probe_failed:stale', error: 'some other error' });

    await assert.rejects(
      () => call(home, 'unfixable'),
      /原因が未分類/,
    );
  });

  it('billing without probeReason → unfixable succeeds', async (t) => {
    const home = makeTempHome();
    t.after(() => fs.rmSync(home, { recursive: true }));
    setupHealth(home, { reason: 'billing' });

    const row = await call(home, 'unfixable');
    assert.equal(row.result, 'unfixable');
  });

  it('fixed with unclassified reason succeeds', async (t) => {
    const home = makeTempHome();
    t.after(() => fs.rmSync(home, { recursive: true }));
    setupHealth(home, { reason: 'probe_failed:stale' });

    const row = await call(home, 'fixed');
    assert.equal(row.result, 'fixed');
  });
});
