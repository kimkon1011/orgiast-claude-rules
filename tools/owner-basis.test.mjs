import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { placedAtFromId } from './lib/order-parse.mjs';
import { topicKey, targetPcOf, evaluateOwnerBasis, findOwnerChurn } from './lib/owner-basis.mjs';

const { rows: rules, enforceFrom } = JSON.parse(fs.readFileSync(new URL('../config/owner-rules.json', import.meta.url), 'utf8'));
const valid = '担当の根拠: PC役割表#008 「その他イベント・Discord送信」';
const design = '担当の根拠: 決まり#R-046 「全体設計（複数のAI・PCにまたがる仕組み・体制・進め方の設計）は000が単独オーナー」';
const check = (orderText, targetPc = '008', options = {}) => evaluateOwnerBasis({ orderText, targetPc, rules, ...options });
function rejection(result, code) {
  assert.equal(result.ok, false);
  assert.equal(result.findings[0].severity, 'reject');
  assert.equal(result.findings[0].code, code);
  return result.findings[0].message;
}

const topic = 'kaizen-kinotec-contact';
const order = (suffix, text = '') => {
  const id = '20270102-' + suffix;
  return { id, pc: id.split('-')[2], text, placedAt: placedAtFromId(id) };
};
const incident = [
  order('0115-014-' + topic, '担当の根拠: 送信チェックをしているから014'),
  order('0120-000-' + topic, '担当の根拠: 全体設計だから000'),
  order('0130-014-' + topic + '-r1'),
  order('0140-000-' + topic + '-r2'),
  order('0155-008-' + topic, valid),
];
const now = placedAtFromId('20270102-0205');

test('事故の最初の2件は連想だけのため差し戻し、最終の008は合格', () => {
  for (const { id, pc, text } of incident.slice(0, 2)) {
    const message = rejection(check(text, pc, { id }), 'OWNER_BASIS_NO_CITATION');
    assert.match(message, /前例・言葉の表面・誰が似た作業をしているか、では決めない。規則の行を引用する。--list/);
  }
  assert.deepEqual(check(valid), { ok: true, findings: [] });
  assert.equal(check(design, '000').ok, true);
});

test('行の欠落・対象外の表・未知の行・捏造・短い抜粋・宛先違いを区別する', () => {
  rejection(check('本文に担当の根拠: とあるだけ'), 'OWNER_BASIS_MISSING');
  rejection(check('担当の根拠: 前例#008 「その他イベント」'), 'OWNER_BASIS_NO_CITATION');
  rejection(check('担当の根拠: 担当表#999 「その他イベント」'), 'OWNER_BASIS_UNKNOWN_ROW');
  for (const quote of ['「イベント」', '', '「展示会」', '説明 「展示会ブース」', '\n「展示会ブース」']) {
    rejection(check('担当の根拠: PC役割表#014 ' + quote, '014'), 'OWNER_BASIS_QUOTE_MISMATCH');
  }
  const message = rejection(check('担当の根拠: PC役割表#008 「その他イベント」', '014'), 'OWNER_BASIS_PC_MISMATCH');
  assert.match(message, /引用した行の担当は 008/);
});

test('写しの原文を1文字だけ変えると同じ正しい指示が不一致になる', () => {
  const copy = structuredClone(rules);
  const row = copy.find(r => r.id === 'PC役割表#008');
  row.quote = row.quote.replace('送信', '受信');
  assert.equal(check(valid).ok, true);
  rejection(check(valid, '008', { rules: copy }), 'OWNER_BASIS_QUOTE_MISMATCH');
});

test('箇条書き、全角半角と空白、同じ行・別の行での複数引用を許す', () => {
  for (const prefix of ['', '  ', '- ', '*', '■', ' ・ ', '　- ■ ']) {
    assert.ok(check(prefix + '担当の根拠：PC役割表#008「その他 イベント･Ｄｉｓｃｏｒｄ送信」').ok);
  }
  assert.ok(check('担当の根拠: PC役割表#019「相談対応(nishi＠・Sonnet)」', '019').ok);
  assert.ok(check('担当の根拠: PC役割表#014 「展示会ブース」、PC役割表#008「その他イベント」').ok);
  assert.ok(check('担当の根拠: 前例\n' + valid).ok);
  assert.ok(check('担当の根拠: PC役割表#004 「民泊」', '004').ok);
  rejection(check('担当の根拠: PC役割表#004 「民」', '004'), 'OWNER_BASIS_QUOTE_MISMATCH');
});

