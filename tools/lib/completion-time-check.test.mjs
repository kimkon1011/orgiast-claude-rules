import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCompletionTime } from './completion-time-check.mjs';

const now = '2026-12-26T13:09:52Z';
const nudge = { at: '2026-12-26T13:04:04Z', text: 'お振込みが確認できておりませんが、この後お振込頂けそうでしょうか？大至急ご確認いただけますか？' };
const history = [{ side: 'self', at: '2026-12-26T00:00:00Z', text: '承知しました。' }, nudge];
const report = '本日、10,000円をお振込みいたしました。';
const check = (text, messages = history) => checkCompletionTime({ text, messages, now });
const missing = 'COMPLETION_TIME_MISSING';
const contradiction = 'COMPLETION_TIME_CONTRADICTS_NUDGE';

test('催促後の振込報告では金額・本日・承認画面だけでは足りない', () => {
  const result = check(report + '振込依頼の承認完了画面を添付いたします。');
  assert.deepEqual(result.map(f => f.code), [missing]);
  assert.equal(result[0].severity, undefined);
  assert.match(result[0].fix, /node tools\/evidence-time.mjs/);
  assert.ok(result[0].nudge);
});
test('振込の補足と前後関係を日本時間で照合', () => {
  assert.deepEqual(check('振込依頼の承認は、本日16時07分に完了しておりました。ご連絡をいただく前に手続きは完了しておりましたが、説明が不足していました。'), []);
  assert.equal(check('22時08分に振込が完了しました。ご連絡をいただく前に対応しております。')[0].code, contradiction);
  assert.deepEqual(check('12月25日22時08分に振込が完了しました。ご連絡をいただく前に対応しております。'), []);
});
for (const [text, body] of [['発送済みです。','荷物はまだ配送されませんか'], ['申請を致しました。','提出はいつですか'], ['解約が完了しました。','キャンセルはどうなっていますか'], ['予約いたしております。','手配は？']]) {
  test(text + ' 同じ群の催促', () => assert.equal(check(text, [{ body, timestamp: nudge.at }])[0].code, missing));
}
for (const text of [
  'お振込みいただきありがとうございます', '本日中にお振込みいたします', 'お振込みは完了しましたでしょうか',
  '請求書を添付しました。お支払いをお願いいたします', 'お支払いが遅くなりました', '振込は完了していません。',
  '振込は完了していない状況です。', '振込が完了できず、申し訳ありません。', 'お振込みが完了しましたらご連絡ください。',
  '振込が完了次第、送ります。', '振込完了予定です。', 'お振込み頂きました。', '振込をしてくださいました。',
  '「振込が完了しました。」『入金済みです』', 'ご連絡を受けて先ほど振り込みました', 'ご連絡をいただいたあとに振込をしました。',
  '１６：０７にお振込みしました。', '16時です。' + report, report + '承認は16時07分です。', '12月25日付で振込済みです。', '12/25に送金しました。',
]) test('通す ' + text, () => assert.deepEqual(check(text), []));

for (const prefix of ['先ほど', '40時間30分', '8時間', '10時までに', '10時30分までに', '12/26', '12月26日']) {
  test(prefix + ' は時刻の代わりにしない', () => assert.equal(check(prefix + report)[0].code, missing));
}
test('催促の範囲・順不同・時刻不明・自分側', () => {
  for (const row of [{ ...nudge, text: '発送はまだ？' }, { ...nudge, at: '不明' }, { ...nudge, at: +new Date(now) - 72 * 3600000 - 1 }, { ...nudge, at: +new Date(now) + 1 }])
    assert.deepEqual(check(report, [row]), []);
  for (const own of [{ isSender: true }, { side: 'self' }, { party: 'internal' }, { direction: 'outbound' }])
    assert.deepEqual(check(report, [{ ...own, sentAt: now }, nudge]), []);
  assert.equal(check(report, [{ ...nudge, at: +new Date(now) - 72 * 3600000 }])[0].code, missing);
});
test('証跡のみなら支払は停止、他は警告。同一コードは停止を優先', () => {
  const ship = '発送が完了しました。控えを添付します。';
  assert.equal(check(ship, [])[0].severity, 'warning');
  const result = check(ship + report + report, []);
  assert.deepEqual(result.map(f => f.code), ['EVIDENCE_TIME_MISSING']);
  assert.equal(result[0].severity, undefined);
  assert.deepEqual(check(report + '請求書と見積書を添付しました。', []), []);
  assert.equal(check('<p>送金しました。</p><p>受付番号は123です。</p>', [])[0].code, 'EVIDENCE_TIME_MISSING');
});
test('当日の日付は日本時間で判定', () => {
  assert.equal(checkCompletionTime({ now: '2026-12-25T15:01:00Z', text: '12月26日振込済み。明細です。' })[0].code, 'EVIDENCE_TIME_MISSING');
});

