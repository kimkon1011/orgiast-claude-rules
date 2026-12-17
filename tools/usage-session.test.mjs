import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { recordUsage, weeklyAggregation, comparePlans, formatMarkdown, formatJson } from './usage-session.mjs';

const cliFile = fileURLToPath(new URL('./usage-session.mjs', import.meta.url));

function tmpHome() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-session-'));
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  return dir;
}

function writeFixture(home, records) {
  const file = path.join(home, '.claude', 'usage-sessions.jsonl');
  for (const r of records) {
    fs.appendFileSync(file, JSON.stringify(r) + '\n', 'utf8');
  }
}

test('recordUsage records a new session', () => {
  const home = tmpHome();
  const result = recordUsage({ sid: 'test-001', usd: 1.5, pc: 'pc1', job: 'test', memo: 'first', home });
  assert.equal(result.recorded, true);
  assert.equal(result.row.sid, 'test-001');
  assert.equal(result.row.usd, 1.5);
  assert.equal(result.row.pc, 'pc1');
  assert.equal(result.row.job, 'test');
  assert.equal(result.row.memo, 'first');
  assert.ok(typeof result.row.t === 'string');
});

test('recordUsage rejects duplicate sid', () => {
  const home = tmpHome();
  const first = recordUsage({ sid: 'dup-001', usd: 1.0, home });
  assert.equal(first.recorded, true);
  const second = recordUsage({ sid: 'dup-001', usd: 2.0, home });
  assert.equal(second.recorded, false);
  assert.ok(second.error.includes('duplicate'));
});

test('recordUsage validates sid', () => {
  const home = tmpHome();
  const empty = recordUsage({ sid: '', usd: 1.0, home });
  assert.equal(empty.recorded, false);
  assert.equal(empty.error, 'sid is required');
  const missing = recordUsage({ usd: 1.0, home });
  assert.equal(missing.recorded, false);
  assert.equal(missing.error, 'sid is required');
  const whitespace = recordUsage({ sid: '   ', usd: 1.0, home });
  assert.equal(whitespace.recorded, false);
});

test('recordUsage validates usd', () => {
  const home = tmpHome();
  const neg = recordUsage({ sid: 'v-001', usd: -1, home });
  assert.equal(neg.recorded, false);
  const nan = recordUsage({ sid: 'v-002', usd: NaN, home });
  assert.equal(nan.recorded, false);
  const inf = recordUsage({ sid: 'v-003', usd: Infinity, home });
  assert.equal(inf.recorded, false);
});

test('recordUsage validates descriptive fields', () => {
  const home = tmpHome();
  assert.equal(recordUsage({ sid: 'pc', usd: 1, pc: ' ', home }).error, 'pc must be a non-empty string');
  assert.equal(recordUsage({ sid: 'job', usd: 1, job: '', home }).error, 'job must be a non-empty string');
  assert.equal(recordUsage({ sid: 'memo', usd: 1, memo: 123, home }).error, 'memo must be a string');
  assert.equal(recordUsage({ sid: 'date', usd: 1, now: 'invalid', home }).error, 'now must be a valid date');
});

test('recordUsage accepts zero usd', () => {
  const home = tmpHome();
  const result = recordUsage({ sid: 'zero-001', usd: 0, home });
  assert.equal(result.recorded, true);
  assert.equal(result.row.usd, 0);
});

