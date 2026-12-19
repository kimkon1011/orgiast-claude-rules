import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findMechanismClaims, parseEntityTags, checkMechanismClaims } from './lib/mechanism-claim.mjs';
import { main as checkCli } from './mechanism-claim-check.mjs';

test('CLI: 過去の事実だけなら「仕組みの主張はありません」、rc=0', async () => {
  const output = [];
  const rc = await checkCli(['check', '--text', 'タイマーは1つも付いていなかった', '--now', '2026-12-18T12:50:00+09:00'], {
    ledgerRows: [], log: text => output.push(text),
  });
  assert.equal(rc, 0);
  assert.deepEqual(output, ['仕組みの主張はありません']);
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// incident-text.txt の3文がすべて no-tag で不合格になる
test('incident-text の3文は no-tag', () => {
  const text = fs.readFileSync(
    'C:/Users/kimko/gb-reports/order-011-20261218-1305-011-kaizen-100/work/incident-text.txt',
    'utf8'
  ).replace(/\r/g, '');

  const claims = findMechanismClaims(text);
  assert.equal(claims.length, 3, '3つの仕組みの主張が検出されること');

  const result = checkMechanismClaims(text, { ledgerRows: [], tasks: [], now: Date.parse('2026-12-18T13:00:00+09:00') });
  assert.equal(result.ok, false);
  assert.equal(result.findings.length, 3);
  for (const f of result.findings) {
    assert.equal(f.reason, 'no-tag');
  }
});

// 札つき・台帳に行がある・期限が未来 → 合格
test('札つき・台帳に行あり・期限未来 → 合格', () => {
  const text = '段取りを組みます【実体】P-20261218-1137-01';
  const ledgerRows = [{
    promiseId: 'P-20261218-1137-01',
    deadline: Date.parse('2026-12-18T18:00:00+09:00'),
    deadlineRaw: '2026-12-18 18:00',
  }];
  const result = checkMechanismClaims(text, {
    ledgerRows,
    tasks: [],
    now: Date.parse('2026-12-18T13:00:00+09:00'),
  });
  assert.equal(result.ok, true);
  assert.equal(result.findings.length, 0);
});

// 札のIDが台帳に無い → unknown-id
test('札のIDが台帳に無い → unknown-id', () => {
  const text = '自動で回ります【実体】P-20261218-9999-99';
  const result = checkMechanismClaims(text, {
    ledgerRows: [{ promiseId: 'P-20261218-1137-01', deadline: Date.parse('2026-12-18T18:00:00+09:00'), deadlineRaw: '2026-12-18 18:00' }],
    tasks: [],
    now: Date.parse('2026-12-18T13:00:00+09:00'),
  });
  assert.equal(result.ok, false);
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].reason, 'unknown-id');
});

// 期限が過ぎている → expired
test('期限が過ぎている → expired', () => {
  const text = '毎朝確認します【実体】P-20261218-1137-01';
  const ledgerRows = [{
    promiseId: 'P-20261218-1137-01',
    deadline: Date.parse('2026-12-18T10:00:00+09:00'),
    deadlineRaw: '2026-12-18 10:00',
  }];
  const result = checkMechanismClaims(text, {
    ledgerRows,
    tasks: [],
    now: Date.parse('2026-12-18T13:00:00+09:00'),
  });
  assert.equal(result.ok, false);
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].reason, 'expired');
});

// 「タイマーは1つも付いていなかった」→ 対象外（過去の事実）
test('「タイマーは1つも付いていなかった」は対象外', () => {
  const text = 'タイマーは1つも付いていなかった';
  const claims = findMechanismClaims(text);
  assert.equal(claims.length, 0);
});

// 「自動で回りますか？」→ 対象外（疑問）
test('「自動で回りますか？」は対象外', () => {
  const text = '自動で回りますか？';
  const claims = findMechanismClaims(text);
  assert.equal(claims.length, 0);
});

// 「」の中の引用は対象外
test('「」の中の引用は対象外', () => {
  const text = '金さんから「段取りを組みます」と言われました';
  const claims = findMechanismClaims(text);
  assert.equal(claims.length, 0);
});

// parseEntityTags: 【実体】P-... と 【実体】task:...
test('parseEntityTags が正しく札を読む', () => {
  const text = '【実体】P-20261218-1137-01 と 【実体】task:015/振込準備';
  const tags = parseEntityTags(text);
  assert.equal(tags.length, 2);
  assert.equal(tags[0].tag, 'P-20261218-1137-01');
  assert.equal(tags[1].tag, 'task:015/振込準備');
});

// 札が次の行にある場合も有効
test('札が直後の行にあれば有効', () => {
  const text = '段取りを組みます。\n【実体】P-20261218-1137-01';
  const ledgerRows = [{
    promiseId: 'P-20261218-1137-01',
    deadline: Date.parse('2026-12-18T18:00:00+09:00'),
    deadlineRaw: '2026-12-18 18:00',
  }];
  const result = checkMechanismClaims(text, {
    ledgerRows,
    tasks: [],
    now: Date.parse('2026-12-18T13:00:00+09:00'),
  });
  assert.equal(result.ok, true);
  assert.equal(result.findings.length, 0);
});

// 「プッシュします」も対象
test('「プッシュします」は対象', () => {
  const text = 'プッシュします';
  const claims = findMechanismClaims(text);
  assert.equal(claims.length, 1);
  assert.ok(claims[0].sentence.includes('プッシュします'));
});

// 「見張っています」も対象
test('「見張っています」は対象', () => {
  const text = '見張っています';
  const claims = findMechanismClaims(text);
  assert.equal(claims.length, 1);
});

// > 引用行は対象外
test('> 引用行は対象外', () => {
  const text = '> 段取りを組みます';
  const claims = findMechanismClaims(text);
  assert.equal(claims.length, 0);
});
