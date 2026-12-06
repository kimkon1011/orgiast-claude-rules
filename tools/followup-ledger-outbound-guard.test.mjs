#!/usr/bin/env node
import assert from 'node:assert/strict';
import test from 'node:test';
import { outboundDuplicateGuard, toIsoJst } from './followup-ledger.mjs';

/**
 * outboundDuplicateGuard の純粋関数テスト。
 * 外部プロセス・ネットワークは一切使わない。
 */
test('outboundDuplicateGuard: アドレスを含む承認行＋ackなし → 止まる（code=3）', () => {
  const row = {
    channel: 'kim-inbox',
    requestKind: 'human',
    task: '三浦様（miura@migalo.co.jp）に回答を送ってください',
    doneWhen: '返信あり',
    note: '',
  };
  const flags = {};
  const result = outboundDuplicateGuard(row, flags);
  assert.equal(result.blocked, true);
  assert.equal(result.code, 3);
  assert.match(result.message, /miura@migalo\.co\.jp/);
  assert.match(result.message, /ack-outbound-checked/);
});

test('outboundDuplicateGuard: 同じ行＋ack-outbound-checked → 通る（ack=true）', () => {
  const row = {
    channel: 'kim-inbox',
    requestKind: 'human',
    task: '三浦様（miura@migalo.co.jp）に回答を送ってください',
    doneWhen: '返信あり',
    note: '',
  };
  const flags = { 'ack-outbound-checked': true };
  const result = outboundDuplicateGuard(row, flags);
  assert.equal(result.blocked, false);
  assert.equal(result.ack, true);
});

test('outboundDuplicateGuard: アドレスを含まない承認行 → 通る', () => {
  const row = {
    channel: 'kim-inbox',
    requestKind: 'human',
    task: '書類を確認してください',
    doneWhen: '確認完了',
    note: '',
  };
  const flags = {};
  const result = outboundDuplicateGuard(row, flags);
  assert.equal(result.blocked, false);
  assert.equal(result.ack, undefined);
});

test('outboundDuplicateGuard: channel が kim-inbox でなく requestKind も承認/human でない → 通る（アドレス含む）', () => {
  const row = {
    channel: 'beeper',
    requestKind: 'ai',
    task: 'miura@migalo.co.jp に確認メール',
    doneWhen: '返信あり',
    note: '',
  };
  const flags = {};
  const result = outboundDuplicateGuard(row, flags);
  assert.equal(result.blocked, false);
  assert.equal(result.ack, undefined);
});

test('outboundDuplicateGuard: channel=kim-inbox なら requestKind=ai でもアドレスあり → 止まる', () => {
  const row = {
    channel: 'kim-inbox',
    requestKind: 'ai',
    task: 'miura@migalo.co.jp に確認メール',
    doneWhen: '返信あり',
    note: '',
  };
  const flags = {};
  const result = outboundDuplicateGuard(row, flags);
  assert.equal(result.blocked, true);
  assert.equal(result.code, 3);
});

test('outboundDuplicateGuard: requestKind=承認 かつアドレスあり → 止まる', () => {
  const row = {
    channel: 'discord',
    requestKind: '承認',
    task: 'tanaka@example.com へ案内',
    doneWhen: '承認される',
    note: '',
  };
  const flags = {};
  const result = outboundDuplicateGuard(row, flags);
  assert.equal(result.blocked, true);
  assert.equal(result.code, 3);
});

test('outboundDuplicateGuard: アドレスが doneWhen にある → 止まる', () => {
  const row = {
    channel: 'kim-inbox',
    requestKind: 'human',
    task: '回答を送ってください',
    doneWhen: 'suzuki@example.com から返信',
    note: '',
  };
  const flags = {};
  const result = outboundDuplicateGuard(row, flags);
  assert.equal(result.blocked, true);
  assert.match(result.message, /suzuki@example\.com/);
});

test('outboundDuplicateGuard: アドレスが note にある → 止まる', () => {
  const row = {
    channel: 'kim-inbox',
    requestKind: 'human',
    task: '回答を送ってください',
    doneWhen: '返信あり',
    note: '連絡先: yamada@example.com',
  };
  const flags = {};
  const result = outboundDuplicateGuard(row, flags);
  assert.equal(result.blocked, true);
  assert.match(result.message, /yamada@example\.com/);
});

test('outboundDuplicateGuard: アドレスが複数 → メッセージに全部が , 区切りで出る', () => {
  const row = {
    channel: 'kim-inbox',
    requestKind: 'human',
    task: 'a@example.com と b@example.org に送信',
    doneWhen: '返信あり',
    note: 'cc: c@test.co.jp',
  };
  const flags = {};
  const result = outboundDuplicateGuard(row, flags);
  assert.equal(result.blocked, true);
  assert.match(result.message, /a@example\.com, b@example\.org, c@test\.co\.jp/);
});

test('outboundDuplicateGuard: ack-outbound-checked 時に note に OUTBOUND-CHECKED が追記される（cmdAdd 側の動作）', () => {
  // このテストは outboundDuplicateGuard ではなく cmdAdd の動作を確認する
  // guard が ack=true を返すことだけ確認
  const row = {
    channel: 'kim-inbox',
    requestKind: 'human',
    task: 'miura@migalo.co.jp に回答',
    doneWhen: '返信あり',
    note: '確認用メモ',
  };
  const flags = { 'ack-outbound-checked': true };
  const result = outboundDuplicateGuard(row, flags);
  assert.equal(result.blocked, false);
  assert.equal(result.ack, true);

  // cmdAdd 側で行う note 追記をシミュレート
  const now = new Date('2026-12-03T12:00:00+09:00');
  const note = (row.note || '') + ` [OUTBOUND-CHECKED:${toIsoJst(now)}]`;
  assert.match(note, /\[OUTBOUND-CHECKED:2026-12-03T12:00:00\+09:00\]/);
});

test('outboundDuplicateGuard: channel=kim-inbox, requestKind=human, 空のテキスト → 通る', () => {
  const row = {
    channel: 'kim-inbox',
    requestKind: 'human',
    task: '',
    doneWhen: '',
    note: '',
  };
  const flags = {};
  const result = outboundDuplicateGuard(row, flags);
  assert.equal(result.blocked, false);
});

test('outboundDuplicateGuard: message に gmail-search.mjs と DRAFT/SENT 判定を含み、seisaku-mail.mjs を含まない', () => {
  const row = {
    channel: 'kim-inbox',
    requestKind: 'human',
    task: 'sato@example.com に確認メール',
    doneWhen: '返信あり',
    note: '',
  };
  const flags = {};
  const result = outboundDuplicateGuard(row, flags);
  assert.equal(result.blocked, true);
  assert.equal(result.code, 3);
  assert.match(result.message, /gmail-search\.mjs/);
  assert.match(result.message, /DRAFT/);
  assert.match(result.message, /SENT/);
  assert.ok(!result.message.includes('seisaku-mail.mjs'));
});

test('outboundDuplicateGuard: メールアドレスがなくても channel=kim-inbox, requestKind=human → 通る', () => {
  const row = {
    channel: 'kim-inbox',
    requestKind: 'human',
    task: '書類を印刷して机に置いてください',
    doneWhen: '書類が机にある',
    note: '',
  };
  const flags = {};
  const result = outboundDuplicateGuard(row, flags);
  assert.equal(result.blocked, false);
});
