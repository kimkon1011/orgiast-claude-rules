import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, utimes, readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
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

// ── weigh 純関数テスト ──
import { classifyDifferences, weighDecision } from './approved-text-verify.mjs';

test('weigh: classifyDifferences — 件名表記だけ違う（minor subject）', () => {
  const body = 'イルミネーション手直しサポートの業務確定について\n\n拝啓\n平素よりお世話になっております。\nよろしくお願いいたします。';
  const r = classifyDifferences({
    approvedBody: body,
    sendBody: body,
    approvedSubject: '12月17日 イルミネーション手直しサポート 業務確定のご連絡',
    sendSubject: '【12/17（木）】イルミネーション手直しサポート　業務確定のご連絡',
  });
  assert.equal(r.substantive.length, 0);
  assert.equal(r.wording.length, 0);
  assert.equal(r.minor.length, 1);
  assert.equal(r.minor[0].field, 'subject');
  assert.equal(r.minor[0].kind, 'subject');
});

test('weigh: classifyDifferences — 本文の日付表記だけ違う（minor notation）', () => {
  const approvedBody = '日時：12月17日（木）18:00\n場所：東京';
  const sendBody = '日時：12/17(木) 18：00\n場所：東京';
  const r = classifyDifferences({
    approvedBody, sendBody,
  });
  assert.equal(r.substantive.length, 0);
  assert.equal(r.wording.length, 0);
  assert.equal(r.minor.length, 1);
  assert.equal(r.minor[0].kind, 'notation');
});

test('weigh: classifyDifferences — 金額が違う（substantive amount）', () => {
  const approvedBody = '費用：5,000円\nよろしくお願いします。';
  const sendBody = '費用：6,000円\nよろしくお願いします。';
  const r = classifyDifferences({
    approvedBody, sendBody,
  });
  assert.equal(r.substantive.length, 1);
  assert.equal(r.substantive[0].kind, 'amount');
});

test('weigh: classifyDifferences — 宛先が違う（substantive to）', () => {
  const approvedBody = 'test';
  const r = classifyDifferences({
    approvedBody, sendBody: approvedBody,
    approvedTo: 'a@example.com',
    sendTo: 'b@example.com',
  });
  assert.equal(r.substantive.length, 1);
  assert.equal(r.substantive[0].kind, 'to');
});

test('weigh: classifyDifferences — 日時が違う（日付: substantive date, 時刻: substantive time）', () => {
  // 日付違い
  const r1 = classifyDifferences({
    approvedBody: '日時：12月17日 18:00',
    sendBody: '日時：12月18日 18:00',
  });
  assert.equal(r1.substantive.length, 1);
  assert.equal(r1.substantive[0].kind, 'date');

  // 時刻違い
  const r2 = classifyDifferences({
    approvedBody: '日時：12月17日 18:00',
    sendBody: '日時：12月17日 19:00',
  });
  assert.equal(r2.substantive.length, 1);
  assert.equal(r2.substantive[0].kind, 'time');
});

test('weigh: classifyDifferences — 文言の追加（wording）', () => {
  const approvedBody = '日時：12月17日 18:00\n場所：東京';
  const sendBody = '日時：12月17日 18:00\n場所：東京\n備考：お気をつけてお越しください。';
  const r = classifyDifferences({
    approvedBody, sendBody,
  });
  assert.equal(r.substantive.length, 0);
  assert.equal(r.wording.length, 1);
  assert.equal(r.wording[0].kind, 'wording');
});

test('weigh: weighDecision — substantive があれば stop', () => {
  const d = weighDecision({
    classes: { substantive: [{ field: 'body', kind: 'amount', approved: '5000円', send: '6000円' }], wording: [], minor: [] },
    eventAt: '2026-12-18T10:00:00Z',
    now: '2026-12-18T05:00:00Z',
  });
  assert.equal(d.decision, 'stop');
  assert.match(d.reason, /実質/);
  assert.equal(d.diffDamage, '実質（誤送信の損害大）');
});

test('weigh: weighDecision — wording があれば stop', () => {
  const d = weighDecision({
    classes: { substantive: [], wording: [{ field: 'body', kind: 'wording' }], minor: [] },
    eventAt: '2026-12-18T10:00:00Z',
    now: '2026-12-18T05:00:00Z',
  });
  assert.equal(d.decision, 'stop');
  assert.match(d.reason, /全文承認を/);
});