test('適用前は根拠行の有無によらず除外し、開始時刻から通常指示を照合する', () => {
  const run = (id, text = '') => check(text, '008', { id, enforceFrom });
  for (const text of ['', '担当の根拠: 前例']) {
    assert.equal(run('20270102-2359-008-test', text).skipped, true);
  }
  for (const name of ['pace', 'inbound-event-xyz', 'fuwa-patrol', 'ledger-check']) {
    assert.equal(run('20270103-0000-008-auto-' + name, '担当の根拠: 前例').skipped, true);
  }
  rejection(run('20270103-0000-008-test', '本文に pace と記載'), 'OWNER_BASIS_MISSING');
});

test('代行の照合は本文の元IDを優先し、読めない場合だけ再発行IDのPCを使う', () => {
  const id = '20270102-0205-000-kaizen-fuwa-owner-assignment-to011-r1';
  assert.equal(topicKey(id), 'kaizen-fuwa-owner-assignment');
  assert.equal(targetPcOf(id, '011'), '000');
  for (const label of ['元の指示ID', '元ID', '元の指示']) {
    const text = label + '： 20270102-0100-000-kaizen-fuwa-owner-assignment\n' + design;
    assert.equal(targetPcOf(id, '011', text), '000');
    assert.ok(check(text, targetPcOf(id, '011', text), { id }).ok);
    assert.equal(targetPcOf(id, '011', text.replace('-000-', '-008-')), '008');
    assert.equal(targetPcOf(incident[0].id, '014', text), '014');
  }
});

test('5件を時刻順に並べると4回・3通りでstop、理由不足には変更した各IDを付ける', () => {
  const [churn, ...missing] = findOwnerChurn([...incident].reverse(), { now });
  assert.equal(churn.code, 'OWNER_CHURN');
  assert.equal(churn.id, incident[4].id);
  assert.equal(churn.severity, 'stop');
  assert.match(churn.message, /担当が 4 回付け替わった（014→000→014→000→008）/);
  assert.deepEqual(missing.map(f => f.id), incident.slice(1).map(o => o.id));
  assert.ok(missing.every(f => f.code === 'OWNER_CHURN_NO_REASON' && f.severity === 'reject'));
  assert.ok([churn, ...missing].every(f => f.topic === topic));
});

test('3通りなら2回でstop、2通りなら2回までwarnで3回からstop', () => {
  assert.equal(findOwnerChurn([incident[0], incident[1], incident[4]], { now })[0].severity, 'stop');
  assert.equal(findOwnerChurn(incident.slice(0, 3), { now })[0].severity, 'warn');
  assert.equal(findOwnerChurn(incident.slice(0, 4), { now })[0].severity, 'stop');
});

test('同じ宛先の改版・代行は数えず、kaizen-relayの宛先変更は改版でも数える', () => {
  const initial = order('0100-014-kaizen-relay');
  const same = order('0110-014-kaizen-relay-r1');
  const proxy = order('0120-011-kaizen-relay-to011-r1', '元ID: ' + initial.id);
  const changed = order('0130-008-kaizen-relay-r2', '■前回の根拠が外れた理由: イベント運営');
  const repeat = order('0140-008-kaizen-relay-r3');
  const group = [initial, same, proxy];
  assert.deepEqual(findOwnerChurn(group, { now }), []);
  const findings = findOwnerChurn([...group, changed, repeat], { now });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].id, changed.id);
  assert.equal(findings[0].severity, 'warn');
  assert.match(findings[0].message, /1 回付け替わった（014→008）/);
});

test('期間外、未来、別の案件の宛先を混ぜない', () => {
  const orders = [order('0104-000-a'), order('0105-008-a'), order('0200-000-b'), order('0206-014-a')];
  assert.deepEqual(findOwnerChurn(orders, { now, windowHours: 1 }), []);
  assert.equal(findOwnerChurn(orders, { now, windowHours: 2 })[0].severity, 'warn');
});
