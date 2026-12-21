import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  loadTargets, classifyTier, stanceFor, conditionCoverage, readinessScore, missingConditions,
  selectSmallPrompts, parseAhrefsPromptCsv, matchMeasurements, buildSnapshot, weeklyDelta,
  appendSnapshot, buildWeeklyReport, formatCheck,
} from './llmo-prompt-tracker.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targets = loadTargets(path.join(root, 'config', 'llmo-prompt-targets.json'));
const conditions = targets.conditions;
const prompt = done => ({ conditions: Object.fromEntries(conditions.map((c, i) => [c.key, { done: done.includes(i) }])) });

describe('tier and stance', () => {
  it('classifies all boundary values', () => {
    const rules = { big: 1000, middle: 200, small: 0 };
    assert.deepEqual([1000, 999, 200, 199, null].map(v => classifyTier(v, rules)), ['big', 'middle', 'middle', 'small', 'small']);
  });
  it('maps stance with safe unknown default', () => {
    assert.equal(stanceFor('branded', targets.policy), 'defend');
    assert.equal(stanceFor('generic', targets.policy), 'attack');
    assert.equal(stanceFor('unknown', targets.policy), 'attack');
  });
});

describe('conditions', () => {
  it('calculates coverage for 0/4, 2/4 and 4/4', () => {
    assert.equal(conditionCoverage(prompt([]), conditions).ratio, 0);
    assert.equal(conditionCoverage(prompt([0, 1]), conditions).ratio, 0.5);
    assert.equal(conditionCoverage(prompt([0, 1, 2, 3]), conditions).ratio, 1);
  });
  it('normalizes weighted readiness', () => {
    assert.equal(readinessScore(prompt([]), conditions), 0);
    assert.equal(readinessScore(prompt([0]), conditions), 30);
    assert.equal(readinessScore(prompt([0, 1, 2, 3]), conditions), 100);
    assert.equal(readinessScore({ conditions: { a: { done: true } } }, [{ key: 'a', weight: 1 }, { key: 'b', weight: 1 }]), 50);
  });
  it('returns only missing keys and labels', () => {
    assert.deepEqual(missingConditions(prompt([0, 2]), conditions).map(x => x.key), ['ownSiteCriteria', 'review']);
  });
});

describe('selection and CSV', () => {
  it('selects generic small prompts in priority order and honors limit', () => {
    const selected = selectSmallPrompts(targets, { limit: 3 });
    assert.equal(selected.length, 3); assert.ok(selected.every(p => p.kind === 'generic' && p.tier === 'small'));
    assert.deepEqual(selected.map(p => p.priority), [1, 2, 3]);
  });
  it('parses both header variants and invalid numbers', () => {
    const a = parseAhrefsPromptCsv('Keyword,Volume,Position,Mentions,URL,Date\nfoo,10,2,3,/a,2026-01-01');
    const b = parseAhrefsPromptCsv('Query,Search volume,Rank,Brand mentions,Target URL,Week\nbar,nope,x,4,/b,2026-W52');
    assert.deepEqual(a[0], { prompt: 'foo', volume: 10, position: 2, mentions: 3, url: '/a', date: '2026-01-01' });
    assert.equal(b[0].volume, null); assert.equal(b[0].position, null); assert.equal(b[0].mentions, 4);
    assert.deepEqual(parseAhrefsPromptCsv(''), []);
  });
  it('reads the sample fixture', () => {
    const rows = parseAhrefsPromptCsv(fs.readFileSync(path.join(root, 'seo/data/llmo-prompt-sample.csv'), 'utf8'));
    assert.equal(rows.length, 5);
  });
  it('matches NFKC, whitespace and case while retaining unmatched rows', () => {
    const custom = { prompts: [{ id: 'x', text: 'Reブース 口コミ' }] };
    const result = matchMeasurements(custom, [{ prompt: 'ｒｅブース　口コミ' }, { prompt: 'other' }]);
    assert.equal(result.matched[0].id, 'x'); assert.equal(result.unmatched.length, 1);
  });
});

