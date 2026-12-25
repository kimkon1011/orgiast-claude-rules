import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { acquireChatSendGuard } from './lib/chat-send-guard.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const denied = { code: 'DUP_CHAT_SEND', exitCode: 4 };
function fixture(t, hoursAgo) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-send-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const input = { home, to: '!chat:localhost', text: '本文です。\n次の行 ', now: new Date('2026-12-24T09:00:00Z'), draftId: 'new' };
  const registry = path.join(home, '.claude', 'sent-registry.jsonl');
  const lock = path.join(home, '.claude', 'chat-send-locks', hash(input.to) + '.lock');
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  if (hoursAgo !== undefined) {
    const at = new Date(input.now - hoursAgo * 3600000).toISOString();
    fs.writeFileSync(registry, JSON.stringify({ channel: 'beeper', to: input.to, bodyHash: hash(input.text), at, draftId: 'old' }) + '\n');
  }
  return { acquire: overrides => acquireChatSendGuard({ ...input, ...overrides }), lock, registry };
}

test('24時間以内の同文を送信日時付きで拒否し、ロックを解放', t => {
  const { acquire, lock } = fixture(t, 23);
  assert.throws(() => acquire(), { ...denied, message: /2026-12-23T10:00:00/ });
  assert.equal(fs.existsSync(lock), false);
});
test('25時間前の同文は通す', t => fixture(t, 25).acquire().release());
test('別の文面は通す', t => fixture(t, 1).acquire({ text: '別の本文' }).release());
test('別の宛先は通す', t => fixture(t, 1).acquire({ to: '別の宛先' }).release());
test('同じ宛先の同時取得は別文でも拒否し、解放後は通す', t => {
  const { acquire } = fixture(t);
  const first = acquire();
  assert.throws(() => acquire({ text: '別文' }), { ...denied, message: /実行中/ });
  first.release();
  acquire().release();
});
test('終了したプロセスのロックを回収', t => {
  const { acquire, lock } = fixture(t);
  const child = spawnSync(process.execPath, ['-e', '']);
  assert.equal(child.status, 0);
  fs.writeFileSync(lock, JSON.stringify({ pid: child.pid, at: new Date().toISOString() }));
  const guard = acquire();
  assert.equal(JSON.parse(fs.readFileSync(lock, 'utf8')).pid, process.pid);
  guard.release();
});
test('壊れた送信記録では拒否し、ロックを解放', t => {
  const { acquire, registry, lock } = fixture(t);
  fs.writeFileSync(registry, '{"to":');
  assert.throws(() => acquire(), { ...denied, message: /送信記録/ });
  assert.equal(fs.existsSync(lock), false);
});
