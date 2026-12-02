import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { addItem } from '../tools/kim-inbox.mjs';

function temporaryHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kim-inbox-add-lock-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

function holdLock(home, key) {
  const inbox = path.join(home, '.claude', 'kim-inbox');
  fs.mkdirSync(inbox, { recursive: true });
  fs.writeFileSync(path.join(inbox, `${key}.lock`), String(process.pid), { mode: 0o600 });
  return inbox;
}

test('add succeeds while the info aggregation lock is held', async t => {
  const home = temporaryHome(t);
  const inbox = holdLock(home, 'info-aggregation');

  const item = await addItem(home, { kind: 'ask', text: 'この承認依頼を登録しますか？', forceKind: true }, {
    drain: false,
    localOnly: true,
    lockWaitMs: 0,
  });

  const file = path.join(inbox, `${item.id}.json`);
  assert.equal(item.kind, 'ask');
  assert.ok(fs.existsSync(file));
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('add waits for its dedicated lock and reports the key and timeout', async t => {
  const home = temporaryHome(t);
  holdLock(home, 'inbox-add');
  const waitMs = 40;
  const previousWaitMs = process.env.ORGIAST_INBOX_ADD_LOCK_WAIT_MS;
  process.env.ORGIAST_INBOX_ADD_LOCK_WAIT_MS = String(waitMs);
  t.after(() => {
    if (previousWaitMs === undefined) delete process.env.ORGIAST_INBOX_ADD_LOCK_WAIT_MS;
    else process.env.ORGIAST_INBOX_ADD_LOCK_WAIT_MS = previousWaitMs;
  });
  const started = performance.now();

  await assert.rejects(
    addItem(home, { kind: 'ask', text: '追加ロック待機の承認依頼', forceKind: true }, {
      drain: false,
      localOnly: true,
    }),
    error => {
      assert.match(error.message, /key=inbox-add/);
      assert.match(error.message, /waitMs=40/);
      return true;
    },
  );
  assert.ok(performance.now() - started >= waitMs - 2);
});