test('weeklyAggregation respects 7-day boundary', () => {
  const home = tmpHome();
  const now = Date.parse('2026-12-17T00:00:00Z');
  // Within 7 days
  writeFixture(home, [
    { t: '2026-12-16T00:00:00Z', pc: 'pc1', job: 'test', sid: 'w1', usd: 2.0, memo: '' },
    { t: '2026-12-15T00:00:00Z', pc: 'pc2', job: 'report', sid: 'w2', usd: 3.5, memo: '' },
    // Exactly at boundary (now - 7 days)
    { t: '2026-12-10T00:00:00Z', pc: 'pc1', job: 'test', sid: 'w3', usd: 1.0, memo: '' },
    // Outside 7 days
    { t: '2026-12-09T00:00:00Z', pc: 'pc1', job: 'old', sid: 'w4', usd: 99.0, memo: '' },
    { t: '2026-12-01T00:00:00Z', pc: 'pc1', job: 'old', sid: 'w5', usd: 5.0, memo: '' },
    // Future timestamps are not part of the past seven days.
    { t: '2026-12-18T00:00:00Z', pc: 'pc1', job: 'future', sid: 'w6', usd: 50.0, memo: '' }
  ]);
  const weekly = weeklyAggregation({ home, now });
  assert.equal(weekly.count, 3);
  assert.equal(weekly.total, 6.5);
});

test('weeklyAggregation returns zero for empty file', () => {
  const home = tmpHome();
  const weekly = weeklyAggregation({ home });
  assert.equal(weekly.count, 0);
  assert.equal(weekly.total, 0);
});

test('weeklyAggregation returns zero for nonexistent file', () => {
  const home = tmpHome();
  // No .claude/usage-sessions.jsonl created
  const weekly = weeklyAggregation({ home });
  assert.equal(weekly.count, 0);
  assert.equal(weekly.total, 0);
});

test('comparePlans calculates correctly', () => {
  const result = comparePlans(30);
  assert.equal(result.weeklyUsd, 30);
  assert.equal(result.monthlyEstimate, 120);
  assert.equal(result.plans.length, 3);
  // Pro: 120/20 = 6 (600%), does not fit
  assert.equal(result.plans[0].name, 'Pro');
  assert.equal(result.plans[0].monthlyUsd, 20);
  assert.equal(result.plans[0].ratio, 6);
  assert.equal(result.plans[0].fits, false);
  // Max: 120/100 = 1.2 (120%), does not fit
  assert.equal(result.plans[1].name, 'Max');
  assert.equal(result.plans[1].ratio, 1.2);
  assert.equal(result.plans[1].fits, false);
  // Ultra: 120/200 = 0.6 (60%), fits
  assert.equal(result.plans[2].name, 'Ultra');
  assert.equal(result.plans[2].ratio, 0.6);
  assert.equal(result.plans[2].fits, true);
});

test('comparePlans with zero weekly', () => {
  const result = comparePlans(0);
  assert.equal(result.monthlyEstimate, 0);
  for (const plan of result.plans) {
    assert.equal(plan.ratio, 0);
    assert.equal(plan.fits, true);
  }
});

test('comparePlans with exact plan boundary', () => {
  // $25/week = $100/month = Max exactly
  const result = comparePlans(25);
  assert.equal(result.monthlyEstimate, 100);
  assert.equal(result.plans[0].fits, false); // Pro: 500%
  assert.equal(result.plans[1].fits, true);  // Max: 100% exactly
  assert.equal(result.plans[2].fits, true);  // Ultra: 50%
});

