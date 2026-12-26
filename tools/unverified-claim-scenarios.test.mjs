import { listAll, listOpen } from './lib/send-hold.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { judge, main } from './unverified-claim-check.mjs';

const cases = JSON.parse(fs.readFileSync(new URL('./unverified-claim-scenarios.json', import.meta.url), 'utf8'));

function fixtureFile(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ucc-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return path.join(home, 'in.txt');
}

test('10通りのシナリオ（確かめずに答えた＝差し戻し）', () => {
  const rows = [];
  for (const c of cases) {
    const r = judge(c.text);
    rows.push({ 番号: c.no, ケース: c.name, 判定: r.verdict === 'pass' ? '通過' : '差し戻し', 確かめた先: c.evidence ? 'あり' : 'なし', 理由: r.reasons[0] || '-' });
    assert.equal(r.verdict, c.expected, `${c.no} ${c.name}: ${JSON.stringify(r.reasons)}`);
  }
  console.table(rows);
  assert.deepEqual([...new Set(cases.map(c => c.no))].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('9 t1206u: 差し戻しにユーザー負担と出し直しが入り、CLIはexit 2で出さない', t => {
  for (const c of cases.filter(c => c.t1206u)) {
    const r = judge(c.text);
    assert.equal(r.verdict, 'rejected');
    assert.match(r.note, /ユーザーの負担/);
    assert.match(r.note, /確かめてから出し直す/);
    const f = fixtureFile(t);
    fs.writeFileSync(f, c.text);
    let err = '';
    const code = main(['--file', f], { home: path.dirname(f), stderr: m => { err += m; }, stdout: () => {} });
    assert.equal(code, 2);
    assert.match(err, /\[UNVERIFIED-CLAIM\] 差し戻し/);
  }
});

test('合格はexit 0', t => {
  const f = fixtureFile(t);
  fs.writeFileSync(f, 'Gmailとfreeeを『NTT 引落』で検索し、10/24の請求を確認しました。');
  assert.equal(main(['--file', f], { home: path.dirname(f), stdout: () => {}, stderr: () => {} }), 0);
});

test('根拠マーカー付きの否定は通過', () => {
  assert.equal(judge('連絡手段はありません。\n確かめた先: Beeper全チャット一覧').verdict, 'pass');
});

test('送信前チェック(pre-send-reply-check)に組み込み済み', () => {
  const src = fs.readFileSync(new URL('./pre-send-reply-check.mjs', import.meta.url), 'utf8');
  assert.match(src, /unverified-claim-check\.mjs/);
  assert.match(src, /UNVERIFIED_CLAIM/);
});

test('下書き確認では止め置きを作らず、既存の止め置きも閉じない', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'claim-hold-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'draft.txt');
  const run = (...args) => main(['--file', file, ...args], { home, stderr() {}, stdout() {} });
  fs.writeFileSync(file, '資料はありません。');
  assert.equal(run(), 2);
  assert.equal(listAll(home).length, 0);
  assert.equal(run('--channel', 'beeper', '--chat', 'fixture-chat'), 2);
  assert.equal(listOpen(home).length, 1);
  fs.writeFileSync(file, '承知しました。');
  assert.equal(run(), 0);
  assert.equal(listOpen(home).length, 1);
});
