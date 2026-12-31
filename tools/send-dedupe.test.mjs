import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { acquireSendDedupe, bodyDigest, SendDedupeError } from './lib/send-dedupe.mjs';

test('正当な仕事が通る: 同じ宛先の別本文と旧行は許可し、24時間以内の同文だけ拒否する', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'send-dedupe-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const first = await acquireSendDedupe({ recipients: ['Name <USER@Example.COM>'], body: '本文  \r\n', home, now: () => new Date('2026-11-19T00:00:00Z') });
  first.recordSuccess({ transport: 'test' });
  const row = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'send-ledger.jsonl'), 'utf8'));
  assert.deepEqual(row.to, ['user@example.com']);
  assert.equal(row.bodyHash, bodyDigest('本文\n'));
  const opts = { recipients: 'user@example.com', home, now: () => new Date('2026-11-19T23:59:00Z') };
  fs.appendFileSync(path.join(home, '.claude', 'send-ledger.jsonl'), JSON.stringify({ sentAt: row.sentAt, to: row.to }) + '\n');
  (await acquireSendDedupe({ ...opts, body: '追加のご連絡です' })).recordSuccess();
  await assert.rejects(acquireSendDedupe({ ...opts, body: '本文' }), error => error instanceof SendDedupeError && error.exitCode === 4 && error.message.includes(`同じ宛先へ同じ本文を ${row.sentAt} に送信済み`));
});

test('同じ宛先へ同文を同時に送れるのは1件だけ', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'send-parallel-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const send = async () => {
    const guard = await acquireSendDedupe({ recipients: 'a@example.com', body: '本文', home });
    guard.recordSuccess();
  };
  const results = await Promise.allSettled([send(), send()]);
  assert.deepEqual(results.map(r => r.status).sort(), ['fulfilled', 'rejected']);
  assert.match(results.find(r => r.status === 'rejected').reason.message, /同じ本文を/u);
});

test('--allow-repeat の理由を記録し、失敗時は記録しない', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'send-repeat-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const failed = await acquireSendDedupe({ recipients: 'a@example.com', body: 'x', home });
  failed.release();
  assert.equal(fs.existsSync(path.join(home, '.claude', 'send-ledger.jsonl')), false);
  const allowed = await acquireSendDedupe({ recipients: 'a@example.com', body: 'x', allowRepeat: '訂正版を送るため', home });
  allowed.recordSuccess();
  const row = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'send-ledger.jsonl'), 'utf8'));
  assert.equal(row.allowRepeatReason, '訂正版を送るため');
});