test('formatMarkdown includes plan comparison', () => {
  const weekly = {
    rows: [
      { t: '2026-12-16T00:00:00Z', pc: 'pc1', job: 'test', sid: 's1', usd: 2.0, memo: 'note' }
    ],
    total: 2.0,
    count: 1,
    since: '2026-12-10T00:00:00.000Z',
    to: '2026-12-17T00:00:00.000Z'
  };
  const comparison = {
    weeklyUsd: 2.0,
    monthlyEstimate: 8.0,
    plans: [
      { name: 'Pro', monthlyUsd: 20, ratio: 0.4, fits: true },
      { name: 'Max', monthlyUsd: 100, ratio: 0.08, fits: true },
      { name: 'Ultra', monthlyUsd: 200, ratio: 0.04, fits: true }
    ]
  };
  const md = formatMarkdown(weekly, comparison);
  assert.match(md, /# Usage Sessions/);
  assert.match(md, /## プラン比較/);
  assert.match(md, /\| Pro \| \$20\.00 \| \$8\.00 \| 40\.0% \| 収まる \|/);
  assert.match(md, /\| Max \| \$100\.00 \| \$8\.00 \| 8\.0% \| 収まる \|/);
  assert.match(md, /\| Ultra \| \$200\.00 \| \$8\.00 \| 4\.0% \| 収まる \|/);
  assert.match(md, /\| s1 \|/);
  assert.match(md, /\| note \|/);
});

test('formatMarkdown escapes user-entered table cells', () => {
  const weekly = {
    rows: [{ t: '2026-12-16T00:00:00Z', pc: 'pc|1', job: 'line\nbreak', sid: 's|1', usd: 1, memo: 'a|b' }],
    total: 1,
    count: 1,
    since: '2026-12-10T00:00:00.000Z',
    to: '2026-12-17T00:00:00.000Z'
  };
  const md = formatMarkdown(weekly, comparePlans(1));
  assert.match(md, /pc\\\|1/);
  assert.match(md, /line break/);
  assert.match(md, /s\\\|1/);
  assert.match(md, /a\\\|b/);
});

test('formatMarkdown with over-budget plan', () => {
  const weekly = {
    rows: [
      { t: '2026-12-16T00:00:00Z', pc: 'pc1', job: 'dev', sid: 's1', usd: 30, memo: '' }
    ],
    total: 30,
    count: 1,
    since: '2026-12-10T00:00:00.000Z',
    to: '2026-12-17T00:00:00.000Z'
  };
  const comparison = comparePlans(30);
  const md = formatMarkdown(weekly, comparison);
  assert.match(md, /\| Pro \|.*\| 600\.0% \| 超過 \|/);
  assert.match(md, /\| Max \|.*\| 120\.0% \| 超過 \|/);
  assert.match(md, /\| Ultra \|.*\| 60\.0% \| 収まる \|/);
});

test('formatJson returns valid JSON with correct structure', () => {
  const weekly = {
    rows: [
      { t: '2026-12-16T00:00:00Z', pc: 'pc1', job: 'dev', sid: 's1', usd: 5.0, memo: 'test' }
    ],
    total: 5.0,
    count: 1,
    since: '2026-12-10T00:00:00.000Z',
    to: '2026-12-17T00:00:00.000Z'
  };
  const comparison = {
    weeklyUsd: 5.0,
    monthlyEstimate: 20.0,
    plans: [
      { name: 'Pro', monthlyUsd: 20, ratio: 1.0, fits: true },
      { name: 'Max', monthlyUsd: 100, ratio: 0.2, fits: true },
      { name: 'Ultra', monthlyUsd: 200, ratio: 0.1, fits: true }
    ]
  };
  const json = formatJson(weekly, comparison);
  const parsed = JSON.parse(json);
  assert.equal(parsed.sessions, 1);
  assert.equal(parsed.totalUsd, 5.0);
  assert.equal(parsed.monthlyEstimate, 20.0);
  assert.equal(parsed.plans.length, 3);
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0].sid, 's1');
});

test('formatJson with empty data', () => {
  const weekly = { rows: [], total: 0, count: 0, since: '2026-12-10T00:00:00.000Z', to: '2026-12-17T00:00:00.000Z' };
  const comparison = { weeklyUsd: 0, monthlyEstimate: 0, plans: [] };
  const json = formatJson(weekly, comparison);
  const parsed = JSON.parse(json);
  assert.equal(parsed.sessions, 0);
  assert.equal(parsed.totalUsd, 0);
  assert.equal(parsed.records.length, 0);
});

