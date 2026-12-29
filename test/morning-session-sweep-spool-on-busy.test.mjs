import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { spoolItem } from '../tools/kim-inbox.mjs';
import { runSweep } from '../tools/morning-session-sweep.mjs';

function temporaryHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'morning-session-sweep-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

test('台帳が使用中なら同じダイジェストを refresh 付きで spool に退避する', async t => {
  const home = temporaryHome(t);
  const posted = [];
  const spooled = [];
  const result = await runSweep({
    home,
    now: new Date('2026-12-04T00:00:00Z').getTime(),
    label: 'w018-PC',
    post: async (_home, options) => {
      posted.push(options);
      throw new Error('kim-inbox: 台帳が使用中です');
    },
    spool: (_home, options) => spooled.push(options)
  });

  assert.equal(result.spooled, true);
  assert.equal(spooled.length, 1);
  assert.equal(spooled[0].text, posted[0].text);
  assert.equal(spooled[0].dedupeKey, posted[0].dedupeKey);
  assert.match(spooled[0].dedupeKey, /^morning-session-sweep:w018-PC:\d{4}-\d{2}-\d{2}$/);
  assert.equal(spooled[0].refresh, true);
});

test('台帳 busy 以外の投稿エラーはそのまま reject する', async t => {
  const home = temporaryHome(t);
  let spoolCalls = 0;
  await assert.rejects(
    runSweep({
      home,
      label: 'w018-PC',
      post: async () => { throw new Error('disk full'); },
      spool: () => { spoolCalls++; }
    }),
    /disk full/
  );
  assert.equal(spoolCalls, 0);
});

test('spoolItem は refresh を JSON レコードへ保存する', t => {
  const home = temporaryHome(t);
  spoolItem(home, {
    kind: 'info',
    source: 'morning-session-sweep',
    from: 'w018-PC',
    text: 'digest',
    dedupeKey: 'morning-session-sweep:w018-PC:2026-12-04',
    refresh: true
  });

  const spoolDir = path.join(home, '.claude', 'kim-inbox', 'spool');
  const files = fs.readdirSync(spoolDir);
  assert.equal(files.length, 1);
  const record = JSON.parse(fs.readFileSync(path.join(spoolDir, files[0]), 'utf8'));
  assert.equal(record.refresh, true);
});
