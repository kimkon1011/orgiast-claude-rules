import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { rescueTree } from './nightly-rescue.mjs';
import { main, readState } from './repo-sync-stuck-alert.mjs';

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-dirty-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const tree = path.join(home, '.claude', 'nightly-repo');
  const file = path.join(home, '.claude', 'state', 'repo-sync-test.json');
  fs.mkdirSync(tree, { recursive: true });
  execFileSync('git', ['init', '-q', tree]);
  fs.writeFileSync(path.join(home, '.claude', 'cost-reporter.env'), 'REPORTER_LABEL=000KimPC');
  const start = Date.parse('2026-12-23T09:04:05+09:00');
  const run = (minutes, event, detail, notifyKim) => main([event, tree, home, file, detail],
    { now: start + minutes * 60000, notifyKim });
  return { home, tree, file, run, start };
}

test('untracked file and held rescue lock alert after 30 minutes, repeat after six hours and clear on verified sync', async t => {
  const { home, tree, file, run, start } = fixture(t);
  const dirty = path.join(tree, '.rules-master-latest.md');
  const lock = path.join(home, '.claude', 'nightly-rescue-state.json.lock');
  fs.writeFileSync(dirty, 'must stay private');
  fs.writeFileSync(lock, 'held');
  const sent = [];
  const notify = async (text, options) => {
    sent.push({ text, options });
    return { delivered: 'session-inbox' };
  };
  await run(-1, '--synced', '3125954', notify);
  for (const minute of [0, 29, 31, 32, 390, 391]) {
    const result = await rescueTree(tree, home, { now: start + minute * 60000, notify });
    assert.equal(result.clean, false);
    assert.equal(result.events.at(-1).message, 'rescue state locked; tree preserved');
    assert.equal(await run(minute, '--dirty', 'locked', notify), 0);
    assert.equal(sent.length, minute < 30 ? 0 : minute < 391 ? 1 : 2);
  }
  assert.equal(sent[0].options.kind, 'info');
  assert.match(sent[0].text, /000/);
  assert.ok(sent[0].text.includes(new Date(start).toLocaleString('sv-SE')));
  assert.match(sent[0].text, /3125954/);
  assert.match(sent[0].text, /ロック/);
  assert.match(sent[0].text, /\.rules-master-latest\.md/);
  assert.doesNotMatch(sent[0].text, /must stay private/);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'held');
  assert.equal(fs.readFileSync(dirty, 'utf8'), 'must stay private');
  fs.renameSync(dirty, path.join(home, 'preserved.md'));
  await run(392, '--synced', '9198e9c', notify);
  assert.deepEqual(readState(file), { lastSynced: '9198e9c' });
});

test('secret exclusion, ten names, failed delivery retry and durable spool', async t => {
  const { tree, file, run } = fixture(t);
  for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(tree, `変更 ${i}.md`), 'private');
  const sent = [];
  const notify = async text => {
    sent.push(text);
    return { delivered: sent.length === 1 ? 'none' : 'spooled' };
  };
  for (const minute of [0, 30, 31, 32]) await run(minute, '--dirty', 'excluded', notify);
  assert.equal(sent.length, 2);
  assert.match(sent[0], /秘密情報の候補/);
  assert.equal(sent[0].match(/変更 \d+\.md/g).length, 10);
  assert.doesNotMatch(sent[0], /private/);
  assert.equal(Object.keys(readState(file).notifiedAt).length, 1);
});

test('a new incident creates a separate high-priority info in the local inbox', async t => {
  const { home, tree, run } = fixture(t);
  fs.writeFileSync(path.join(tree, 'leftover.md'), 'private');
  const { listItems, isKimSeat } = await import('./kim-inbox.mjs');
  assert.equal(isKimSeat(home), true);
  for (const minute of [0, 35]) {
    await run(minute, '--synced', '3125954'.padEnd(40, 'a'));
    await run(minute + 1, '--dirty', 'excluded');
    assert.equal(await run(minute + 31, '--dirty', 'excluded'), 0);
    await run(minute + 32, '--dirty', 'excluded');
  }
  const items = listItems(home, { status: 'open' });
  assert.equal(items.length, 2);
  assert.notEqual(items[0].dedupeKey, items[1].dedupeKey);
  for (const item of items) {
    assert.equal(item.kind, 'info');
    assert.equal(item.priority, 'high');
    assert.match(item.text, /leftover.md/);
    assert.match(item.text, /3125954aaaaa/);
    assert.equal(item.repeatCount, 1);
  }
});
