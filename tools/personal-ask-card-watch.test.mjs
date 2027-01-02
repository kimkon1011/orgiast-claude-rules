import test from 'node:test';
import assert from 'node:assert/strict';
import { scanAskCards } from './lib/personal-ask-card-watch.mjs';

const now = Date.parse('2027-01-02T12:00:00+09:00');
const places = [{ name: '銀行', match: ['銀行'], routeVerifiedAt: '2027-01-02T11:00:00+09:00' }];
const scan = text => scanAskCards({ pc: '004', text, now, places });
const body = '銀行で次の順でお願いします。\n3. 「ワンタイムキーを送信する」を押す\n4. 暗証番号を入れ、「振込実行」を1回だけ押す';
const card = (heading, message = body) =>
  ['## ' + heading, '案内【金さんへ】', '', '```text', message, '```', ''].join('\n');
const date = '2027-01-02 11:59';

test('直前の見出しのEC番号または全文を使い、最初の日時から48時間ちょうどまで検出', () => {
  const text = card('EC-transfer_1 2026-12-31 12:00') + card('振込 ' + date)
    + card('2026-12-31 11:59 更新 ' + date);
  const { findings, undated } = scan(text.replaceAll('\n', '\r\n'));
  assert.equal(undated, 0);
  assert.deepEqual(findings.map(f => f.key), ['004/EC-transfer_1/PLACE_LINE_MISSING+PLACE_ROUTE_UNVERIFIED',
    '004/振込 ' + date + '/PLACE_LINE_MISSING+PLACE_ROUTE_UNVERIFIED']);
  assert.deepEqual(findings[0].codes, ['PLACE_LINE_MISSING', 'PLACE_ROUTE_UNVERIFIED']);
  assert.match(findings[0].messages[0], /【場所】/);
});

test('撤回済み、別の本文、正しい実測済みの依頼は通知しない', () => {
  const text = ['取り下げ', '渡さない', '送らない', '差し替え済み'].map(s => card(date + s)).join('')
    + card(date, '【取り下げ済み】\n' + body)
    + card(date).replace('【金さんへ】', '【金さんへ】\n別の説明')
    + card(date, '【場所】スマホで 銀行 → 振込（実測: 2027-01-02 11:00）\n' + body);
  assert.deepEqual(scan(text), { findings: [], undated: 0 });
});

test('日付不明は本文ごとに数え、空入力は0件', () => {
  assert.deepEqual(scan(card('日付なし') + card('2027-02-30 12:00')), { findings: [], undated: 2 });
  for (const text of ['', undefined]) assert.deepEqual(scan(text), { findings: [], undated: 0 });
});
