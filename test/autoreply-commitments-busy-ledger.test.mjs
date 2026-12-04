import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { auditCommitments } from '../tools/autoreply-commitments.mjs';

const now = new Date('2026-12-04T00:00:00Z').getTime();

function temporaryHome(t, count) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'autoreply-commitments-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const log = path.join(home, '.claude', 'discord-autoreply', 'commitments.jsonl');
  fs.mkdirSync(path.dirname(log), { recursive: true });
  const rows = Array.from({ length: count }, (_, index) => ({
    id: `commitment-${index + 1}`,
    ts: new Date(now - 2 * 24 * 3600000).toISOString(),
    channelName: 'test-channel',
    replyId: `reply-${index + 1}`,
    sentence: `約束 ${index + 1}`,
    reason: '送付の実行待ち',
    status: 'unexecuted'
  }));
  fs.writeFileSync(log, `${rows.map(row => JSON.stringify(row)).join('\n')}\n`, { mode: 0o600 });
  return { home, rows };
}

test('台帳 busy の行を数えず後続行の通知を続ける', async t => {
  const { home, rows } = temporaryHome(t, 2);
  const posted = [];
  const count = await auditCommitments({
    home,
    now,
    post: async (_home, item) => {
      posted.push(item);
      if (posted.length === 1) throw new Error('kim-inbox: 台帳が使用中です');
    }
  });

  assert.equal(posted.length, 2);
  assert.match(posted[1].dedupeKey, new RegExp(`^autoreply-commitment:${rows[1].id}:audit:`));
  assert.equal(count, 1);
});

test('台帳 busy 以外の投稿エラーはそのまま reject する', async t => {
  const { home } = temporaryHome(t, 1);
  await assert.rejects(
    auditCommitments({ home, now, post: async () => { throw new Error('disk full'); } }),
    /disk full/
  );
});

test('全件成功時は対象行数を返す', async t => {
  const { home, rows } = temporaryHome(t, 3);
  let calls = 0;
  const count = await auditCommitments({ home, now, post: async () => { calls++; } });

  assert.equal(calls, rows.length);
  assert.equal(count, rows.length);
});
