import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { detectPcOpAsks, evaluateGroboRoute } from './lib/grobo-route-check.mjs';

const ASK = '切替ファイルをダブルクリックしてください。';
const ID = '20261215-1246-018-cr-switch';
const REASON = '昇格画面で止まり無人では承認できない';

for (const [name, line, code] of [
  ['結果なし', `依頼済み ${ID}`, 'GROBO_ROUTE_NO_RESULT'],
  ['書式外', 'あとで頼む予定', 'GROBO_ROUTE_NO_RESULT'],
  ['ID なし', `依頼済み 結果: 失敗 ${REASON}`, 'GROBO_ROUTE_NO_ID'],
  ['ID が書式外', `依頼済み たぶん 結果: 失敗 ${REASON}`, 'GROBO_ROUTE_NO_ID'],
  ['理由なし', `依頼済み ${ID} 結果: 失敗`, 'GROBO_ROUTE_NO_REASON'],
  ['理由が短い', `依頼済み ${ID} 結果: 失敗 無理`, 'GROBO_ROUTE_NO_REASON'],
  ['実行中', `依頼済み ${ID} 結果: 実行中`, 'GROBO_PENDING'],
]) test(`差し戻す: ${name}`, () => {
  const result = evaluateGroboRoute(`${ASK}\n【グロボ経路】${line}`);
  assert.equal(result.ok, false);
  assert.ok(result.findings.some(row => row.code === code), JSON.stringify(result.findings));
});

for (const line of [
  `依頼済み ${ID} 結果: 失敗 ${REASON}`, `依頼済み ${ID} 結果：失敗 ${REASON}`,
  `依頼済み スレッド:grobo-1215 結果: 止まった ${REASON}`, `依頼済み https://example.com/t/1 結果: 不可 ${REASON}`,
  '人のみ: 金さんのスマホに届く本人確認', '人のみ：金さんのスマホに届く本人確認',
]) test(`合格: ${line}`, () => {
  assert.equal(evaluateGroboRoute(`${ASK}\n【グロボ経路】${line}`).ok, true);
  assert.equal(evaluateGroboRoute(`${ASK}\r\n【グロボ経路】${line}\r\n`).ok, true);
});

for (const [text, count] of [
  ['金さん、グロボに頼みましたが止まったので切替ファイルをダブルクリックしてください', 1],
  ['グロボに頼んだが止まったので、金さんが切替ファイルをダブルクリックしてください。', 1],
  ['画面が反応しませんので、許可ボタンを押してください', 1],
  ['切替ファイルを実行してもらえると助かります', 1],
  ['金さんの操作は不要です', 0],
  ['添付の画面でご確認ください', 0],
  ['ボタンの場所を教えてください', 0],
  ['グロボへ：018 の Claude Code に切替ファイルを実行させてください。', 0],
]) test(`検出 ${count} 件: ${text}`, () => assert.equal(detectPcOpAsks(text).length, count));

test('--json でも差し戻しは exit 2', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grobo-route-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'draft.md'); fs.writeFileSync(file, ASK);
  const run = spawnSync(process.execPath, [path.join(import.meta.dirname, 'grobo-route-check.mjs'), '--file', file, '--json'], { encoding: 'utf8' });
  assert.equal(run.status, 2); assert.equal(JSON.parse(run.stdout).ok, false);
});
