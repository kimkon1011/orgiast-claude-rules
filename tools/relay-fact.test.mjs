import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  addFact, cardForFact, detectText, injectForText, lintText, listFacts, selectCardFact, watchFacts,
} from './relay-fact.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, 'fixtures', 'relay-fact');
const fixture = (name) => fs.readFileSync(path.join(FIXTURES, name), 'utf8');
const temporary = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `relay-fact-${name}-`));

function sampleFact(overrides = {}) {
  return {
    id: '261219KNM-printry-phone', caseId: '261219KNM', subject: 'トレカ500枚の印刷先',
    vendor: 'プリントライ', vendorAliases: ['printry', 'printry.jp'], product: '大カットフライヤー',
    askedBy: '佐藤優奈', channel: '電話', answeredAt: '2026-12-11T17:00:00+09:00',
    relayPath: ['佐藤優奈', '金功勇', 'ふわ'],
    items: { '用紙': '上質紙180kのみ', '角丸': '指定可（標準3mm）', 'データ': 'Illustrator／Photoshop／PDF', '納期': '12/14(月)午前入稿→当日発送→12/15(火)着' },
    unknowns: ['価格', '63×88mmカットの可否'], verdict: 'positive', mainline: true,
    quote: '佐藤さんが電話したところで行ける', keywords: ['トレカ', 'KCT', '鹿沼'], status: 'received',
    recordedAt: '2026-12-12T10:00:00+09:00', recordedBy: 'test', ...overrides,
  };
}

function saved(root, fact = sampleFact()) {
  addFact({ root, caseId: '261219KNM', fact });
  return listFacts(root, '261219KNM');
}

test('A1 add: received と fragment 補完依頼の冪等性', () => {
  const root = path.join(temporary('a1'), 'relay-facts');
  const received = addFact({ root, caseId: '261219KNM', fact: sampleFact() });
  assert.equal(received.status, 'received');
  assert.equal(JSON.parse(fs.readFileSync(received.path, 'utf8')).product, '大カットフライヤー');
  const broken = sampleFact({ id: 'broken', product: '' });
  const first = addFact({ root, caseId: '261219KNM', fact: broken });
  const second = addFact({ root, caseId: '261219KNM', fact: broken });
  assert.equal(first.status, 'fragment');
  assert.ok(first.missing.includes('商品/プラン名'));
  assert.equal(first.outbox, second.outbox);
  const outbox = path.join(path.dirname(root), 'push-outbox');
  assert.equal(fs.readdirSync(outbox).filter((name) => name.includes('-relay-broken.md')).length, 1);
  assert.match(fs.readFileSync(first.outbox, 'utf8'), /佐藤さん/);
});

test('A2 detect: 伝聞結果だけを fragment にし質問を除く', () => {
  const result = detectText({ text: fixture('case1-relay-and-asks.txt'), caseId: '261219KNM' });
  assert.equal(result.length, 1);
  assert.equal(result[0].status, 'fragment');
  assert.deepEqual(result[0].missing, ['相手先', '回答項目']);
  assert.match(result[0].text, /電話したところで行ける/);
});

test('A3 detect: おっしゃっていた発送断片を拾う', () => {
  const result = detectText({ text: fixture('case1-hub-1211-1615-fragment.txt'), caseId: '261219KNM' });
  assert.equal(result.length, 1);
  assert.equal(result[0].status, 'fragment');
});

test('A4 detect: アクセアの金額・納期・紙を received にする', () => {
  const result = detectText({ text: fixture('case2-hub-1211-1951-acxea-complete.txt'), caseId: 'case2' });
  assert.equal(result.length, 1);
  assert.equal(result[0].status, 'received');
  assert.equal(result[0].vendor, 'アクセア');
});

test('B1 lint: 17時台 summary の未受領と別商品を止める', () => {
  const root = path.join(temporary('b1'), 'relay-facts');
  const issues = lintText({ text: fixture('case1-summary-008-1211-1720.md'), facts: saved(root) });
  assert.ok(issues.some((item) => item.code === 'STALE_UNRECEIVED'));
  assert.ok(issues.some((item) => item.code === 'PRODUCT_MISMATCH'));
  assert.ok(issues.some((item) => item.severity === 'error'));
});

