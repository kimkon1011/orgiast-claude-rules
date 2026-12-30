import test from 'node:test';
import assert from 'node:assert/strict';
import { targetDateJst, expectedHosts, summarizeGroboDirect, loadGroboDirect, renderGroboDirect, insertGroboDirect } from './lib/grobo-direct-report.mjs';

test('targetDateJst returns previous JST date', () => {
  const nowMs = Date.UTC(2026, 10, 30, 0, 0, 0);
  const result = targetDateJst(nowMs);
  assert.strictEqual(result, '2026-11-29');
});

test('targetDateJst boundary conditions around 07:30 JST', () => {
  assert.strictEqual(targetDateJst(Date.parse('2026-11-29T22:30:00Z')), '2026-11-29');
  assert.strictEqual(targetDateJst(Date.parse('2026-11-30T00:00:00Z')), '2026-11-29');
  assert.strictEqual(targetDateJst(Date.parse('2026-11-30T14:59:00Z')), '2026-11-29');
  assert.strictEqual(targetDateJst(Date.parse('2026-11-30T15:00:00Z')), '2026-11-30');
});

test('expectedHosts collects and normalizes hosts', () => {
  const config = {
    accounts: {
      'a@x': { pcs: ['000', '008'] },
      'b@y': { pcs: ['011'] }
    }
  };
  const result = expectedHosts(config);
  assert.deepStrictEqual(result, ['000', '008', '011']);
});

test('summarizeGroboDirect handles two hosts with data', () => {
  const nowMs = Date.UTC(2026, 10, 30, 0, 0, 0);
  const date = '2026-11-29';
  const files = [
    {
      host: '000',
      data: {
        heartbeat: { lastRun: new Date(nowMs - 60*60*1000).toISOString(), ok: true },
        days: [{
          date,
          summary: { violations: 2, urgentExempt: 0, launch: 0, readback: 0, total: 2, direct: 2 },
          entries: [
            { ts: '2026-11-29T01:00:00Z', kind: 'direct', exempt: null, first: 'violation1' },
            { ts: '2026-11-29T02:00:00Z', kind: 'direct', exempt: null, first: 'violation2' }
          ]
        }]
      }
    },
    {
      host: '008',
      data: {
        heartbeat: { lastRun: new Date(nowMs - 60*60*1000).toISOString(), ok: true },
        days: [{
          date,
          summary: { violations: 0, urgentExempt: 0, launch: 0, readback: 0, total: 0, direct: 0 }
        }]
      }
    }
  ];
  const expected = ['000', '008'];
  const result = summarizeGroboDirect({ files, expected, date, nowMs });
  assert.strictEqual(result.totals.violations, 2);
  assert.strictEqual(result.totals.staleHosts, 0);
  const host000 = result.hosts.find(h => h.host === '000');
  const host008 = result.hosts.find(h => h.host === '008');
  assert.ok(host000);
  assert.ok(host008);
  assert.ok(host000.lines.some(l => l.includes('違反 2件')));
  assert.ok(host008.lines.some(l => l.includes('0件')));
});

test('summarizeGroboDirect handles all zero case', () => {
  const nowMs = Date.UTC(2026, 10, 30, 0, 0, 0);
  const date = '2026-11-29';
  const files = [
    {
      host: '000',
      data: {
        heartbeat: { lastRun: new Date(nowMs - 60*60*1000).toISOString(), ok: true },
        days: [{
          date,
          summary: { violations: 0, urgentExempt: 0, launch: 0, readback: 0, total: 0, direct: 0 }
        }]
      }
    }
  ];
  const expected = ['000'];
  const result = summarizeGroboDirect({ files, expected, date, nowMs });
  const gd = renderGroboDirect(result);
  assert.strictEqual(gd.headLine, '');
  assert.ok(gd.section.includes('0件'));
});

test('summarizeGroboDirect handles missing host', () => {
  const nowMs = Date.UTC(2026, 10, 30, 0, 0, 0);
  const date = '2026-11-29';
  const files = [
    {
      host: '000',
      data: {
        heartbeat: { lastRun: new Date(nowMs - 60*60*1000).toISOString(), ok: true },
        days: [{
          date,
          summary: { violations: 0, urgentExempt: 0, launch: 0, readback: 0, total: 0, direct: 0 }
        }]
      }
    }
  ];
  const expected = ['000', '011'];
  const result = summarizeGroboDirect({ files, expected, date, nowMs });
  assert.strictEqual(result.totals.staleHosts, 1);
  const gd = renderGroboDirect(result);
  assert.ok(gd.headLine.includes('検知停止 1台'));
});

test('summarizeGroboDirect handles stale heartbeat', () => {
  const nowMs = Date.UTC(2026, 10, 30, 0, 0, 0);
  const date = '2026-11-29';
  const files = [
    {
      host: '000',
      data: {
        heartbeat: { lastRun: new Date(nowMs - 30*60*60*1000).toISOString(), ok: true },
        days: [{
          date,
          summary: { violations: 0, urgentExempt: 0, launch: 0, readback: 0, total: 0, direct: 0 }
        }]
      }
    }
  ];
  const expected = ['000'];
  const result = summarizeGroboDirect({ files, expected, date, nowMs });
  const host000 = result.hosts.find(h => h.host === '000');
  assert.ok(host000.stale);
});

test('loadGroboDirect filters non-grobo files and handles errors', async () => {
  const config = { accounts: { 'a@x': { pcs: ['000'] } } };
  const nowMs = Date.UTC(2026, 10, 30, 0, 0, 0);
  const mockDriveFiles = {
    findOrCreateFolder: async () => ({ id: 'folder-id' }),
    listFiles: async () => [
      { id: 'file1', name: 'grobo-direct-000.json' },
      { id: 'file2', name: 'pace-000.jsonl' }
    ],
    downloadFileContent: async (token, id) => {
      if (id === 'file1') return '{"heartbeat":{"lastRun":"2026-11-29T23:00:00Z","ok":true},"days":[{"date":"2026-11-29","summary":{"violations":1}}]}';
      return '{}';
    }
  };
  const result = await loadGroboDirect({ config, nowMs, getToken: async () => 'token', driveFiles: mockDriveFiles });
  assert.strictEqual(result.hosts.length, 1);
  assert.ok(!result.error);
});

test('loadGroboDirect handles token error gracefully', async () => {
  const config = { accounts: { 'a@x': { pcs: ['000'] } } };
  const nowMs = Date.UTC(2026, 10, 30, 0, 0, 0);
  const result = await loadGroboDirect({ config, nowMs, getToken: async () => { throw new Error('auth failed'); } });
  assert.ok(result.error);
});

test('insertGroboDirect inserts section correctly', () => {
  const markdown = '# タイトル\n本文\n';
  const gd = { date: '2026-11-29', hosts: [{ host: '000', lines: ['test line'] }], totals: { violations: 0, staleHosts: 0 } };
  const result = insertGroboDirect(markdown, gd);
  const lines = result.split('\n');
  assert.strictEqual(lines[0], '# タイトル');
  assert.ok(lines.some(l => l.includes('test line')));
  assert.ok(lines.some(l => l === '本文'));
});
