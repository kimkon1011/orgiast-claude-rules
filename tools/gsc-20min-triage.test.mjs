import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateComparison, parseArgs } from './gsc-20min-triage.mjs';

test('parseArgs reads explicit comparison windows', () => {
  assert.deepEqual(
    parseArgs(['node', 'tool', '--site', 'https://example.com/', '--before-start', '2026-12-06']),
    { site: 'https://example.com/', 'before-start': '2026-12-06' },
  );
});

test('aggregateComparison sorts the largest click loss first without inventing rows', () => {
  const before = [
    { keys: ['https://example.com/a'], clicks: 8, impressions: 80, ctr: 0.1, position: 2 },
    { keys: ['https://example.com/b'], clicks: 4, impressions: 40, ctr: 0.1, position: 3 },
  ];
  const after = [
    { keys: ['https://example.com/a'], clicks: 2, impressions: 20, ctr: 0.1, position: 4 },
  ];
  const rows = aggregateComparison(before, after, 10);
  assert.equal(rows[0].page, 'https://example.com/a');
  assert.equal(rows[0].clickDelta, -6);
  assert.equal(rows[1].clickDelta, -4);
  assert.equal(rows[1].after.clicks, 0);
  assert.equal(rows[0].positionDelta, 2);
});
