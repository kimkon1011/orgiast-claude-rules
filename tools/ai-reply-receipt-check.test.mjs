import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFields, checkFormat, judgeDelivery, checkClaim } from './lib/ai-reply-receipt.mjs';

const cases = JSON.parse(readFileSync(new URL('./fixtures/ai-reply-receipt/cases.json', import.meta.url), 'utf8'));
const inputFor = id => structuredClone(cases.find(item => item.id === id).input);
for (const { id, description, input, expected } of cases) {
  test(id + ' ' + description, () => {
    const { state, complete, reasons, next } = judgeDelivery(input);
    assert.deepEqual({ state, complete }, expected);
    assert.ok(Array.isArray(reasons) && next);
    if (['free', 'sender'].includes(id)) assert.match(reasons.join(''), /送信元/);
    if (id === 'overdue') assert.match(next, /予備経路/);
  });
}

const header = '【送信元】 架空甲 【宛先】架空乙\r\n【依頼ID】模擬依頼';
const requestText = header + '【返し先】主経路【期限】なし【届かないときの次の経路】予備経路';

test('項目は次の見出しまたは改行までを抽出する', () => {
  assert.deepEqual(parseFields(header + '\n補足'), { 送信元: '架空甲', 宛先: '架空乙', 依頼ID: '模擬依頼' });
});
test('依頼と結果の必須項目、空欄、期限なし', () => {
  assert.deepEqual(checkFormat('request', requestText), { ok: true, missing: [] });
  assert.deepEqual(checkFormat('request', header + '【期限】  '), {
    ok: false, missing: ['返し先', '期限', '届かないときの次の経路'],
  });
  assert.equal(checkFormat('result', header).ok, true);
  assert.deepEqual(checkFormat('result', header.replace('架空乙', ' ')), { ok: false, missing: ['宛先'] });
  assert.throws(() => checkFormat('other', header));
});
test('受領は所定の値と任意の丸かっこの理由に限定する', () => {
  for (const value of ['受け取った', '使えた', '使えない（期限切れ）', '使えた(確認済み)']) {
    assert.equal(checkFormat('receipt', header + '【受領】' + value).ok, true, value);
  }
  for (const value of ['', '未受領', '受け取っていない', '受け取ったはず', '使えたら', '使えない（理由）かも']) {
    assert.equal(checkFormat('receipt', header + '【受領】' + value).ok, false, value);
  }
});

test('送信元・宛先・依頼IDは結果と受領の両方で照合する', () => {
  for (const token of ['架空甲', '架空乙', '模擬依頼']) {
    const input = inputFor('received');
    const attempt = input.attempts[0];
    attempt.sentText = attempt.readbackText = attempt.sentText.replace(token, '別件');
    assert.equal(judgeDelivery(input).state, 'FORMAT_NG');
    const other = inputFor('received');
    other.inbound[0].text = other.inbound[0].text.replace(token, '別件');
    assert.equal(judgeDelivery(other).state, 'SENT_UNCONFIRMED');
  }
});
test('混在時は時刻が最後の直接送信で判定し、空白だけの一致は認めない', () => {
  const input = inputFor('wrong');
  input.attempts.unshift({ ...inputFor('failed').attempts[0], at: input.now });
  input.attempts.push(...inputFor('human').attempts);
  assert.equal(judgeDelivery(input).state, 'SEND_FAILED');
  Object.assign(input.attempts[0], { sendStatus: 'SUCCESS', sentText: ' ', readbackText: ' ' });
  assert.equal(judgeDelivery(input).state, 'READBACK_MISSING');
});
test('同時刻の受領は有効で未来の試行は含めない', () => {
  const input = inputFor('received');
  input.inbound[0].at = '2030-01-01T09:00:00+09:00';
  assert.equal(judgeDelivery(input).state, 'DONE');
  input.attempts[0].at = '2030-01-01T00:01:00Z';
  assert.equal(judgeDelivery(input).state, 'NOT_RETURNED');
});
test('現在・送信・受領の不正日時は例外にする', () => {
  for (const value of [undefined, null, '不明', '2030-02-30T00:00:00Z', '2030-01-01T25:00:00Z']) {
    const input = inputFor('received');
    assert.throws(() => judgeDelivery({ ...input, now: value }), /日時/);
    for (const key of ['attempts', 'inbound']) {
      assert.throws(() => judgeDelivery({ ...input, [key]: [{ ...input[key][0], at: value }] }), /日時/);
    }
  }
});
test('依頼の必須項目欠落を完了扱いしない', () => {
  for (const key of ['id', 'from', 'to', 'replyChat', 'backupRoutes']) {
    const input = inputFor('received');
    delete input.request[key];
    assert.throws(() => judgeDelivery(input), /必須/);
  }
});

