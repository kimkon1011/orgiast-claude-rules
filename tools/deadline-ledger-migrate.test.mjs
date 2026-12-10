import test from 'node:test';
import assert from 'node:assert/strict';
import { plan } from './deadline-ledger-migrate.mjs';
import { normalizeStatus, loadConfig, STATUSES } from './deadline-ledger.mjs';

const row = (id, sourceId, title, status, due = '2026-12-20') => ({ id, sourceId, title, status, due, notes: '' });

test('状態は未完了／完了の2値に寄せる', () => {
  assert.deepEqual(STATUSES, ['未完了', '完了']);
  for (const s of ['未着手', '対応中', '候補', '延期', '']) assert.equal(normalizeStatus(s), '未完了');
  for (const s of ['完了', '不要', '見送り']) assert.equal(normalizeStatus(s), '完了');
});

test('統合: 重複は除外、ID は振り直し、旧候補は取り込まない', () => {
  const target = { main: [row('D-001', 'g:1', 'A'), row('D-002', 'g:2', 'B')], candidates: [] };
  const source = { id: 'abcdef123', main: [row('D-001', 'g:2', 'B'), row('D-002', 'g:9', 'C', '対応中'), row('D-003', 'g:8', 'D', '不要')], candidates: [row('D-050', 'g:7', 'E', '候補')] };
  const { incoming, skipped } = plan({ target, sources: [source] });
  assert.deepEqual(incoming.map(r => [r.id, r.sourceId, r.status]), [['D-003', 'g:9', '未完了'], ['D-004', 'g:8', '完了']]);
  assert.match(incoming[0].notes, /旧台帳abcdefのD-002/);
  assert.equal(skipped.length, 1);
});

test('カレンダー予定の自動生成は保存済み設定で再開できない', () => {
  assert.equal(loadConfig('C:/nonexistent-home-for-test').calendar.enabled, false);
});