test('weigh: weighDecision — minor だけなら send', () => {
  const d = weighDecision({
    classes: { substantive: [], wording: [], minor: [{ field: 'subject', kind: 'subject', approved: 'a', send: 'b' }] },
    eventAt: '2026-12-18T10:00:00Z',
    now: '2026-12-18T05:00:00Z',
  });
  assert.equal(d.decision, 'send');
  assert.match(d.reason, /K-061/);
});

test('weigh: weighDecision — 本番超過でも軽微なら send', () => {
  const d = weighDecision({
    classes: { substantive: [], wording: [], minor: [{ field: 'subject', kind: 'subject', approved: 'a', send: 'b' }] },
    eventAt: '2026-12-17T10:00:00Z',
    now: '2026-12-18T05:00:00Z',
  });
  assert.equal(d.decision, 'send');
  assert.match(d.notSendDamage, /本番を過ぎた/);
});

test('weigh: weighDecision — impact が notSendDamage に付与される', () => {
  const d = weighDecision({
    classes: { substantive: [], wording: [], minor: [{ field: 'subject', kind: 'subject', approved: 'a', send: 'b' }] },
    eventAt: '2026-12-18T10:00:00Z',
    now: '2026-12-18T05:00:00Z',
    impact: '参加URLが届かない',
  });
  assert.match(d.notSendDamage, /参加URLが届かない/);
});

// ── weigh CLI 統合テスト（spawnSync） ──

test('weigh CLI: 件名表記だけ違う → exit 0, send, minor subject', async () => {
  const body = 'イルミネーション手直しサポートの業務確定について\n\n拝啓\nよろしくお願いいたします。';
  const dir = await fixture({ 'send.txt': body, 'approved.txt': body });
  const log = path.join(dir, 'log.jsonl');
  const result = run(['weigh', '--send', path.join(dir, 'send.txt'), '--approved', path.join(dir, 'approved.txt'),
    '--event-at', '2026-12-18T10:00:00Z', '--now', '2026-12-18T05:00:00Z',
    '--send-subject', '【12/17（木）】イルミネーション手直しサポート　業務確定のご連絡',
    '--approved-subject', '12月17日 イルミネーション手直しサポート 業務確定のご連絡',
    '--log', log]);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const lines = readFileSync(log, 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.decision, 'send');
  assert.equal(entry.minor.length, 1);
  assert.equal(entry.minor[0].kind, 'subject');
});

test('weigh CLI: 本文の日付表記だけ違う → exit 0', async () => {
  const dir = await fixture({
    'approved.txt': '日時：12月17日（木）18:00\n場所：東京\nよろしくお願いします。',
    'send.txt': '日時：12/17(木) 18：00\n場所：東京\nよろしくお願いします。',
  });
  const log = path.join(dir, 'log.jsonl');
  const result = run(['weigh', '--send', path.join(dir, 'send.txt'), '--approved', path.join(dir, 'approved.txt'),
    '--event-at', '2026-12-18T10:00:00Z', '--now', '2026-12-18T05:00:00Z', '--log', log]);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const entry = JSON.parse(readFileSync(log, 'utf8').trim());
  assert.equal(entry.decision, 'send');
  assert.ok(entry.minor.some(m => m.kind === 'notation'));
});

test('weigh CLI: 金額が違う → exit 2, substantive amount', async () => {
  const dir = await fixture({
    'approved.txt': '費用：5,000円\nよろしくお願いします。',
    'send.txt': '費用：6,000円\nよろしくお願いします。',
  });
  const log = path.join(dir, 'log.jsonl');
  const result = run(['weigh', '--send', path.join(dir, 'send.txt'), '--approved', path.join(dir, 'approved.txt'),
    '--event-at', '2026-12-18T10:00:00Z', '--now', '2026-12-18T05:00:00Z', '--log', log]);
  assert.equal(result.status, 2, result.stdout);
  const entry = JSON.parse(readFileSync(log, 'utf8').trim());
  assert.equal(entry.decision, 'stop');
  assert.ok(entry.substantive.some(s => s.kind === 'amount'));
});

