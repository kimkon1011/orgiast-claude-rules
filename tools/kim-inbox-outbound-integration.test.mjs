#!/usr/bin/env node
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * outbound 重複検査（searchGmail の返り値がオブジェクトであることに対応）の
 * 統合テスト。searchGmailImpl に偽の関数を渡し、ネットワークを使わずに検証する。
 * 偽の関数は必ず `{ messages: [...] }` の形を返す（本物と同じ形。配列ではない）。
 */

import { addItem, listItems } from './kim-inbox.mjs';

/**
 * テスト用の一時 home ディレクトリを作成する。
 * 共通の fleet-pc-map を書き、forward 経路に入らないように localOnly でテストする。
 */
function seat(t, label = '作業用000') {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ki-outbound-'));
  fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(path.join(home, '.claude/fleet-pc-map.json'), JSON.stringify({ [label]: { account: 'test@example.test' } }));
  t.after(() => fs.rmSync(home, { force: true, recursive: true }));
  return home;
}

test('outbound: 直近72時間以内の送信記録がある → ブロック（exitCode=3）', async t => {
  const home = seat(t);
  const now = new Date();
  const recentDate = new Date(now.getTime() - 1 * 60 * 60 * 1000).toISOString(); // 1 hour ago
  const mockSearch = async ({ user }) => {
    assert.equal(user, 'seisaku-team@orgiast.jp');
    return { messages: [
      { id: 'msg1', to: 'user@example.com', subject: '確認', date: recentDate },
    ] };
  };

  await assert.rejects(
    async () => {
      await addItem(home, {
        kind: 'ask',
        text: 'user@example.com に送ってください',
        searchGmailImpl: mockSearch,
      }, { localOnly: true });
    },
    (err) => {
      assert.equal(err.exitCode, 3);
      assert.match(err.message, /送信済み/);
      return true;
    }
  );
});

test('outbound: 73時間より前の送信記録だけ → 止まらずに記録される', async t => {
  const home = seat(t);
  const mockSearch = async () => ({
    messages: [
      { id: 'msg1', to: 'user@example.com', subject: '確認', date: new Date(Date.now() - 73 * 60 * 60 * 1000).toISOString() },
    ],
  });

  const item = await addItem(home, {
    kind: 'ask',
    text: 'user@example.com に送ってください',
    searchGmailImpl: mockSearch,
  }, { localOnly: true });

  assert.ok(item);
  assert.equal(item.status, 'open');
  assert.equal(listItems(home).length, 1);
});

test('outbound: messages: []（送信記録なし） → 止まらずに記録される', async t => {
  const home = seat(t);
  const mockSearch = async () => ({
    messages: [],
  });

  const item = await addItem(home, {
    kind: 'ask',
    text: 'another@example.com に送ってください',
    searchGmailImpl: mockSearch,
  }, { localOnly: true });

  assert.ok(item);
  assert.equal(item.status, 'open');
  assert.equal(listItems(home).length, 1);
});

test('outbound: 偽の関数が例外を投げる → fail-closed でブロック（exitCode=3）', async t => {
  const home = seat(t);
  const mockSearch = async () => {
    throw new Error('Gmail API 通信エラー');
  };

  await assert.rejects(
    async () => {
      await addItem(home, {
        kind: 'ask',
        text: 'test@example.com に送ってください',
        searchGmailImpl: mockSearch,
      }, { localOnly: true });
    },
    (err) => {
      assert.equal(err.exitCode, 3);
      assert.match(err.message, /送信履歴を確認できませんでした/);
      assert.match(err.message, /Gmail API 通信エラー/);
      assert.match(err.message, /ack-outbound-checked/);
      return true;
    }
  );
});

test('outbound: アドレスがない kind=ask → searchGmailImpl を呼ばない', async t => {
  const home = seat(t);
  let called = false;
  const mockSearch = async () => {
    called = true;
    return { messages: [] };
  };

  const item = await addItem(home, {
    kind: 'ask',
    text: '単なる判断依頼（アドレスなし）',
    searchGmailImpl: mockSearch,
  }, { localOnly: true });

  assert.ok(item);
  assert.equal(called, false);
  assert.equal(item.status, 'open');
});