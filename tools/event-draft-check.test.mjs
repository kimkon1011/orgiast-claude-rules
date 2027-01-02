import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkDrafts, parsePromises } from './event-draft-check.mjs';

// CLI でもこのファイルをそのまま summary として読める形にする。
const draft = `
【下書き5】HWJ／宛先：a@x.com／CC: b@y.com, team@x.com／送る条件: 承認後／出典：Gmail 1a2bb58dc6ab5c46 12/28 澤崎様メール
件名：Re: 【要確認】2月5日（金）株式会社オージャスト
拝啓
合計金額は、税別3,793,520円、税込4,172,872円です。
会場：2,004,095円
音響: 110,000円
照明：932,800円
進行：101,818円
映像：150,000円
その他：494,807円
敬具
株式会社オージャスト
【ここまで】
`;
const check = (text, options) => checkDrafts(text, { year: 2027, ...options });
const errors = (from, to) => check(draft.replace(from, to)).errors.map(e => e.message).join('\n');

test('正常・全角コロン・CRLF・件名の未確定語は対象外', () => {
  assert.deepEqual(check(draft.replaceAll('\n', '\r\n')), { drafts: 1, errors: [], warns: [] });
});

test('件名と本文の曜日をすべて照合し、明示年を優先', () => {
  assert.match(errors('（金）', '（木）'), /2027-02-05 は金/);
  assert.equal(check(draft.replace('拝啓', '2月5日(木) 2/5（木） 2028年1月7日（金）')).errors.length, 2);
  assert.match(errors('拝啓', '2月29日（月）'), /存在しない/);
});

test('当日は同年、過去の月日は翌年、指定年は固定', () => {
  const text = draft.replace('2月5日（金）', '1月7日（木）');
  assert.match(checkDrafts(text, { today: '2027-12-20' }).errors[0].message, /2028-01-07 は金/);
  assert.equal(checkDrafts(text, { today: '2027-01-07' }).errors.length, 0);
  assert.equal(check(text, { today: '2027-12-20' }).errors.length, 0);
});

test('税額の誤り・切り捨て・四捨五入', () => {
  assert.match(errors('4,172,872', '4,172,873'), /税込/);
  for (const n of [115, 116]) assert.equal(errors('拝啓', '税別105円 税込' + n + '円'), '');
});

test('内訳は2行以上で照合', () => {
  assert.match(errors('494,807', '494,808'), /内訳の合計3793521円/);
  assert.equal(errors(/会場[^]*その他/, '一式'), '');
});

test('合計後の内訳6行だけを照合し、別節の倉庫梱包費は除く', () => {
  const text = draft.replace('拝啓', '拝啓\n前回：10,000円')
    .replace('会場：', '\n■内訳\n会場：')
    .replace('音響:', '（設営を含む）\n音響:');
  for (const boundary of ['\n■機材運搬費', '■機材運搬費', '　']) {
    const sample = text.replace('敬具', boundary + '\n・倉庫梱包費：40,000円\n敬具');
    assert.deepEqual(check(sample).errors, []);
    assert.match(check(sample.replace('494,807', '494,808')).errors[0].message, /内訳の合計3793521円/);
  }
});

test('伏せ字・未確定語、署名、敬具', () => {
  for (const word of ['○○', '〇〇', 'XX', 'ＸＸ', 'TBD', '未確認', '要確認', '【要', '{{']) {
    assert.match(errors('拝啓', word), /未確定語/);
  }
  assert.match(errors('\n株式会社オージャスト', ''), /署名/);
  const result = check(draft.replace('敬具', ''));
  assert.equal(result.errors.length, 0);
  assert.equal(result.warns.length, 1);
});

test('LINE あては署名だけを省き、メールでは署名を必須にする', () => {
  const unsigned = draft.replace('\n株式会社オージャスト', '');
  for (const to of ['LINE「BIGT」グループ（川村さん）', 'line グループ', '　 Line グループ']) {
    assert.deepEqual(check(unsigned.replace('a@x.com', to)).errors, []);
  }
  assert.match(check(unsigned.replace('a@x.com', 'a@example.com')).errors[0].message, /署名/);
});