test('weigh CLI: 宛先が違う → exit 2, substantive to', async () => {
  const dir = await fixture({
    'approved.txt': 'test body',
    'send.txt': 'test body',
  });
  const log = path.join(dir, 'log.jsonl');
  const result = run(['weigh', '--send', path.join(dir, 'send.txt'), '--approved', path.join(dir, 'approved.txt'),
    '--event-at', '2026-12-18T10:00:00Z', '--now', '2026-12-18T05:00:00Z',
    '--approved-to', 'a@example.com', '--send-to', 'b@example.com', '--log', log]);
  assert.equal(result.status, 2, result.stdout);
  const entry = JSON.parse(readFileSync(log, 'utf8').trim());
  assert.equal(entry.decision, 'stop');
  assert.ok(entry.substantive.some(s => s.kind === 'to'));
});

test('weigh CLI: 日時が違う（時刻）→ exit 2', async () => {
  const dir = await fixture({
    'approved.txt': '日時：12月17日 18:00',
    'send.txt': '日時：12月17日 19:00',
  });
  const log = path.join(dir, 'log.jsonl');
  const result = run(['weigh', '--send', path.join(dir, 'send.txt'), '--approved', path.join(dir, 'approved.txt'),
    '--event-at', '2026-12-18T10:00:00Z', '--now', '2026-12-18T05:00:00Z', '--log', log]);
  assert.equal(result.status, 2, result.stdout);
  const entry = JSON.parse(readFileSync(log, 'utf8').trim());
  assert.equal(entry.decision, 'stop');
  assert.ok(entry.substantive.some(s => s.kind === 'time'));
});

test('weigh CLI: 日時が違う（日付）→ exit 2', async () => {
  const dir = await fixture({
    'approved.txt': '日時：12月17日 18:00',
    'send.txt': '日時：12月18日 18:00',
  });
  const log = path.join(dir, 'log.jsonl');
  const result = run(['weigh', '--send', path.join(dir, 'send.txt'), '--approved', path.join(dir, 'approved.txt'),
    '--event-at', '2026-12-18T10:00:00Z', '--now', '2026-12-18T05:00:00Z', '--log', log]);
  assert.equal(result.status, 2, result.stdout);
  const entry = JSON.parse(readFileSync(log, 'utf8').trim());
  assert.equal(entry.decision, 'stop');
  assert.ok(entry.substantive.some(s => s.kind === 'date'));
});

test('weigh CLI: 文言の追加 → exit 2, wording', async () => {
  const dir = await fixture({
    'approved.txt': '日時：12月17日 18:00\n場所：東京',
    'send.txt': '日時：12月17日 18:00\n場所：東京\n備考：お気をつけてお越しください。',
  });
  const log = path.join(dir, 'log.jsonl');
  const result = run(['weigh', '--send', path.join(dir, 'send.txt'), '--approved', path.join(dir, 'approved.txt'),
    '--event-at', '2026-12-18T10:00:00Z', '--now', '2026-12-18T05:00:00Z', '--log', log]);
  assert.equal(result.status, 2, result.stdout);
  const entry = JSON.parse(readFileSync(log, 'utf8').trim());
  assert.equal(entry.decision, 'stop');
  assert.ok(entry.wording.length > 0);
});

test('weigh CLI: 本番を過ぎていても軽微のみ → exit 0, notSendDamageに「本番を過ぎた」', async () => {
  const dir = await fixture({
    'approved.txt': '日時：12月17日（木）18:00\n場所：東京',
    'send.txt': '日時：12/17(木) 18：00\n場所：東京',
  });
  const log = path.join(dir, 'log.jsonl');
  const result = run(['weigh', '--send', path.join(dir, 'send.txt'), '--approved', path.join(dir, 'approved.txt'),
    '--event-at', '2026-12-17T10:00:00Z', '--now', '2026-12-18T05:00:00Z', '--log', log]);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const entry = JSON.parse(readFileSync(log, 'utf8').trim());
  assert.equal(entry.decision, 'send');
  assert.match(entry.notSendDamage, /本番を過ぎた/);
});

test('weigh CLI: 必須引数不足 → exit 2', async () => {
  const result = run(['weigh', '--send', '/tmp/x', '--approved', '/tmp/y']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--event-at/);
});

test('weigh CLI: --event-at が不正 → exit 2', async () => {
  const dir = await fixture({ 'send.txt': 'a', 'approved.txt': 'a' });
  const result = run(['weigh', '--send', path.join(dir, 'send.txt'), '--approved', path.join(dir, 'approved.txt'),
    '--event-at', 'invalid-date']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /有効な/);
});
