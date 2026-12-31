import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPromise, buildRecord, latestOpenPromises } from './auto-progress-ledger.mjs';

const checked = (label, ts) => ({ sessionId: 'session-1', status: 'open', label, check: 'exit 0', ts });

test('同一セッションの異なる label の check は両方 open で評価対象になる', () => {
  const first = checked('NVIDIAドライバー582.78更新', '2026-10-29T10:00:00.000Z');
  const second = checked('HDMIダミープラグ取り付け', '2026-10-29T10:00:02.000Z');
  const rows = applyPromise([first], second);
  assert.deepEqual(rows.map(row => row.status), ['open', 'open']);
  assert.deepEqual(latestOpenPromises(rows), rows);
});

test('同一セッションの同一 label の check は古い行を superseded にする', () => {
  const first = checked('NVIDIAドライバー582.78更新', '2026-10-29T10:00:00.000Z');
  const second = checked('NVIDIAドライバー582.78更新', '2026-10-29T10:00:02.000Z');
  const rows = applyPromise([first], second);
  assert.deepEqual(rows.map(row => row.status), ['superseded', 'open']);
  assert.deepEqual(latestOpenPromises(rows), [second]);
});

test('フッター行は最新 check を引き継いで置換し、別 label の check は open のまま残す', () => {
  const first = checked('NVIDIAドライバー582.78更新', '2026-10-29T10:00:00.000Z');
  const second = checked('HDMIダミープラグ取り付け', '2026-10-29T10:00:01.000Z');
  const footer = { sessionId: 'session-1', status: 'open', promise: '次に進捗を報告する', ts: '2026-10-29T10:00:02.000Z' };
  const rows = applyPromise([first, second], footer);
  assert.deepEqual(rows.map(row => row.status), ['open', 'superseded', 'open']);
  assert.equal(rows[2].check, second.check);
  assert.equal(rows[2].label, second.label);
  assert.deepEqual(latestOpenPromises(rows), [first, rows[2]]);
});

test('check 付き行は同一セッションの古いフッター行を従来どおり置換する', () => {
  const footer = { sessionId: 'session-1', status: 'open', promise: '次に進捗を報告する', ts: '2026-10-29T10:00:00.000Z' };
  const row = checked('NVIDIAドライバー582.78更新', '2026-10-29T10:00:02.000Z');
  assert.deepEqual(applyPromise([footer], row).map(item => item.status), ['superseded', 'open']);
});

test('自動登録の startWhen は同じ label の open check も superseded にしない', () => {
  const existing = checked('自動登録: 進捗どう？', '2026-11-12T05:57:37.000Z');
  const scheduled = { sessionId: existing.sessionId, label: existing.label, status: 'scheduled',
    startWhen: 'node session-progress-check.mjs --session session-1', ts: '2026-11-12T05:57:38.000Z' };
  const rows = applyPromise([existing], scheduled);
  assert.deepEqual(rows, [existing, scheduled]);
  assert.deepEqual(latestOpenPromises(rows), [existing, scheduled]);
});

test('Stop の最終報告から確認用の全文を最大2000文字で保存し、見出しがなければ従来どおり', () => {
  const build = text => buildRecord({ session_id: 's' }, 'この後の自動進行: 公開を確認\n' + text, { owner: 'kim-PC' });
  const next = '次に kim がすること: 上の承認に答える';
  const report = build('【kim 確認用の全文】\r\n事情\r\n判断してほしいこと: 再公開\r\n\r\n' + next);
  assert.equal(report.ask, '事情\n判断してほしいこと: 再公開');
  assert.equal(report.nextKim, '上の承認に答える');
  assert.equal(build('【kim 確認用の全文】\n' + '文'.repeat(2001)).ask, '文'.repeat(2000));
  assert.equal(Object.hasOwn(build(next), 'ask'), false);
});

test('確認用の全文を優先し、既存checkの短いaskも旧行に残す', () => {
  const old = { ...checked('再公開', '2026-12-20T00:00:00Z'), ask: '再公開しますか' };
  const make = text => buildRecord({ session_id: old.sessionId }, 'この後の自動進行: 結果を検証\n' + text, { owner: 'kim-PC' });
  const rows = applyPromise([old], make('【kim 確認用の全文】\n倉庫アプリを所有者の名義で再公開しますか'));
  assert.equal(rows[0].ask, old.ask);
  assert.equal(rows[1].ask, '倉庫アプリを所有者の名義で再公開しますか');
  assert.equal(applyPromise([old], make(''))[1].ask, old.ask);
});
