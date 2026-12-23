import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCursorUsagePace } from './cursor-usage-pace.mjs';
import { cursorUsagePaceTxtPath } from './lib/cursor-usage-pace.mjs';

test('CLI は引数の％で1行を書き、遅れなら fill する', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cursor-pace-cli-'));
  const now = Date.parse('2026-11-21T23:17:00+09:00');
  const result = await runCursorUsagePace({
    home,
    now,
    args: ['--cursor-models', '5', '--other-models', '1', '--source', 'owner-report'],
  });
  assert.equal(result.decision, 'behind');
  assert.equal(result.fill, true);
  assert.equal(fs.readFileSync(cursorUsagePaceTxtPath(home), 'utf8').trim(), result.line);
  assert.match(result.line, /取得:owner-report/);
});

test('公式APIが取れないときは％なしで unknown と書き、引数が無いと推測しない', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cursor-pace-cli-missing-'));
  const now = Date.parse('2026-11-21T23:17:00+09:00');
  const result = await runCursorUsagePace({
    home,
    now,
    fetchPlanImpl: async () => ({ ok: false, source: 'unavailable' }),
  });
  assert.equal(result.decision, 'unknown');
  assert.equal(result.fill, false);
  assert.match(result.line, /Cursor Models —%/);
  assert.match(fs.readFileSync(cursorUsagePaceTxtPath(home), 'utf8'), /判定:未取得/);
});

test('従量額を表示・JSON記録し、額指定だけでも従量ありとして停止する', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cursor-pace-cli-demand-'));
  const result = await runCursorUsagePace({
    home,
    now: Date.parse('2026-11-21T23:17:00+09:00'),
    args: ['--on-demand-usd', '207.85', '--on-demand-limit-usd', '300'],
    fetchPlanImpl: async () => ({ ok: false, source: 'unavailable' }),
  });
  assert.equal(result.halt, true);
  assert.equal(result.fill, false);
  assert.match(result.line, /従量:あり（止めて通知） \$207\.85\/\$300/);
  const state = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'cursor-usage-pace-state.json'), 'utf8'));
  assert.equal(state.onDemandUsd, 207.85);
  assert.equal(state.onDemandLimitUsd, 300);
});

test('周期引数なしで既定周期外なら周期を自動更新する', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cursor-pace-cli-cycle-'));
  const result = await runCursorUsagePace({
    home,
    now: Date.parse('2026-12-20T12:00:00+09:00'),
    args: ['--cursor-models', '5', '--other-models', '1'],
  });
  assert.match(result.line, /周期 2026-12-18〜2027-01-18/);
});
