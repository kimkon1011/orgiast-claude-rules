import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { run } from './followup-restore-overridden-status.mjs';

function fixture() {
  return {
    schema: 'followup-ledger/v1',
    items: [
      { id: 'restore-me', status: '止まった', statusReason: '必須列不足: 依頼元', updatedAt: '2026-12-01T10:00:00+09:00' },
      { id: 'old-reason', status: '止まった', statusReason: '必須列不足: 依頼元／従来理由: 返答待ち', updatedAt: '2026-12-01T10:00:00+09:00' },
      { id: 'unknown', status: '止まった', statusReason: '必須列不足: 依頼元', updatedAt: '2026-12-01T10:00:00+09:00' },
    ],
    history: [
      { at: '2026-11-30T08:00:00+09:00', id: 'restore-me', status: '依頼中', reason: 'add' },
      { at: '2026-11-30T09:00:00+09:00', id: 'restore-me', status: '催促済み', reason: 'nudge' },
      { at: '2026-12-01T11:00:00+09:00', id: 'restore-me', status: '完了', reason: 'future' },
    ],
  };
}

function withLedger(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'followup-restore-'));
  const ledgerPath = path.join(dir, 'ledger.json');
  fs.writeFileSync(ledgerPath, `${JSON.stringify(fixture(), null, 2)}\n`);
  try { return fn({ dir, ledgerPath }); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('必須列不足だけで止まった行は履歴の直前 status が復元候補になる', () => withLedger(({ ledgerPath }) => {
  const result = run({ ledgerPath });
  assert.equal(result.plan.targets.length, 2);
  assert.equal(result.plan.restorable.length, 1);
  assert.equal(result.plan.restorable[0].restoredStatus, '催促済み');
}));

test('dry-run はファイルを1バイトも変えない', () => withLedger(({ ledgerPath }) => {
  const before = fs.readFileSync(ledgerPath);
  const result = run({ ledgerPath });
  assert.equal(result.plan.unknown.length, 1);
  assert.deepEqual(fs.readFileSync(ledgerPath), before);
  assert.match(result.output, /dry-run: ファイルは変更していません/);
}));

test('従来理由を含む行は対象外で変更されない', () => withLedger(({ ledgerPath }) => {
  run({ ledgerPath, apply: true, now: new Date('2026-12-04T01:02:03Z') });
  const store = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  const row = store.items.find((item) => item.id === 'old-reason');
  assert.equal(row.status, '止まった');
  assert.match(row.statusReason, /／従来理由:/);
}));

test('履歴が無い行は復元元不明のまま変更されない', () => withLedger(({ ledgerPath }) => {
  run({ ledgerPath, apply: true, now: new Date('2026-12-04T01:02:03Z') });
  const store = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  const row = store.items.find((item) => item.id === 'unknown');
  assert.equal(row.status, '止まった');
  assert.equal(row.statusReason, '必須列不足: 依頼元');
}));

test('--apply はバックアップを作り、status と history を復元する', () => withLedger(({ dir, ledgerPath }) => {
  const before = fs.readFileSync(ledgerPath);
  const result = run({ ledgerPath, apply: true, now: new Date('2026-12-04T01:02:03Z') });
  assert.equal(path.dirname(result.backupPath), dir);
  assert.match(path.basename(result.backupPath), /^ledger\.json\.bak\.\d{8}-\d{6}$/);
  assert.deepEqual(fs.readFileSync(result.backupPath), before);
  const store = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  const row = store.items.find((item) => item.id === 'restore-me');
  assert.equal(row.status, '催促済み');
  assert.equal(row.statusReason, '');
  assert.equal(store.history.filter((entry) => entry.id === 'restore-me' && entry.reason === '必須列不足の誤上書きから復元').length, 1);
  assert.equal(result.verified, 1);
}));
