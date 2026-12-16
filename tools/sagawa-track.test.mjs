/**
 * sagawa-track.test.mjs — 佐川急便追跡ツールのテスト
 *
 * Usage: node --test tools/sagawa-track.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSagawaHtml, normalizeTrackingNumber } from './sagawa-track.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, 'fixtures');

// ── 送り状番号の正規化 ──────────────────────────────────────────────

test('normalizeTrackingNumber: ハイフン区切りの12桁を正規化する', () => {
  assert.equal(normalizeTrackingNumber('4906-6928-6236'), '490669286236');
});

test('normalizeTrackingNumber: 空白混じりの12桁を正規化する', () => {
  assert.equal(normalizeTrackingNumber('4906 6928 6236'), '490669286236');
});

test('normalizeTrackingNumber: ハイフン・空白なしの12桁をそのまま返す', () => {
  assert.equal(normalizeTrackingNumber('490669286236'), '490669286236');
});

test('normalizeTrackingNumber: 12桁未満は null', () => {
  assert.equal(normalizeTrackingNumber('12345678901'), null);
});

test('normalizeTrackingNumber: 12桁超は null', () => {
  assert.equal(normalizeTrackingNumber('1234567890123'), null);
});

test('normalizeTrackingNumber: 空文字列は null', () => {
  assert.equal(normalizeTrackingNumber(''), null);
});

test('normalizeTrackingNumber: 数字以外を含む12桁を正規化する', () => {
  assert.equal(normalizeTrackingNumber('4906-6928-6236'), '490669286236');
});

// ── parseSagawaHtml: 正常系 ─────────────────────────────────────────

test('parseSagawaHtml: サンプルHTMLから期待値を正しく抽出する', () => {
  const html = fs.readFileSync(path.join(FIXTURES_DIR, 'sagawa-track-sample.html'), 'utf-8');
  const result = parseSagawaHtml(html);

  assert.equal(result.okurijoNo, '490669286236');
  assert.equal(result.ok, true);
  assert.equal(result.status, '輸送中');
  assert.equal(result.statusDetail, 'ただいま配達営業所へ輸送中です。');
  assert.equal(result.scheduledDeliveryDate, '12月17日');
  assert.equal(result.shippedDate, '2026年12月15日');
  assert.equal(result.pickupOffice, '浦添西営業所');
  assert.equal(result.deliveryOffice, '東大阪営業所');
  assert.equal(result.packageCount, '1個');
  assert.equal(result.error, null);

  // 履歴
  assert.equal(result.history.length, 3);

  assert.equal(result.history[0].status, '集荷');
  assert.equal(result.history[0].datetime, '12/15 17:16');
  assert.equal(result.history[0].office, '浦添西営業所');

  assert.equal(result.history[1].status, '輸送中');
  assert.equal(result.history[1].datetime, '12/15 18:05');
  assert.equal(result.history[1].office, '南九州中継センター');

  assert.equal(result.history[2].status, '輸送中');
  assert.equal(result.history[2].datetime, '12/16 19:23');
  assert.equal(result.history[2].office, '関西中継センター');
});

// ── parseSagawaHtml: 該当なし ───────────────────────────────────────

test('parseSagawaHtml: 該当なしページで ok:false になる', () => {
  const html = fs.readFileSync(path.join(FIXTURES_DIR, 'sagawa-track-notfound.html'), 'utf-8');
  const result = parseSagawaHtml(html);

  assert.equal(result.ok, false);
  assert.equal(result.okurijoNo, '000000000000');
  assert.ok(result.error, 'エラーメッセージが設定されていること');
});

// ── parseSagawaHtml: fetchedAt ──────────────────────────────────────

test('parseSagawaHtml: fetchedAt が ISO 日付形式であること', () => {
  const html = fs.readFileSync(path.join(FIXTURES_DIR, 'sagawa-track-sample.html'), 'utf-8');
  const result = parseSagawaHtml(html);

  assert.ok(result.fetchedAt, 'fetchedAt が設定されていること');
  assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(result.fetchedAt),
    `fetchedAt が ISO 8601 形式であること: ${result.fetchedAt}`);
});

// ── parseSagawaHtml: 空HTML ─────────────────────────────────────────

test('parseSagawaHtml: 無関係なHTMLはエラーになる', () => {
  const result = parseSagawaHtml('<html><body>Hello World</body></html>');
  assert.equal(result.ok, false);
  assert.ok(result.error, 'エラーメッセージが設定されていること');
});

// ── parseSagawaHtml: 数値文字参照のデコード ─────────────────────────

test('parseSagawaHtml: 数値文字参照が正しくデコードされること', () => {
  // 数値文字参照を含む最小限のHTML
  const html = `<!DOCTYPE html>
<html lang="ja">
<head><meta charset="Windows-31J"><title>&#20304;&#24029;&#24613;&#20415;</title></head>
<body>
<div id="contentsContainer">
<div class="contentsInner mt30">
<div id="main">
<section class="section">
<h1>&#12362;&#33655;&#29289;&#21839;&#12356;&#21512;&#12431;&#12379;&#12469;&#12540;&#12499;&#12473;</h1>
<div class="table_okurijo_index">
<table class="table_basic ttl01">
<tr>
<th class="detail">&#35443;&#32048;</th>
<th class="number">&#12362;&#21839;&#12356;&#21512;&#12379;&#36865;&#12426;&#29366;No.</th>
<th>&#26368;&#26032;&#33655;&#29289;&#29366;&#27841;</th>
</tr>
</table>
</div>
<dl class="toggle">
<dt id="list1">
<div class="table_okurijo_index">
<table class="table_basic ttl02">
<tbody>
<tr>
<th class="detail"><span class="detail_open">&#35443;&#32048;1</span></th>
<th class="number nowrap"><strong>123456789012</strong></th>
<th><span class="state">&#36664;&#36865;&#20013;</span></th>
</tr>
<tr>
<td colspan="3">&#12383;&#12384;&#12356;&#12414;&#37197;&#36948;&#21942;&#26989;&#25152;&#12408;&#36664;&#36865;&#20013;&#12391;&#12377;&#12290;<br>
<dl class="okurijo_info">
<dt>&#37197;&#36948;&#20104;&#23450;&#26085;&#12288;&#12288;&#65306;</dt>
<dd>12&#26376;20&#26085;</dd>
</dl>
</td>
</tr>
</tbody>
</table>
</div>
</dt>
</dl>
</section>
</div>
</div>
</div>
</body>
</html>`;

  const result = parseSagawaHtml(html);
  assert.equal(result.okurijoNo, '123456789012');
  assert.equal(result.status, '輸送中');
  assert.equal(result.statusDetail, 'ただいま配達営業所へ輸送中です。');
  assert.equal(result.scheduledDeliveryDate, '12月20日');
});
