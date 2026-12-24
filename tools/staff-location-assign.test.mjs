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