test('full workflow: record two sessions and aggregate weekly', () => {
  const home = tmpHome();
  const now = Date.parse('2026-12-17T12:00:00Z');

  // Record two sessions
  const r1 = recordUsage({ sid: 'wf-001', usd: 1.25, pc: 'desktop', job: 'dev', memo: 'first', home, now });
  assert.equal(r1.recorded, true);

  const r2 = recordUsage({ sid: 'wf-002', usd: 3.75, pc: 'desktop', job: 'review', home, now });
  assert.equal(r2.recorded, true);

  // Aggregate
  const weekly = weeklyAggregation({ home, now });
  assert.equal(weekly.count, 2);
  assert.equal(weekly.total, 5.0);

  // Compare plans
  const comparison = comparePlans(weekly.total);
  assert.equal(comparison.monthlyEstimate, 20.0);
  assert.equal(comparison.plans[0].fits, true); // Pro: 20 exactly

  // Format as markdown
  const md = formatMarkdown(weekly, comparison);
  assert.match(md, /wf-001/);
  assert.match(md, /wf-002/);
  assert.match(md, /\$20\.00 \| 100\.0%/);
});

test('CLI records once and emits weekly Markdown and JSON', () => {
  const home = tmpHome();
  const env = { ...process.env, ORGIAST_HOME: home };
  const record = spawnSync(process.execPath, [cliFile, 'record', '--sid=cli-001', '--usd=2.5', '--pc=pc-cli', '--job=test', '--memo=manual /usage'], { encoding: 'utf8', env });
  assert.equal(record.status, 0, record.stderr);

  const duplicate = spawnSync(process.execPath, [cliFile, 'record', '--sid=cli-001', '--usd=3'], { encoding: 'utf8', env });
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /duplicate sid/);

  const markdown = spawnSync(process.execPath, [cliFile, 'weekly'], { encoding: 'utf8', env });
  assert.equal(markdown.status, 0, markdown.stderr);
  assert.match(markdown.stdout, /# Usage Sessions（直近7日）/);
  assert.match(markdown.stdout, /cli-001/);
  assert.match(markdown.stdout, /推定月額/);

  const json = spawnSync(process.execPath, [cliFile, 'weekly', '--format=json'], { encoding: 'utf8', env });
  assert.equal(json.status, 0, json.stderr);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.sessions, 1);
  assert.equal(parsed.totalUsd, 2.5);
  assert.equal(parsed.monthlyEstimate, 10);
  assert.equal(parsed.records[0].sid, 'cli-001');
});

test('CLI rejects an unknown weekly format', () => {
  const result = spawnSync(process.execPath, [cliFile, 'weekly', '--format=csv'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /format must be markdown or json/);
});

test('CLI record succeeds with only --sid and --usd, applying defaults', () => {
  const home = tmpHome();
  const env = { ...process.env, ORGIAST_HOME: home };

  // Only required args; pc/job/memo should use defaults
  const result = spawnSync(process.execPath, [cliFile, 'record', '--sid=cli-defaults', '--usd=2.0'], { encoding: 'utf8', env });
  assert.equal(result.status, 0, `stderr: ${result.stderr}`);

  // Verify saved data has default values
  const lines = fs.readFileSync(path.join(home, '.claude', 'usage-sessions.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  const row = JSON.parse(lines[0]);
  assert.equal(row.sid, 'cli-defaults');
  assert.equal(row.usd, 2.0);
  assert.equal(row.job, 'unknown');
  assert.equal(row.memo, '');
  assert.equal(row.pc, os.hostname());
});

test('CLI record with some optional args applies defaults for the rest', () => {
  const home = tmpHome();
  const env = { ...process.env, ORGIAST_HOME: home };

  // Set only pc and memo; job should default to 'unknown'
  const result = spawnSync(process.execPath, [cliFile, 'record', '--sid=cli-partial', '--usd=0.5', '--pc=custom-pc', '--memo=partial test'], { encoding: 'utf8', env });
  assert.equal(result.status, 0, `stderr: ${result.stderr}`);

  const lines = fs.readFileSync(path.join(home, '.claude', 'usage-sessions.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  const row = JSON.parse(lines[0]);
  assert.equal(row.sid, 'cli-partial');
  assert.equal(row.usd, 0.5);
  assert.equal(row.pc, 'custom-pc');
  assert.equal(row.job, 'unknown');
  assert.equal(row.memo, 'partial test');
});
