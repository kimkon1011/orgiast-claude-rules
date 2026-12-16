import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchSagawaTracking, normalizeOkurijoNo, parseSagawaHtml } from './sagawa-track.mjs';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

test('数値文字参照をデコードして追跡結果と履歴を抽出する', async () => {
  const html = await readFile(path.join(fixtures, 'sagawa-track-sample.html'), 'utf8');
  const result = parseSagawaHtml(html);
  assert.equal(result.ok, true);
  assert.equal(result.okurijoNo, '490669286236');
  assert.equal(result.status, '輸送中');
  assert.equal(result.statusDetail, 'ただいま配達営業所へ輸送中です。');
  assert.equal(result.scheduledDeliveryDate, '12月17日');
  assert.equal(result.shippedDate, '2026年12月15日');
  assert.equal(result.pickupOffice, '浦添西営業所');
  assert.equal(result.deliveryOffice, '東大阪営業所');
  assert.equal(result.packageCount, '1個');
  assert.deepEqual(result.history, [
    { status: '集荷', datetime: '12/15 17:16', office: '浦添西営業所' },
    { status: '輸送中', datetime: '12/15 18:05', office: '南九州中継センター' },
    { status: '輸送中', datetime: '12/16 19:23', office: '関西中継センター' },
  ]);
});

test('送り状番号はハイフンと空白を除いて12桁を検証する', () => {
  assert.equal(normalizeOkurijoNo('4906-6928-6236'), '490669286236');
  assert.equal(normalizeOkurijoNo(' 4906 6928 6236 '), '490669286236');
  assert.equal(normalizeOkurijoNo('49066928623'), null);
  assert.equal(normalizeOkurijoNo('4906x6928x6236'), null);
});

test('該当なしページはページ上の文言をエラーにする', async () => {
  const html = await readFile(path.join(fixtures, 'sagawa-track-not-found.html'), 'utf8');
  const result = parseSagawaHtml(html);
  assert.equal(result.ok, false);
  assert.equal(result.error, 'お問い合わせの荷物は登録されておりません。');
});

test('HTTPエラーとタイムアウトは例外で落とさず結果にする', async () => {
  const forbidden = await fetchSagawaTracking('490669286236', {
    fetchImpl: async () => ({ ok: false, status: 403, statusText: 'Forbidden' }),
  });
  assert.equal(forbidden.ok, false);
  assert.equal(forbidden.error, 'HTTP 403 Forbidden');

  const timeout = await fetchSagawaTracking('490669286236', {
    timeoutMs: 5,
    fetchImpl: async (_url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(Error('aborted'), { name: 'AbortError' })));
    }),
  });
  assert.equal(timeout.ok, false);
  assert.equal(timeout.error, '0.005秒でタイムアウトしました。');
});
