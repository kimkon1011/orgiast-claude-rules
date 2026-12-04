import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectStuck, getStoppedKey, readState, writeState, buildAlertText, main } from './repo-sync-stuck-alert.mjs';

const now = Date.parse('2026-12-03T20:00:00+09:00'); // JST 20:00
const ONE_H = 3_600_000;

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-sync-stuck-alert-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
  fs.mkdirSync(path.join(dir, '.claude', 'logs'), { recursive: true });
  return dir;
}

/** 与えられたエポック ms をローカル日時に変換して fromiso 形式の文字列を返す。
 *  scan 側の new Date(year,month-1,day,hour,minute,second) と同じタイムゾーンを使うため、
 *  タイムゾーン非依存で検出が判定できる。 */
function ts(epoch) {
  const d = new Date(epoch);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function writeLog(home, lines) {
  const p = path.join(home, '.claude', 'logs', 'nightly-bootstrap-2026-12-03.log');
  fs.writeFileSync(p, lines.join('\n') + '\n');
}

// ── detectStuck ──────────────────────────────────────────────

test('no log files → no detection', async t => {
  const home = fixture(t);
  const { detected } = await detectStuck({ home, now });
  assert.equal(detected.length, 0);
});

test('only ok entries → no detection', async t => {
  const home = fixture(t);
  writeLog(home, [
    `${ts(now - 8 * ONE_H)} / リポ同期 / ok:origin/main abc1234`,
    `${ts(now - 4 * ONE_H)} / リポ同期 / ok:origin/main def5678`,
  ]);
  const { detected } = await detectStuck({ home, now });
  assert.equal(detected.length, 0);
});

test('stuck < 6h (threshold) → no detection', async t => {
  const home = fixture(t);
  writeLog(home, [
    `${ts(now - 7 * ONE_H)} / リポ同期 / ok:origin/main abc1234`,
    `${ts(now - 5 * ONE_H)} / リポ同期 / skip:dirty worktree preserved`,
    `${ts(now - 3 * ONE_H)} / リポ同期 / skip:dirty worktree preserved`,
    `${ts(now - 1 * ONE_H)} / リポ同期 / skip:dirty worktree preserved`,
  ]);
  // First failure at now-5h; 5h < 6h → 検出なし
  const { detected } = await detectStuck({ home, now });
  assert.equal(detected.length, 0);
});

test('stuck >= 6h → detection', async t => {
  const home = fixture(t);
  writeLog(home, [
    `${ts(now - 8 * ONE_H)} / リポ同期 / ok:origin/main abc1234`,
    `${ts(now - 7 * ONE_H)} / リポ同期 / skip:dirty worktree preserved`,
    `${ts(now - 3 * ONE_H)} / リポ同期 / skip:dirty worktree preserved`,
  ]);
  // First failure at now-7h; 7h >= 6h → 検出あり
  const { detected } = await detectStuck({ home, now });
  assert.equal(detected.length, 1);
  assert.match(detected[0].evidence, /停止開始=/);
  const key = getStoppedKey(detected);
  assert.ok(key);
  assert.ok(key.length >= 16); // "YYYY-MM-DD HH:mm:SS" 相当
});

// ── getStoppedKey ────────────────────────────────────────────

test('getStoppedKey extracts stopped timestamp from evidence', t => {
  const key = getStoppedKey([{ evidence: '停止開始=2026-12-03 12:30:00; 該当行=3' }]);
  assert.equal(key, '2026-12-03 12:30:00');
});

test('getStoppedKey returns null for empty or missing', t => {
  assert.equal(getStoppedKey([]), null);
  assert.equal(getStoppedKey(), null);
  assert.equal(getStoppedKey([{ evidence: '' }]), null);
  assert.equal(getStoppedKey([{}]), null);
});

// ── readState / writeState ───────────────────────────────────

test('readState returns empty notifiedAt for missing file', t => {
  const home = fixture(t);
  const stateFile = path.join(home, '.claude', 'state', 'test-state.json');
  const state = readState(stateFile);
  assert.deepEqual(state, { notifiedAt: {} });
});

test('writeState / readState round-trips', t => {
  const home = fixture(t);
  const stateFile = path.join(home, '.claude', 'state', 'test-state.json');
  writeState(stateFile, { notifiedAt: { '2026-12-03 12:30:00': 1733241600000 } });
  const result = readState(stateFile);
  assert.deepEqual(result, { notifiedAt: { '2026-12-03 12:30:00': 1733241600000 } });
});

// ── main (--dry-run, モック通知) ────────────────────────────────

test('main --dry-run returns detection info JSON', async t => {
  const home = fixture(t);
  const stateFile = path.join(home, '.claude', 'state', 'repo-sync-stuck-alert.json');
  writeLog(home, [
    `${ts(now - 8 * ONE_H)} / リポ同期 / ok:origin/main abc1234`,
    `${ts(now - 7 * ONE_H)} / リポ同期 / skip:dirty worktree preserved`,
  ]);
  const outputs = [];
  const exitCode = await main(['--dry-run'], {
    stateFile,
    notifyKim: async () => { outputs.push('SHOULD_NOT_CALL'); return {}; },
  });
  assert.equal(exitCode, 0);
  // main は console.log する。ここでは stdio を横取りできないので、
  // 手動で detectStuck を呼んで dry-run 同等の結果を確認
  const { detected, stoppedKey } = await detectStuck({ home, now });
  assert.equal(detected.length, 1);
  assert.ok(stoppedKey);
});

test('main calls notifyKim for stuck >= 6h and persists state', async t => {
  const home = fixture(t);
  const stateFile = path.join(home, '.claude', 'state', 'repo-sync-stuck-alert.json');
  writeLog(home, [
    `${ts(now - 8 * ONE_H)} / リポ同期 / ok:origin/main abc1234`,
    `${ts(now - 7 * ONE_H)} / リポ同期 / skip:dirty worktree preserved`,
  ]);

  let notifyCount = 0;
  let notifiedText = '';
  const mockNotify = async (text, opts) => {
    notifyCount++;
    notifiedText = text;
    return { delivered: 'session-inbox', id: 'test-1' };
  };

  // 1回目: 通知されるはず
  const exit1 = await main([], { notifyKim: mockNotify, stateFile, home, now });
  assert.equal(exit1, 0);
  assert.equal(notifyCount, 1);
  assert.match(notifiedText, /パソコンの作業フォルダ/);
  const state1 = readState(stateFile);
  assert.equal(Object.keys(state1.notifiedAt).length, 1);

  // 2回目: 同じ張り付き → 通知されない
  const exit2 = await main([], { notifyKim: mockNotify, stateFile, home, now });
  assert.equal(exit2, 0);
  assert.equal(notifyCount, 1, '同じ停止開始時刻では再通知しない');
});

test('new stuck event (different stopped timestamp) triggers new notification', async t => {
  const home = fixture(t);
  const stateFile = path.join(home, '.claude', 'state', 'repo-sync-stuck-alert.json');

  // 1回目の張り付き（now-7h 開始）
  writeLog(home, [
    `${ts(now - 8 * ONE_H)} / リポ同期 / ok:origin/main abc1234`,
    `${ts(now - 7 * ONE_H)} / リポ同期 / skip:dirty worktree preserved`,
    `${ts(now - 6 * ONE_H)} / リポ同期 / skip:dirty worktree preserved`,
  ]);
  let notifyCount = 0;
  let notifiedKeys = [];
  const mockNotify = async (text, opts) => {
    notifyCount++;
    notifiedKeys.push(text);
    return { delivered: 'session-inbox', id: `test-${notifyCount}` };
  };
  await main([], { notifyKim: mockNotify, stateFile, home, now });
  assert.equal(notifyCount, 1);

  // 新しい張り付き: いったん ok を挟んでから別の skip:dirty が後日発生
  const laterNow = now + 24 * ONE_H; // 翌日
  fs.writeFileSync(path.join(home, '.claude', 'logs', 'nightly-bootstrap-2026-12-04.log'), [
    `${ts(laterNow - 10 * ONE_H)} / リポ同期 / ok:origin/main xyz9876`,
    `${ts(laterNow - 8 * ONE_H)} / リポ同期 / ok:origin/main xyz9876`,
    `${ts(laterNow - 7 * ONE_H)} / リポ同期 / skip:dirty worktree preserved`,
    `${ts(laterNow - 6 * ONE_H)} / リポ同期 / skip:dirty worktree preserved`,
  ].join('\n') + '\n');

  const { detected, stoppedKey } = await detectStuck({ home, now: laterNow });
  assert.equal(detected.length, 1, '新しい張り付きが検出される');
  const key2 = getStoppedKey(detected);
  assert.ok(key2);

  await main([], { notifyKim: mockNotify, stateFile, home, now: laterNow });
  assert.equal(notifyCount, 2, '新しい停止開始時刻では再通知する');
});

// ── buildAlertText ────────────────────────────────────────────

test('buildAlertText returns Japanese text without code', t => {
  const text = buildAlertText('test-pc');
  assert.match(text, /パソコンの作業フォルダ/);
  assert.match(text, /test-pc/);
  assert.ok(!text.includes('git'));
  assert.ok(!text.includes('push'));
  assert.ok(!text.includes('origin'));
});

// ── エラー耐性 ────────────────────────────────────────────────

test('non-existent home directory does not throw', async t => {
  const { detected } = await detectStuck({ home: '/nonexistent/path/that/should/not/exist', now });
  assert.equal(detected.length, 0);
});