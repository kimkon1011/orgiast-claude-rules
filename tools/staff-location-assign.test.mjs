import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAssignment, runCases, loadCatalog, findPerson, CASES } from './staff-location-assign.mjs';

const catalog = loadCatalog();

test('所在一覧に番地・部屋番号を書かない', () => {
  for (const person of catalog.people) {
    if (person.residence !== 'unknown') {
      assert.match(person.residence, /都|道|府|県|市|区/);
      assert.doesNotMatch(person.residence, /\d/);
    }
  }
});

test('名前解決', () => {
  assert.equal(findPerson(catalog, '澤山さん').id, 'sawayama-takatoshi');
  assert.equal(findPerson(catalog, 'なっちゃん').id, 'nomura-natsuko');
  assert.equal(findPerson(catalog, '野村那津子').id, 'nomura-natsuko');
  assert.equal(findPerson(catalog, '澤田武').id, 'sawada-takeshi');
});

test('定義したケースはすべて合格する', () => {
  const rows = runCases(catalog);
  const failed = rows.filter((row) => !row.pass);
  assert.equal(failed.length, 0, failed.map((row) => `${row.id}:${row.result.code}`).join(','));
  assert.ok(CASES.length >= 3);
});

test('店舗を離れる印刷・郵送はカフェもなっちゃんも不可', () => {
  const cafe = evaluateAssignment({ task: '書類を印刷して郵送して', location: '大阪', assignee: 'カフェスタッフ' }, catalog);
  const natchan = evaluateAssignment({ task: '書類を印刷して郵送して', location: '大阪', assignee: 'なっちゃん' }, catalog);
  assert.equal(cafe.ok, false);
  assert.equal(cafe.code, 'cafe-cannot-leave');
  assert.equal(natchan.ok, false);
  assert.equal(natchan.code, 'natsuko-no-mail');
  assert.match(natchan.reason, /金さん 2026-12-24.*岡崎さん澤口さん/);
  assert.deepEqual(natchan.suggested, ['岡崎さん', '澤口さん']);
  assert.deepEqual(cafe.suggested, natchan.suggested);
});

test('郵送の依頼先は岡崎さんと澤口さんの各表記で判定できる', () => {
  for (const assignee of ['岡崎友里恵', '岡﨑友里恵', '岡崎さん', '岡﨑さん', 'ゆりえ', 'yurie', '澤口穂南', '澤口さん', '沢口さん', 'ほなみ', 'ほなみさん']) {
    const result = evaluateAssignment({ task: '書類を出して', location: '郵便局', assignee }, catalog);
    assert.equal(result.ok, true, assignee);
    assert.equal(result.code, 'mail-assignee');
    assert.match(result.reason, /金さん 2026-12-24/);
  }
});

test('場所未指定の郵送や法務局の書類も郵送先の指定を優先する', () => {
  for (const task of ['レターパック', '発送', '投函', '法務局の書類を郵送']) {
    const result = evaluateAssignment({ task, assignee: '野村那津子' }, catalog);
    assert.equal(result.code, 'natsuko-no-mail');
    assert.deepEqual(evaluateAssignment({ task }, catalog).suggested, ['岡崎さん', '澤口さん']);
  }
});

test('住まい不明のアシスタントに法務局は割り振らない', () => {
  const result = evaluateAssignment({ task: '法務局で証明書を取って', location: '大阪', assignee: '田中歩' }, catalog);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'residence-unknown');
  assert.ok((result.suggested || []).includes('なっちゃん'));
});

test('倉庫の受取は澤田さんに限り、佐藤優奈さんには振らない', () => {
  const ok = evaluateAssignment({ task: '倉庫で荷物を受け取って', assignee: '澤田さん' }, catalog);
  const no = evaluateAssignment({ task: '倉庫で荷物を受け取って', assignee: '佐藤優奈' }, catalog);
  assert.equal(ok.ok, true);
  assert.equal(no.ok, false);
  assert.ok((no.suggested || []).includes('澤田武'));
});

