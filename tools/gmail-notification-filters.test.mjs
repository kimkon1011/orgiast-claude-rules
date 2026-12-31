import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hasEquivalentFilter, parseGasDocumentName, runFilters } from './gmail-notification-filters.mjs';

function response(body, status = 200) {
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

test('既存フィルタは criteria.from / subject / query の部分一致で重複判定する', () => {
  const filters = [
    { criteria: { from: 'Notifications@GitHub.com' } },
    { criteria: { query: 'from:(noreply-apps-scripts-notifications@google.com) newer_than:1d' } },
    { criteria: { subject: 'Summary of failures for Google Apps Script: old' } },
  ];
  assert.equal(hasEquivalentFilter(filters, { from: 'notifications@github.com' }), true);
  assert.equal(hasEquivalentFilter(filters, { from: 'noreply-apps-scripts-notifications@google.com' }), true);
  assert.equal(hasEquivalentFilter(filters, { subject: 'Summary of failures for Google Apps Script' }), true);
  assert.equal(hasEquivalentFilter(filters, { from: 'unknown@example.com' }), false);
});

test('dry は作成 API を呼ばない', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || 'GET' });
    if (String(url).endsWith('/settings/filters')) return response({ filter: [] });
    if (String(url).includes('/messages?')) return response({ messages: [] });
    throw new Error(`unexpected ${url}`);
  };
  const result = await runFilters({ user: 'seisaku-team@orgiast.jp', fetchImpl, getToken: async () => 'token' });
  assert.equal(result.mode, 'dry');
  assert.equal(result.created.length, 0);
  assert.equal(calls.some(call => call.method === 'POST'), false);
});

test('apply は label の後に filter を作り、取り消し記録を書く', async () => {
  const home = await mkdtemp(join(tmpdir(), 'gmail-filter-test-'));
  const calls = [];
  let filterId = 0;
  const fetchImpl = async (url, options = {}) => {
    const path = new URL(url).pathname;
    const method = options.method || 'GET';
    calls.push(`${method} ${path}`);
    if (path.endsWith('/settings/filters') && method === 'GET') return response({ filter: [] });
    if (path.endsWith('/messages') && method === 'GET') return response({ messages: [] });
    if (path.endsWith('/labels') && method === 'GET') return response({ labels: [] });
    if (path.endsWith('/labels') && method === 'POST') return response({ id: 'Label_42', name: '自動通知' });
    if (path.endsWith('/settings/filters') && method === 'POST') return response({ id: `filter-${++filterId}` });
    throw new Error(`unexpected ${method} ${url}`);
  };
  const result = await runFilters({ user: 'seisaku-team@orgiast.jp', apply: true, fetchImpl, getToken: async () => 'token', home, now: () => new Date('2026-12-24T00:00:00.000Z') });
  const labelIndex = calls.indexOf('POST /gmail/v1/users/me/labels');
  const firstFilterIndex = calls.indexOf('POST /gmail/v1/users/me/settings/filters');
  assert.ok(labelIndex >= 0 && firstFilterIndex > labelIndex);
  assert.equal(result.created.length, 3);
  const record = JSON.parse(await readFile(result.recordFile, 'utf8'));
  assert.deepEqual(record.filters.map(item => item.id), ['filter-1', 'filter-2', 'filter-3']);
  assert.equal(record.label.id, 'Label_42');
});

test('GAS failure 件名からドキュメント名を取り出す', () => {
  assert.equal(parseGasDocumentName('Summary of failures for Google Apps Script: 2019年度 実施計画書'), '2019年度 実施計画書');
  assert.equal(parseGasDocumentName('Re: Summary of failures for Google Apps Script: test'), '');
  assert.equal(parseGasDocumentName('Summary of failures'), '');
});