test('予定や依頼は通す。完了報告に続く確認依頼では時刻を求める', () => {
  for (const text of ['振込は本日中に完了いたします。', '振込が完了しましたか。', '振込が完了した場合はご連絡をお願いします。', '振込依頼の承認完了画面を添付しました。'])
    assert.deepEqual(check(text), []);
  assert.equal(check('振込が完了しましたのでご確認ください。')[0].code, missing);
  assert.equal(check('12/26 22:08に振込が完了しました。ご連絡より前に処理済みです。')[0].code, contradiction);
});

test('認識や準備の説明だけなら通し、実施・完了の報告には時刻を求める', () => {
  const messages = [{ ...nudge, text: 'お支払いはいつになりますか' }];
  assert.deepEqual(check('退職に関する手続きと賃金のお支払いは別のものと認識しております。', messages), []);
  for (const phrase of ['しております', '理解しております', '承知いたしました', '存じております', '考えております', '思っています', '準備いたしております', '検討しています'])
    assert.deepEqual(check('支払いについて' + phrase + '。', messages), [], phrase);
  for (const phrase of ['完了しております', '完了しておりました', 'いたしております', '致しております']) {
    const text = 'お支払いは' + phrase + '。';
    assert.equal(check(text, messages)[0]?.code, missing, phrase);
    assert.deepEqual(check('16時07分に' + text, messages), []);
  }
});

test('いつも・いつでもは催促にせず、いつと未着・未確認の表現は拾う', () => {
  const incoming = text => [{ ...nudge, text }];
  for (const text of ['いつもお世話になっております。お支払いありがとうございます。', 'お支払いはいつでも結構です。'])
    assert.deepEqual(check('お支払いしました。', incoming(text)), []);
  for (const phrase of ['お振込みはいつですか', '返金はいつもらえますか', '送金が届いておりません', '入金が入っておりません',
    '振込を確認できていません', '振込がされておりません', '振込がされていません', '入金の確認が取れません']) {
    const messages = incoming(phrase + '。');
    assert.equal(check(report, messages)[0]?.code, missing, phrase);
    assert.deepEqual(check('16時07分に' + report, messages), []);
  }
});

test('受信や予定の時刻は前後の文から借りず、別に書かれた完了時刻は使う', () => {
  for (const other of ['22:03のご連絡ありがとうございます。', '22時3分にいただいたご連絡の件です。', '15時からの打ち合わせです。', '10時開始です。', '12月25日15時の打ち合わせです。']) {
    assert.equal(check(other + '本日お振込みいたしました。')[0]?.code, missing, other);
    assert.equal(check(report + other)[0]?.code, missing, other);
    assert.deepEqual(check(other + '振込は16時07分に完了しましたのでご連絡いたします。'), []);
  }
  assert.deepEqual(check('22:03のご連絡の件、振込は16時07分に完了しました。ご連絡より前です。'), []);
  assert.equal(check('22:03のご連絡の件、振込は22:08に完了しました。ご連絡より前です。')[0]?.code, contradiction);
});