for (const [task, location, assignee, ok, code, suggested] of [
  ['事務所で書類を印刷して', '大阪', 'カフェスタッフ', true, 'cafe-in-shop'],
  ['事務所で書類を印刷して', '大阪', 'なっちゃん', false, 'natsuko-only-when-leaving', ['カフェスタッフ']],
  ['書類に押印してスキャンして', '', '岡崎さん', true, 'cafe-in-shop'],
  ['役所で書類を受け取って', '大阪', 'なっちゃん', true, 'natchan-nearby'],
  ['役所で書類を受け取って', '大阪', 'カフェスタッフ', false, 'cafe-cannot-leave', ['なっちゃん']],
]) {
  test(`${task}（${assignee}）`, () => {
    const result = evaluateAssignment({ task, location, assignee }, catalog);
    assert.equal(result.ok, ok);
    assert.equal(result.code, code);
    if (suggested) assert.deepEqual(result.suggested, suggested);
  });
}

test('場所未指定の店内作業はカフェ優先。外出・郵送・倉庫があればそちらを優先', () => {
  for (const task of ['店内で整理', 'カフェで確認', 'その場で確認', '捺印', '印刷', '受け渡し', 'スキャン']) {
    const result = evaluateAssignment({ task, assignee: '野村那津子' }, catalog);
    assert.equal(result.code, 'natsuko-only-when-leaving');
    assert.match(result.reason, /18:32/);
    assert.deepEqual(evaluateAssignment({ task }, catalog).suggested, ['カフェスタッフ']);
    assert.equal(evaluateAssignment({ task, assignee: '澤口さん' }, catalog).code, 'cafe-in-shop');
  }
  for (const task of ['外での印刷', '店内で押印して持ち出し', '法務局の窓口に持参']) {
    assert.equal(evaluateAssignment({ task, assignee: 'なっちゃん' }, catalog).code, 'natchan-nearby');
    assert.equal(evaluateAssignment({ task, assignee: 'カフェスタッフ' }, catalog).code, 'cafe-cannot-leave');
  }
  assert.equal(evaluateAssignment({ task: '店内で印刷して投函', assignee: 'なっちゃん' }, catalog).code, 'natsuko-no-mail');
  assert.equal(evaluateAssignment({ task: '倉庫で印刷', assignee: '澤田さん' }, catalog).code, 'warehouse-staff');
});

test('店内作業でも住まいと持ち場の確認を省略しない', () => {
  for (const [assignee, code] of [['田中歩', 'residence-unknown'], ['佐藤優奈', 'too-far'], ['東邦鋼業', 'toho-kogyo']]) {
    assert.equal(evaluateAssignment({ task: '印刷', location: '大阪', assignee }, catalog).code, code);
  }
  assert.equal(evaluateAssignment({ task: '印刷', location: '札幌', assignee: '佐藤優奈' }, catalog).code, 'residence-near');
});

test('大阪という場所だけではなっちゃんに外出を依頼しない', () => {
  const input = { task: '書類を確認して', location: '大阪', assignee: 'なっちゃん' };
  const result = evaluateAssignment(input, catalog);
  assert.equal(result.ok, false);
  assert.deepEqual(result.suggested, ['カフェスタッフ']);
  assert.equal(evaluateAssignment({ ...input, task: '窓口で書類を確認して' }, catalog).ok, true);
});

test('外出が要るか読み取れない大阪の用事は、原則どおりカフェスタッフに頼める（堂々めぐりにしない）', () => {
  for (const [location, assignee] of [['大阪', 'カフェスタッフ'], ['', 'カフェスタッフ'], ['大阪', '岡崎さん'], ['大阪', '澤口さん']]) {
    const result = evaluateAssignment({ task: '書類を確認して', location, assignee }, catalog);
    assert.equal(result.ok, true, `${location}/${assignee}`);
    if (assignee === 'カフェスタッフ') assert.equal(result.code, 'cafe-default');
  }
  // どの判定でも、不可にした相手を候補に出さない。
  for (const item of CASES) {
    const result = evaluateAssignment(item, catalog);
    if (!result.ok && result.person) {
      assert.ok(!(result.suggested || []).some(name => (result.person.names || []).includes(name)), `${item.id}: ${result.code}`);
    }
  }
});

test('銀行・コンビニ・買い物は店を離れる用事として扱う', () => {
  for (const task of ['銀行で振り込んで', 'コンビニで支払って', '封筒を買いに行って', '収入印紙を買ってきて']) {
    assert.equal(evaluateAssignment({ task, location: '大阪', assignee: 'カフェスタッフ' }, catalog).code, 'cafe-cannot-leave', task);
    assert.equal(evaluateAssignment({ task, location: '大阪', assignee: 'なっちゃん' }, catalog).code, 'natchan-nearby', task);
  }
});