function claims(id, allowed, rejected) {
  const result = judgeDelivery(inputFor(id));
  for (const text of allowed) assert.equal(checkClaim(text, result).ok, true, text);
  for (const text of rejected) assert.equal(checkClaim(text, result).ok, false, text);
}
test('送信の証拠が無い場合でも否定・未確認の報告は通る', () => {
  claims('empty', ['届いたか未確認', 'まだ届いていません', '完了していません', '未完了', '送っていません'],
    ['送った', '送りました', '送信済み', '返しました', '送りました。受領未確認', '届いた', '届きました', '完了', '使えた']);
});
test('受領前の送信報告には受領未確認の明記が必要', () => {
  for (const id of ['sent', 'overdue', 'all']) {
    claims(id, ['送った。受領未確認', '受領未確認です。返しました'],
      ['送った', '送りました', '送信済み', '返しました', '届いたか未確認。完了しました', '受領未確認だが届いた']);
  }
});
test('受領済みでも利用の確認が必要な場合の言い切り', () => {
  for (const id of ['need', 'expired']) {
    claims(id, ['届いた', '届きましたが使えなかった', '送った'], ['完了', '使えた']);
  }
  claims('used', ['完了', '使えた', '届いた', '送った'], []);
});

const cli = fileURLToPath(new URL('./ai-reply-receipt-check.mjs', import.meta.url));
function run(t, args, content, status) {
  const dir = mkdtempSync(join(tmpdir(), 'receipt-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'input.txt');
  writeFileSync(file, content);
  const result = spawnSync(process.execPath, [cli, ...args, file], { encoding: 'utf8' });
  assert.equal(result.status, status, result.stderr);
  if (status === 2) {
    assert.match(result.stderr, /入力エラー/);
    assert.equal(result.stdout, '');
    return;
  }
  assert.equal(result.stderr, '');
  return JSON.parse(result.stdout);
}
test('判定コマンドは完了で0、未完了で1、入力エラーで2を返す', t => {
  const check = (id, claim, status) => run(t, ['--case'], JSON.stringify({ ...inputFor(id), claim }), status);
  assert.equal(check('used', '完了', 0).claim.ok, true);
  assert.equal(check('sent', '完了', 1).claim.ok, false);
  assert.equal(check('sent', '送った。受領未確認', 1).claim.ok, true);
  assert.equal(check('received', undefined, 0).state, 'DONE');
  run(t, ['--case'], '{', 2);
  run(t, ['--case'], JSON.stringify({ ...inputFor('used'), now: '不正' }), 2);
});
test('様式コマンドは合格で0、不合格で1、種類の誤りで2を返す', t => {
  const format = kind => ['--format', kind, '--file'];
  assert.equal(run(t, format('request'), requestText, 0).ok, true);
  assert.equal(run(t, format('receipt'), header, 1).ok, false);
  run(t, format('other'), header, 2);
});

test('再送から59.999秒後は確認待ちで失敗した試行は待ち時間を延ばさない', () => {
  const input = inputFor('overdue');
  input.attempts.push({ ...input.attempts[0], at: '2030-01-01T00:00:59Z' });
  input.attempts.push({ ...inputFor('failed').attempts[0], at: '2030-01-01T00:01:30Z' });
  input.now = '2030-01-01T00:01:58.999Z';
  assert.equal(judgeDelivery(input).state, 'SENT_UNCONFIRMED');
  input.now = '2030-01-01T00:01:59Z';
  assert.equal(judgeDelivery(input).state, 'RECEIPT_OVERDUE');
});

test('否定や疑問はその箇所だけを除外する', () => {
  claims('empty', ['使えたかは未確認', '届いたか確認できていない', '届きましたか？', '送信済みではありません'],
    ['完了していませんが送りました', '届いた。使えたかは未確認', '未完了。送信済み']);
});