test('B2 lint: 表で vendor と状態が別行でも未受領を止める', () => {
  const root = path.join(temporary('b2'), 'relay-facts');
  const issues = lintText({ text: fixture('case1-summary-008-1211-2030-allvendors.txt'), facts: saved(root) });
  assert.ok(issues.some((item) => item.code === 'STALE_UNRECEIVED'));
});

test('B3 lint: 判断資料の0社という全否定を止める', () => {
  const root = path.join(temporary('b3'), 'relay-facts');
  const issues = lintText({ text: fixture('case1-checklist-and-decision-1211-21xx.md'), facts: saved(root) });
  assert.ok(issues.some((item) => item.code === 'PENDING_NEGATIVE'));
});

test('B4 detect: DM経由の上質紙断片を拾う', () => {
  const result = detectText({ text: fixture('case1-order-008-1212-0830-paper-fragment.md'), caseId: '261219KNM' });
  assert.equal(result.length, 1);
  assert.equal(result[0].status, 'fragment');
  assert.ok(result[0].missing.includes('相手先'));
});

test('B5 lint: 訂正後は未受領・全否定なし、別商品だけ止める', () => {
  const root = path.join(temporary('b5'), 'relay-facts');
  const issues = lintText({ text: fixture('case1-summary-008-1212-0855-after.md'), facts: saved(root) });
  assert.ok(!issues.some((item) => item.code === 'STALE_UNRECEIVED'));
  assert.ok(!issues.some((item) => item.code === 'PENDING_NEGATIVE'));
  assert.ok(issues.some((item) => item.code === 'PRODUCT_MISMATCH'));
});

test('C1 card: 本線カードを先頭に置けば先頭・再質問違反なし', () => {
  const fact = sampleFact();
  const card = cardForFact(fact);
  for (const word of ['本線', 'プリントライ', '大カットフライヤー', '価格', '63×88mmカットの可否', '12/15']) assert.ok(card.includes(word));
  const issues = lintText({ text: `${card}\n\n作業報告`, facts: [fact], asksText: fixture('case1-relay-and-asks.txt') });
  assert.ok(!issues.some((item) => ['MAINLINE_NOT_TOP', 'REPEAT_ASK'].includes(item.code)));
});

test('C2 lint: 本線が21行目以降なら先頭欠落と再質問を出す', () => {
  const fact = sampleFact();
  const report = `${Array.from({ length: 21 }, (_, index) => `${index + 1}. B&P・トヨシコー・上質紙 項目${index + 1}`).join('\n')}\nプリントライ`;
  const issues = lintText({ text: report, facts: [fact], asksText: fixture('case1-relay-and-asks.txt'), top: 20 });
  assert.ok(issues.some((item) => item.code === 'MAINLINE_NOT_TOP'));
  assert.ok(issues.some((item) => item.code === 'REPEAT_ASK' && item.severity === 'error' && /2回/.test(item.message)));
});

test('C3 inject: 関係する order だけカードを返す', () => {
  const facts = [sampleFact()];
  const injected = injectForText({ text: fixture('case1-summary-008-1212-0855-after.md'), facts });
  assert.match(injected, /プリントライ/);
  assert.equal(injectForText({ text: 'エイト様20万円請求書', facts }), '');
  assert.equal(selectCardFact(facts).id, facts[0].id);
});

