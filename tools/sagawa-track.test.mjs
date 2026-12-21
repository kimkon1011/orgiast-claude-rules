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
import { parseSagawaHtml, normalizeTrackingNumber, fetchSagawaTracking, main } from './sagawa-track.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, 'fixtures');
const sample = fs.readFileSync(path.join(FIXTURES_DIR, 'sagawa-track-sample.html'), 'utf8');

test('配達予定日・営業所の空欄は出荷日や隣の項目で補完しない', () => {
  const html = `<span class="state">輸送中</span>
    <table><tr><th>お問い合せ送り状No.</th><td>490669286236</td></tr>
    <tr><th>出荷日</th><td>2026年12月15日</td></tr>
    <tr><th>集荷に関するお問い合せ</th><td></td></tr>
    <tr><th>配達に関するお問い合せ</th><td></td></tr>
    <tr><th>お荷物個数</th><td></td></tr></table>`;
  const result = parseSagawaHtml(html);
  assert.equal(result.ok, true);
  assert.equal(result.scheduledDeliveryDate, null);
  assert.equal(result.pickupOffice, null);
  assert.equal(result.deliveryOffice, null);
  assert.equal(result.packageCount, null);
});

test('ひらがなを含む最新状態・配達完了の詳細・空欄の履歴を保持する', () => {
  const result = parseSagawaHtml(`<table>
    <tr><th>490669286236</th><th><span class="state">お届け済み</span></th></tr>
    <tr><td colspan="3">配達は終了致しました。</td></tr></table>
    <table><tr><th>荷物状況</th><th>日時</th><th>担当営業所</th></tr>
    <tr><td>↓輸送中</td><td>12/16 19:23</td><td>関西中継センター</td></tr>
    <tr><td>⇒配達完了</td><td>12/17 10:00</td><td></td></tr></table>`);
  assert.equal(result.status, 'お届け済み');
  assert.equal(result.statusDetail, '配達は終了致しました。');
  assert.equal(result.history[1].office, null);
  assert.equal(result.scheduledDeliveryDate, null);
});

test('番号しかないページや照会不能のページを成功扱いしない', () => {
  assert.equal(parseSagawaHtml('<p>490669286236</p>').ok, false);
  const result = parseSagawaHtml('<table><tr><th>490669286236</th></tr><tr><td colspan="3">ただいまサービスを停止しております。</td></tr></table>');
  assert.equal(result.ok, false);
  assert.equal(result.error, 'ただいまサービスを停止しております。');
  const maintenance = parseSagawaHtml('<p>メンテナンスのためサービスを停止しております。</p>');
  assert.equal(maintenance.ok, false);
  assert.equal(maintenance.error, 'メンテナンスのためサービスを停止しております。');
});

test('script/style/comment を無視し、十六進数の文字参照も読む', () => {
  const result = parseSagawaHtml(`<script><span class="state">該当なし</span></script>
    <style>該当なし</style><!-- 該当なし -->` + sample.replace(/&#36664;/g, '&#x8f38;'));
  assert.equal(result.ok, true);
  assert.equal(result.status, '輸送中');
});

test('fetch: ブラウザ相当のヘッダー・20秒タイムアウト・取得時刻', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal;
  const result = await fetchSagawaTracking('490669286236', { fetchImpl: async (url, options) => {
    assert.equal(url, 'https://k2k.sagawa-exp.co.jp/p/web/okurijosearch.do?okurijoNo=490669286236');
    assert.match(options.headers['User-Agent'], /Mozilla/);
    assert.equal(options.headers['Accept-Language'], 'ja,en;q=0.9');
    signal = options.signal;
    t.mock.timers.tick(19_999);
    assert.equal(signal.aborted, false);
    return { ok: true, text: async () => sample };
  } });
  assert.equal(result.ok, true);
  assert.equal(new Date(result.fetchedAt).toISOString(), result.fetchedAt);
  t.mock.timers.tick(1);
  assert.equal(signal.aborted, false, '成功時にタイマーが解除される');
});

test('fetch: HTTP 403/5xx は結果のエラーにする', async () => {
  for (const status of [403, 503]) {
    const result = await fetchSagawaTracking('490669286236', { fetchImpl: async () => ({ ok: false, status, statusText: 'Unavailable' }) });
    assert.equal(result.ok, false);
    assert.match(result.error, new RegExp(`HTTP ${status}`));
  }
});

test('fetch: 通信例外でもタイマーを解放する', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal;
  const result = await fetchSagawaTracking('490669286236', { fetchImpl: async (_, options) => {
    signal = options.signal;
    throw new Error('offline');
  } });
  assert.equal(result.ok, false);
  assert.match(result.error, /通信エラー: offline/);
  t.mock.timers.tick(20_000);
  assert.equal(signal.aborted, false);
});

test('fetch: ヘッダー受信後の本文読み込みにも20秒制限を適用する', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let bodyStarted = false;
  const pending = fetchSagawaTracking('490669286236', { fetchImpl: async (_, { signal }) => ({
    ok: true,
    text: () => new Promise((_, reject) => {
      bodyStarted = true;
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    }),
  }) });
  await Promise.resolve();
  assert.equal(bodyStarted, true);
  t.mock.timers.tick(20_000);
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.error, 'タイムアウト（20秒経過）');
});

test('fetch: 異なる送り状番号の応答を返さない', async () => {
  const result = await fetchSagawaTracking('123456789012', { fetchImpl: async () => ({ ok: true, text: async () => sample }) });
  assert.equal(result.ok, false);
  assert.equal(result.okurijoNo, '123456789012');
  assert.match(result.error, /一致しません/);
});

test('CLI: 不正番号と通信失敗の後も順番に照会し、実リクエスト間だけ1秒待つ', async () => {
  const events = [];
  const output = [];
  const code = await main(['123', '4906-6928-6236', 'bad', '1234 5678 9012', '--json'], {
    fetchTracking: async number => {
      events.push(number);
      return { okurijoNo: number, ok: number === '123456789012', error: 'HTTP 503' };
    },
    sleep: async ms => { events.push(ms); },
    out: value => output.push(value),
  });
  assert.equal(code, 1);
  assert.deepEqual(events, ['490669286236', 1000, '123456789012']);
  const results = JSON.parse(output[0]);
  assert.deepEqual(results.map(result => result.ok), [false, false, false, true]);
  assert.equal(output.length, 1);
});

test('CLI: 日本語テキスト表示と引数なしの使用方法', async () => {
  const output = [];
  const code = await main(['4906-6928-6236'], { fetchTracking: async () => parseSagawaHtml(sample), out: text => output.push(text) });
  assert.equal(code, 0);
  assert.match(output.join('\n'), /状態: 輸送中/);
  assert.match(output.join('\n'), /配達予定日: 12月17日/);
  const errors = [];
  assert.equal(await main([], { err: text => errors.push(text) }), 1);
  assert.match(errors[0], /使用方法/);
});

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
  assert.equal(result.error, 'お荷物データが登録されておりません。');
});

// ── parseSagawaHtml: fetchedAt ──────────────────────────────────────

test('parseSagawaHtml: 時計を参照しない純粋関数であること', t => {
  const html = fs.readFileSync(path.join(FIXTURES_DIR, 'sagawa-track-sample.html'), 'utf-8');
  const result = parseSagawaHtml(html);
  t.mock.method(globalThis, 'Date', function () { throw new Error('parser must not read clock'); });
  assert.deepEqual(parseSagawaHtml(html), result);
  assert.equal(result.fetchedAt, null);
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