describe('snapshots and reports', () => {
  const rows = [{ prompt: targets.prompts[0].text, volume: 110, position: 5, mentions: 2, url: '', date: '' }];
  const current = buildSnapshot(targets, rows, { week: '2026-W52', source: 'ahrefs-csv' });
  it('builds entries with stance and coverage', () => {
    assert.equal(current.entries.length, targets.prompts.length); assert.equal(current.entries[0].stance, 'attack');
    assert.deepEqual(current.entries[0].coverage, { done: 0, total: 4, ratio: 0 });
  });
  it('calculates absent previous and signed deltas', () => {
    const none = weeklyDelta(null, current)[0]; assert.equal(none.position.prev, null); assert.equal(none.position.delta, null);
    const prev = structuredClone(current); prev.entries[0].position = 8; prev.entries[0].mentions = 1;
    const delta = weeklyDelta(prev, current)[0]; assert.equal(delta.position.delta, -3); assert.equal(delta.mentions.delta, 1);
  });
  it('does not append dry-run and replaces same week/source', () => {
    const ledger = { version: 1, snapshots: [] };
    assert.equal(appendSnapshot(ledger, { source: 'dry-run' }), ledger);
    const first = appendSnapshot(ledger, current); const changed = structuredClone(current); changed.entries = [];
    assert.deepEqual(appendSnapshot(first, changed).snapshots[0].entries, []);
  });
  it('contains five headings, unmeasured marker and estimated marker', () => {
    const report = buildWeeklyReport(targets, current, weeklyDelta(null, current));
    for (let i = 1; i <= 5; i++) assert.match(report, new RegExp(`## ${i}\\.`));
    assert.match(report, /未計測/); assert.match(report, /\(推定\)/);
  });
  it('reports manual import without a key', () => assert.equal(formatCheck({}).mode, 'manual-import'));
});

describe('target config integrity', () => {
  it('keeps unique IDs, valid enums and four empty estimated conditions', () => {
    assert.equal(new Set(targets.prompts.map(p => p.id)).size, targets.prompts.length);
    const keys = targets.conditions.map(c => c.key).sort();
    for (const p of targets.prompts) {
      assert.ok(['generic', 'branded'].includes(p.kind)); assert.ok(['small', 'middle', 'big'].includes(p.tier));
      assert.deepEqual(Object.keys(p.conditions).sort(), keys); assert.equal(p.volumeSource, 'estimate');
      assert.ok(Object.values(p.conditions).every(c => c.done === false && c.evidence === '' && c.checkedAt === ''));
      for (const forbidden of ['position', 'mentions', 'impressions', 'citations']) assert.equal(Object.hasOwn(p, forbidden), false);
    }
  });
});

describe('config consistency and failure modes', () => {
  it('keeps the recorded tier consistent with tierRules and the estimated volume', () => {
    for (const p of targets.prompts) assert.equal(classifyTier(p.volume, targets.tierRules), p.tier, p.id);
  });
  it('throws when a required key is missing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llmo-targets-'));
    const broken = path.join(dir, 'broken.json');
    try {
      fs.writeFileSync(broken, JSON.stringify({ version: 1, site: 'x', policy: {}, tierRules: {}, conditions: [] }));
      assert.throws(() => loadTargets(broken), /必須キーがありません: prompts/);
      fs.writeFileSync(broken, JSON.stringify({ version: 1, site: 'x', policy: {}, tierRules: {}, conditions: {}, prompts: [] }));
      assert.throws(() => loadTargets(broken), /配列が必要です/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('CLI safety', () => {
  const cli = path.join(root, 'tools', 'llmo-prompt-tracker.mjs');
  const ledgerPath = path.join(root, 'seo', 'data', 'llmo-prompt-ledger.json');
  it('leaves the ledger untouched on an import without --apply', () => {
    const before = fs.readFileSync(ledgerPath, 'utf8');
    const out = execFileSync(process.execPath, [cli, '--import', path.join(root, 'seo/data/llmo-prompt-sample.csv'), '--week', '2026-W52'], { encoding: 'utf8' });
    assert.match(out, /データソース: dry-run/);
    assert.equal(fs.readFileSync(ledgerPath, 'utf8'), before);
  });
  it('prints usage for --help without touching the config', () => {
    const before = fs.readFileSync(path.join(root, 'config', 'llmo-prompt-targets.json'), 'utf8');
    assert.match(execFileSync(process.execPath, [cli, '--help'], { encoding: 'utf8' }), /--select-small/);
    assert.equal(fs.readFileSync(path.join(root, 'config', 'llmo-prompt-targets.json'), 'utf8'), before);
  });
});