test('LINE あてでも本文の伏せ字を検出する', () => {
  const text = draft.replace('a@x.com', 'LINE').replace('\n株式会社オージャスト', '\n【要確認】');
  assert.match(check(text).errors[0].message, /伏せ字/);
});

test('約束はIDごと、各行のいずれかを本文だけで照合', () => {
  const promised = parsePromises('5: 音楽|音響\n5: 2月5日|日程\nA1: 料理');
  assert.deepEqual(check(draft, { promised }).errors, [{ id: '5', message: '未記載の約束: 2月5日|日程' }]);
  assert.throws(() => parsePromises('5: 日程|'));
});

test('必須欄と件名位置、CCの完全一致', () => {
  assert.match(errors('宛先：a@x.com', ''), /宛先/);
  assert.match(errors('承認後', ''), /送る条件/);
  assert.match(errors('件名', '\n件名'), /件名/);
  assert.equal(check(draft, { requireCc: 'TEAM@x.com' }).errors.length, 0);
  assert.equal(check(draft, { requireCc: 'am@x.com' }).errors.length, 1);
  assert.equal(check(draft.replace('CC:', ''), { requireCc: 'team@x.com' }).errors.length, 1);
});

test('終端欠落でも次の下書きと混ぜず、対象ゼロは成功させない', () => {
  const text = draft.replace('【ここまで】', '') + draft.replace('下書き5', '下書きA1');
  assert.match(check(text).errors[0].message, /ここまで/);
  assert.deepEqual(check(text, { only: 'A1' }), { drafts: 1, errors: [], warns: [] });
  assert.throws(() => check(text, { only: '99' }));
});

test('送る条件に相対表現を含むとエラー、本文の同上は対象外', () => {
  for (const condition of ['同左', '同上', '同前', '上に同じ', '前に同じ', '条件は同左（承認後）']) {
    assert.equal(errors('承認後', condition), '送る条件が相対の書き方（同左など）です。条件をそのまま書いてください');
  }
  assert.equal(errors('拝啓', '拝啓\n会場は同上です。'), '');
});

test('出典があれば必須指定でも通る', () => {
  assert.deepEqual(check(draft.replace('出典：', '出典: '), { requireSource: true }),
    { drafts: 1, errors: [], warns: [] });
});

const withoutSource = `
【下書き6】宛先：a@x.com／送る条件：承認後
件名：会場のご案内
株式会社オージャスト
【ここまで】
`;

test('出典なし・空欄は通常は警告のみ、必須指定でエラー', () => {
  const issues = [{ id: '6', message: '見出しに出典（宛先アドレスをどこで知ったか）がありません' }];
  for (const text of [withoutSource, withoutSource.replace('承認後', '承認後／出典：　')]) {
    assert.deepEqual(check(text), { drafts: 1, errors: [], warns: issues });
    assert.deepEqual(check(text, { requireSource: true }), { drafts: 1, errors: issues, warns: [] });
  }
});

test('CLI 終了コードとJSON', () => {
  const cli = (...args) => spawnSync(process.execPath, [
    fileURLToPath(new URL('./event-draft-check.mjs', import.meta.url)), ...args,
  ], { encoding: 'utf8' });
  const args = ['--file', fileURLToPath(import.meta.url), '--year', '2027', '--only', '5'];
  const ok = cli(...args, '--json');
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(JSON.parse(ok.stdout), { drafts: 1, errors: [], warns: [] });
  assert.equal(cli(...args, '--require-source').status, 0);
  const missing = ['--file', fileURLToPath(import.meta.url), '--only', '6'];
  assert.equal(cli(...missing).status, 0);
  const strict = cli(...missing, '--require-source');
  assert.equal(strict.status, 1);
  assert.match(strict.stdout, /\[error\] 下書き6: 見出しに出典/);
  const fail = cli(...args, '--require-cc', 'missing@example.org');
  assert.equal(fail.status, 1);
  assert.match(fail.stdout, /\[error\] 下書き5: CC/);
  assert.equal(cli().status, 2);
  assert.equal(cli(...args, '--today', '2027-02-29').status, 2);
});