test('D1 watch: 関係節だけ lint し通知を重複させない', () => {
  const base = temporary('d1');
  const root = path.join(base, 'relay-facts');
  const reports = path.join(base, 'reports');
  fs.mkdirSync(reports);
  saved(root);
  const text = `## 無関係な節\n確約できる社は0社\n\n${fixture('case1-summary-008-1211-1720.md')}`;
  fs.writeFileSync(path.join(reports, 'summary-008.md'), text);
  const first = watchFacts({ root, reports: [reports], hours: 48, now: new Date('2026-12-12T02:00:00Z') });
  assert.ok(fs.existsSync(first.logFile));
  assert.ok(first.notices.length >= 1);
  const count = fs.readdirSync(path.join(base, 'push-outbox')).length;
  const second = watchFacts({ root, reports: [reports], hours: 48, now: new Date('2026-12-12T02:01:00Z') });
  assert.equal(second.notices.length, 0);
  assert.equal(fs.readdirSync(path.join(base, 'push-outbox')).length, count);
  assert.doesNotMatch(fs.readFileSync(first.logFile, 'utf8'), /無関係な節/);
});

test('E1 detect: 作業手順・指示・電話結果待ちを候補にしない', () => {
  const lines = [
    '- 内容: 正本ルールは GitHub の正本URL（https://github.com/kimkon1011/orgiast-claude-rules/blob/main/RULES-MASTER.md）から作業開始',
    '008の18:00中間報告は、(1) Web・メールで確認できる他社の納期可否、(2) 代替案（ブランク用紙＋EP-887A自社印刷）の用紙候補、の2点に絞ってください。佐藤さんの電話結果はふわが受け取って統合します。',
    '- 電話確認は佐藤さんと早川さんが並行して行います（重複可）。008は電話結果を待たず、自分の経路の調査を18:00中間報告へ入れてください。',
    '- 完成後は全ページを書き出し画像で目視確認し、崩れ・はみ出しが無いことを確認してから、スライドのリンクを summary-008 へ記録すること。期限は2026-12-12 18:00。',
  ];
  assert.deepEqual(detectText({ text: lines.join('\n'), caseId: '261219KNM' }), []);
});

test('D2a watch: --now 2026-12-11T18:00:00+09:00 なら17時台の節を通知する', () => {
  const base = temporary('d2a');
  const root = path.join(base, 'relay-facts');
  const reports = path.join(base, 'reports');
  fs.mkdirSync(reports);
  saved(root);
  const text = `## 追撃 20261211-1650-008-kct-card-deadline-chase 中間（2026-12-11 17:2x JST・REPORT.md が詳細）\n\n| 項目 | 結果 |\n|---|---|\n| プリントライ電話 | 008は実施せず（17:05指示で佐藤さん・早川さん担当）。結果は未受領 |\n`;
  fs.writeFileSync(path.join(reports, 'summary-008.md'), text);
  const result = watchFacts({ root, reports: [reports], hours: 48, now: new Date('2026-12-11T18:00:00+09:00') });
  assert.ok(result.notices.length >= 1);
});

test('D2 watch: --now 2026-12-14T09:00:00+09:00 なら古い節を通知しない', () => {
  const base = temporary('d2');
  const root = path.join(base, 'relay-facts');
  const reports = path.join(base, 'reports');
  fs.mkdirSync(reports);
  saved(root);
  const text = `## 追撃 20261211-1650-008-kct-card-deadline-chase 中間（2026-12-11 17:2x JST・REPORT.md が詳細）\n\n| 項目 | 結果 |\n|---|---|\n| プリントライ電話 | 008は実施せず（17:05指示で佐藤さん・早川さん担当）。結果は未受領 |\n`;
  fs.writeFileSync(path.join(reports, 'summary-008.md'), text);
  const result = watchFacts({ root, reports: [reports], hours: 48, now: new Date('2026-12-14T09:00:00+09:00') });
  assert.equal(result.notices.length, 0);
});

