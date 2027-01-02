import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import test from 'node:test';
import { aggregateRoutineUsage, comparePlans, markdown, writeRoutineUsage } from './routine-usage-weekly.mjs';

test('PC×job別に7日利用と無変化率を集計する', () => {
  const now = Date.parse('2026-11-25T00:00:00Z');
  const data = aggregateRoutineUsage({ now, host: 'pc1', usageRows: [{ t: '2026-11-24T00:00:00Z', job: 'watch', in: 10, out: 2, usd: .1 }], runRows: [{ t: '2026-11-24T00:00:00Z', host: 'pc1', job: 'watch', changed: false }] });
  assert.equal(data[0].llmCalls, 1); assert.equal(data[0].noChangeRate, 1); assert.match(markdown(data), /watch/);
});

test('Markdownを所定ファイルへ書く', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'routine-usage-')); fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  const result = await writeRoutineUsage({ home, includeFleet: false });
  assert.equal(fs.existsSync(result.file), true);
});

test('週合計から月額推定額とプラン比較結果を返す', () => {
  const comparison = comparePlans(30);
  assert.equal(comparison.weeklyUsd, 30);
  assert.equal(comparison.monthlyEstimate, 120);
  assert.deepEqual(comparison.plans, [
    { name: 'Pro', monthlyUsd: 20, ratio: 6, fits: false },
    { name: 'Max', monthlyUsd: 100, ratio: 1.2, fits: false },
    { name: 'Ultra', monthlyUsd: 200, ratio: 0.6, fits: true }
  ]);
});

test('Markdownに全PC・全job合計のプラン比較表を含む', () => {
  const output = markdown([
    { pc: 'pc1', job: 'watch', llmCalls: 1, inputTokens: 10, outputTokens: 2, usd: 2, runs: 1, noChangeRate: 0 },
    { pc: 'pc2', job: 'report', llmCalls: 1, inputTokens: 20, outputTokens: 4, usd: 3, runs: 1, noChangeRate: 0 }
  ]);
  assert.match(output, /## プラン比較（月額推定）/);
  assert.match(output, /\| Pro \| \$20\.00 \| \$20\.00 \| 100\.0% \| 収まる \|/);
  assert.match(output, /\| Max \| \$100\.00 \| \$20\.00 \| 20\.0% \| 収まる \|/);
  assert.match(output, /\| Ultra \| \$200\.00 \| \$20\.00 \| 10\.0% \| 収まる \|/);
});
