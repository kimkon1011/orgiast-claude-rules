import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tool = fileURLToPath(new URL('./approved-text-verify.mjs', import.meta.url));
async function fixture(files) {
  const dir = await mkdtemp(path.join(tmpdir(), 'approved-text-'));
  for (const [name, text] of Object.entries(files)) await writeFile(path.join(dir, name), text, 'utf8');
  return dir;
}
function run(args) { return spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8' }); }

const approved = '山田様\nご確認ありがとうございます。\n・日時：12月4日\n・場所：大阪\nよろしくお願いいたします。';
for (const [name, send, status] of [
  ['完全一致', approved, 0],
  ['CRLFのみ違う', approved.replaceAll('\n', '\r\n'), 0],
  ['句読点1文字違う', approved.replace('。', '、'), 2],
  ['改行位置が違う', approved.replace('山田様\nご確認', '山田様ご確認'), 2],
  ['箇条書きを1行に潰した', approved.replace('・日時：12月4日\n・場所：大阪', '・日時：12月4日 ・場所：大阪'), 2],
]) test(`verify: ${name}`, async () => {
  const dir = await fixture({ 'approved.txt': approved, 'send.txt': send });
  const result = run(['verify', '--send', path.join(dir, 'send.txt'), '--approved', path.join(dir, 'approved.txt')]);
  assert.equal(result.status, status, result.stderr);
  if (status === 2) assert.match(result.stderr, /行\d+ 文字\d+/);
});

test('collect: 最新版が異なれば2、送る文面と同じなら0', async () => {
  const dir = await fixture({ 'send.txt': approved, 'old.md': approved, 'new.log': approved.replace('大阪', '東京') });
  const old = new Date('2026-12-04T04:00:00Z'); const newer = new Date('2026-12-04T05:00:00Z');
  await utimes(path.join(dir, 'old.md'), old, old); await utimes(path.join(dir, 'new.log'), newer, newer);
  await utimes(path.join(dir, 'send.txt'), new Date('2026-12-04T03:00:00Z'), new Date('2026-12-04T03:00:00Z'));
  assert.equal(run(['collect', '--send', path.join(dir, 'send.txt'), '--dirs', dir]).status, 2);
  await writeFile(path.join(dir, 'new.log'), approved, 'utf8'); await utimes(path.join(dir, 'new.log'), newer, newer);
  assert.equal(run(['collect', '--send', path.join(dir, 'send.txt'), '--dirs', dir, '--json']).status, 0);
});

test('stamp/check-stamp: 正常、1文字変更、スタンプ無し', async () => {
  const dir = await fixture({ 'text.txt': '佐藤様\n承認済みの本文です。' });
  const stamped = run(['stamp', '--text', path.join(dir, 'text.txt'), '--approved-at', '2026-12-04 13:36 JST', '--approved-by', '金さん']);
  assert.equal(stamped.status, 0, stamped.stderr);
  await writeFile(path.join(dir, 'delegation.txt'), stamped.stdout, 'utf8');
  assert.equal(run(['check-stamp', '--file', path.join(dir, 'delegation.txt')]).status, 0);
  await writeFile(path.join(dir, 'changed.txt'), stamped.stdout.replace('本文です', '文面です'), 'utf8');
  assert.equal(run(['check-stamp', '--file', path.join(dir, 'changed.txt')]).status, 2);
  await writeFile(path.join(dir, 'no-stamp.txt'), '-----BEGIN-SEND-TEXT-----\n本文\n-----END-SEND-TEXT-----', 'utf8');
  assert.equal(run(['check-stamp', '--file', path.join(dir, 'no-stamp.txt')]).status, 2);
});