test('D3 watch: 日付の無い節は初回通知せず、2回目に内容が変わったら通知', () => {
  const base = temporary('d3');
  const root = path.join(base, 'relay-facts');
  const reports = path.join(base, 'reports');
  fs.mkdirSync(reports);
  saved(root);
  const initialText = `## 口頭確認メモ\nプリントライに佐藤さんが電話したところで行ける\n`;
  fs.writeFileSync(path.join(reports, 'summary-008.md'), initialText);
  const first = watchFacts({ root, reports: [reports], hours: 48, now: new Date('2026-12-12T11:00:00+09:00') });
  assert.equal(first.notices.length, 0, '初回は通知しない');
  const second = watchFacts({ root, reports: [reports], hours: 48, now: new Date('2026-12-12T11:05:00+09:00') });
  assert.equal(second.notices.length, 0, '内容が同じなら2回目も通知しない');
  const changedText = `## 口頭確認メモ\nプリントライに佐藤さんが電話したところで行ける。結果は未受領\n`;
  fs.writeFileSync(path.join(reports, 'summary-008.md'), changedText);
  const third = watchFacts({ root, reports: [reports], hours: 48, now: new Date('2026-12-12T11:10:00+09:00') });
  assert.equal(third.notices.length, 1, '内容が変わったら通知する');
  fs.writeFileSync(path.join(reports, 'summary-008.md'), `${changedText}追記\n`);
  const fourth = watchFacts({ root, reports: [reports], hours: 48, now: new Date('2026-12-12T11:15:00+09:00') });
  assert.equal(fourth.notices.length, 1, '再度内容が変わった場合も通知する');
});

test('D4 watch: --now より未来の日付の節は通知しない', () => {
  const base = temporary('d4');
  const root = path.join(base, 'relay-facts');
  const reports = path.join(base, 'reports');
  fs.mkdirSync(reports);
  saved(root);
  fs.writeFileSync(path.join(reports, 'summary-008.md'), '## 2026-12-13 09:00 予定\nプリントライの結果は未受領\n');
  const result = watchFacts({ root, reports: [reports], hours: 48, now: new Date('2026-12-12T11:00:00+09:00') });
  assert.equal(result.notices.length, 0);
});

test('E3 detect: 調査の結論（否定）は候補にしない（order-008.md L391）', () => {
  const line = '2. トレカ500枚：12/16リハまでに届く印刷社は現時点で無し。自前印刷の代替用紙（クリスピア等）の注文期限は 2026-12-12（必要日12/14 − リードタイム実測で逆算）…';
  const result = detectText({ text: line, caseId: '261219KNM' });
  assert.deepEqual(result, []);
});

test('E4 detect: 電話結果の語だけでは候補にせず、回答ラベル付きは received にする', () => {
  assert.deepEqual(detectText({ text: '電話結果：プリントライ 12/15着 4,000円', caseId: '261219KNM' }), []);
  const labelled = detectText({ text: '電話結果：プリントライ 納期：12/15着 金額：4,000円', caseId: '261219KNM' });
  assert.equal(labelled.length, 1);
  assert.equal(labelled[0].status, 'received');
  assert.equal(labelled[0].vendor, 'プリントライ');
});

test('E2 detect: 実データの確認結果4種を拾い、断片の missing を埋める', () => {
  const lines = [
    '- 金功勇の指定（2026-12-12、佐藤優奈確認DM経由で確認）：鹿沼プリンター用の上質紙は「上質紙 180k、500枚＋予備」。',
    fixture('case1-hub-1211-1615-fragment.txt').trim(),
    '[2026-12-11 19:51:39][line-chat] アクセア500枚裏面カラー納期：最短15日（火）金額：4,000+送料（紙変更するなら金額変わる）紙：上質紙が良いのでは。',
    '佐藤さんが電話したところで行ける',
  ];
  const result = detectText({ text: lines.join('\n'), caseId: '261219KNM' });
  assert.equal(result.length, 4);
  assert.equal(result[0].status, 'fragment');
  assert.ok(result[0].missing.includes('相手先'));
  assert.equal(result[1].status, 'fragment');
  assert.deepEqual(result[1].missing, ['相手先']);
  assert.equal(result[2].status, 'received');
  assert.equal(result[2].vendor, 'アクセア');
  assert.equal(result[3].status, 'fragment');
  assert.deepEqual(result[3].missing, ['相手先', '回答項目']);
  assert.ok(result.filter((candidate) => candidate.status === 'fragment').every((candidate) => candidate.missing.length > 0));
});
