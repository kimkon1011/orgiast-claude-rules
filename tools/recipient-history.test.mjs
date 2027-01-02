import test from 'node:test';
import { runCli } from './recipient-history-check.mjs';
import assert from 'node:assert/strict';
import { checkRecipientHistory, isRoleAddress, formatRecipientEvidence, hasGenericSalutation } from './lib/recipient-history.mjs';

const domain = 'kinotec.example', person = 'kinoshita@' + domain, role = 'ktinfo@' + domain;
const user = 'seisaku-team@orgiast.jp', name = '木下大輔', body = 'キノテック株式会社レンタルビジョン\nご担当者様';
const messages = Array.from({ length: 6 }, (_, i) => ({
  date: '2024-01-0' + (i + 1), subject: '映像' + i,
  ...(i % 2 ? { from: user, to: person, cc: person } : { from: name + ' <' + person + '>', to: user }),
})).concat({ from: role, to: user, subject: '自動返信' });
const check = options => checkRecipientHistory({ to: [role], body, search: async () => ({ messages }), ...options });

test('共通窓口と汎用宛名で木下様との往復を見落とさない', async () => {
  const r = await check();
  assert.equal(r.decision, 'block');
  assert.match(r.reason, /木下大輔.*kinoshita@.*往復6件.*2024-01-06.*映像5.*--ack-recipient/);
  assert.deepEqual(r.candidates[domain], [{ address: person, name, inbound: 3, outbound: 3, last: '2024-01-06T00:00:00.000Z', lastSubject: '映像5' }]);
  assert.equal(r.evidence[0].count, 7);
});
test('個人宛・実名なら通し、宛名だけ汎用なら止める', async () => {
  const r = await check({ to: [person], body: name + '様' });
  assert.equal(r.decision, 'pass');
  assert.equal(r.evidence.length, 1);
  assert.equal((await check({ to: [person] })).decision, 'block');
});
test('実名でも共通窓口だけなら停止、Ccで本人を含めば通す', async () => {
  assert.equal((await check({ body: name })).decision, 'block');
  assert.equal((await check({ body: name, cc: [person] })).decision, 'pass');
});
test('他社の共通窓口や送信だけの候補では止めない', async () => {
  assert.equal((await check({ body: name, to: ['info@other.example'], cc: ['other@kinotec.example'] })).decision, 'pass');
  assert.equal((await check({ search: async () => ({ messages: [messages[1]] }) })).decision, 'pass');
});
test('ゼロ件でも照合の時刻と検索式を残す', async () => {
  const now = new Date(), calls = [];
  const r = await check({ now, search: async args => { calls.push(args); return { messages: [] }; } });
  assert.equal(r.decision, 'pass');
  assert.deepEqual(calls, [{ user, query: 'from:@kinotec.example OR to:@kinotec.example OR cc:@kinotec.example', max: 50 }]);
  assert.equal(r.evidence[0].count, 0);
  assert.match(formatRecipientEvidence(r), /過去取引なし.*from:@.*0件/);
  assert.ok(formatRecipientEvidence(r).includes(now.toISOString()));
});
test('検索不能時は停止し例外理由は10文字以上必要', async () => {
  const search = async () => { throw Error('failure'); };
  const r = await check({ search, ack: '123456789' });
  assert.equal(r.decision, 'block');
  assert.match(r.reason, /過去取引を確認できない/);
  const ack = '共通窓口指定を先方に確認済み';
  const passed = await check({ ack });
  assert.equal(passed.decision, 'pass');
  assert.equal(passed.acknowledged, ack);
});
test('フリーメールと社内は検索しない', async () => {
  let count = 0;
  const r = await check({ to: ['a@gmail.com', 'b@orgiast.jp'], cc: ['c@sub.orgiast.jp', 'd@docomo.ne.jp'], search: () => count++ });
  assert.equal(r.decision, 'pass');
  assert.equal(count, 0);
});
test('窓口名と先頭8行の境界', () => {
  for (const local of ['info', 'ktinfo', 'webinfo', 'infotok', 'contact', 'toiawase', 'sales']) assert.ok(isRoleAddress(local + '@x.jp'));
  for (const local of ['kinoshita', 'd.kinoshita', 'tanaka_t']) assert.ok(!isRoleAddress(local + '@x.jp'));
  assert.ok(hasGenericSalutation('\n'.repeat(7) + '御担当者様'));
  assert.ok(!hasGenericSalutation('\n'.repeat(8) + 'ご担当者様'));
});

test('単独 CLI の終了コード・複数出典・社内除外', async () => {
  const output = [];
  const run = (addr, ...extra) => runCli({
    argv: ['--to', addr, '--body-file', 'body', '--json', ...extra],
    read: file => file === 'body' ? '別日でも可です。' : file,
    search: async () => ({ messages: [] }),
    judge: async (_, __, prompt) => JSON.stringify({ verdict: prompt.includes('first') && prompt.includes('second') ? 'PASS' : 'STOP' }),
    stdout: line => output.push(JSON.parse(line)), stderr: () => {},
  });
  assert.equal(await run('bad'), 2);
  assert.equal(await run(person), 1);
  assert.equal(output[0].outboundPremise.decision, 'block');
  assert.equal(await run(person, '--premise-source', 'first', '--premise-source', 'second'), 0);
  assert.equal(await run('staff@sub.orgiast.jp'), 0);
});

test('未送信下書きと第三者のCcは当社の送信件数に含めない', async () => {
  const r = await check({ search: async () => ({ messages: [
    { from: user, to: person, labels: ['DRAFT'] },
    { from: 'other@outside.example', cc: person },
    { from: user, to: 'a@other.example, "Kinoshita, Daisuke" <' + person + '>', date: 'Fri, 2 Feb 2024 12:00:00 +0900' },
  ] }) });
  assert.equal(r.decision, 'pass');
  assert.equal(r.candidates[domain][0].outbound, 1);
  assert.equal(r.candidates[domain][0].name, 'Kinoshita, Daisuke');
  assert.equal(r.candidates[domain][0].last, '2024-02-02T03:00:00.000Z');
});
