import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auditInterim } from './lib/kaizen-interim-audit.mjs';

const FIX = path.join(import.meta.dirname, 'fixtures', 'judgment-gate');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'interim-audit-'));
test('since以後のカイゼン指示は指示節と台帳の両方を必須にする', t => {
  const root = temp(); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'order-014.md'), '## 指示 20261215-2200-014-kaizen-999\n本文\n');
  const first = auditInterim({ reports: root, out: path.join(root, 'status.md') });
  assert.equal(first.exitCode, 2); assert.equal(first.findings[0].code, 'INTERIM_MISSING');
  fs.writeFileSync(path.join(root, 'order-014.md'), '## 指示 20261215-2200-014-kaizen-999\n【暫定ルール】\n本文\n');
  fs.mkdirSync(path.join(root, 'kaizen-interim')); fs.writeFileSync(path.join(root, 'kaizen-interim', 'K-999.md'), '# 暫定ルール K-999\n- 事故: 999\n- カイゼン指示: 20261215-2200-014-kaizen-999\n- 発行: 2026-12-15 22:01\n- 期限: 2026-12-29\n- 対象: root-cause\n- 機械チェック: judge-source\n- 手作業チェック: 確認\n');
  assert.equal(auditInterim({ reports: root, now: new Date('2026-12-15T23:00:00+09:00'), out: path.join(root, 'status.md') }).exitCode, 0);
});

test('judgment-gateイベントを暫定ルール別に集計する', t => {
  const root = temp(); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'kaizen-interim')); fs.copyFileSync(path.join(FIX, 'K-046.md'), path.join(root, 'kaizen-interim', 'K-046.md'));
  fs.mkdirSync(path.join(root, 'approval-chat-watch'));
  fs.writeFileSync(path.join(root, 'approval-chat-watch', 'events.jsonl'), [true, false].map((passed, i) => JSON.stringify({ at: `2026-12-15T1${i + 2}:00:00Z`, type: 'judgment-gate', ok: passed, interim: [{ id: 'K-046', passed }] })).join('\n'));
  const result = auditInterim({ reports: root, now: new Date('2026-12-15T22:00:00+09:00'), out: path.join(root, 'status.md') });
  assert.equal(result.metrics[0].total, 2); assert.equal(result.metrics[0].passed, 1); assert.equal(result.metrics[0].redo, 1);
  assert.equal(result.metrics[0].recurrences.length, 1);
});

test('STATUS.md の更新時刻を日本時間で書く', t => {
  const root = temp(); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const out = path.join(root, 'STATUS.md');
  auditInterim({ reports: root, now: new Date('2026-12-15T14:05:00Z'), out });
  assert.match(fs.readFileSync(out, 'utf8'), /^更新: 2026-12-15 23:05 JST$/mu);
});

test('sinceより前は旧指示にし、設計指示だけをIDごとに1回監査する', t => {
  const root = temp(); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const nested = path.join(root, 'nested'); fs.mkdirSync(nested);
  const body = [
    '## 指示 20261214-2231-014-kaizen-037-038',
    '本文',
    '## 指示 20261215-2200-014-kaizen-999-board',
    '対象外',
    '## 指示 20261215-2201-014-kaizen-999-to011-r1',
    '対象外',
    '## 指示 20261215-2202-014-kaizen-046',
    '本文',
    '指示ID: 20261215-2202-014-kaizen-046',
  ].join('\n');
  fs.writeFileSync(path.join(root, 'order-014.md'), body);
  fs.writeFileSync(path.join(nested, 'order-014.snapshot.md'), body);
  const result = auditInterim({ reports: root, since: null, out: path.join(root, 'status.md') });
  assert.equal(result.legacy, 1);
  assert.deepEqual(result.findings.map(row => row.id), ['20261215-2202-014-kaizen-046']);
});
