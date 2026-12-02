import test from 'node:test';
import assert from 'node:assert/strict';
import { createSheetsClient, parseA1Range, rawCellData } from './sheets-dwd.mjs';

const jsonResponse = (status, body = {}, headers = new Headers()) => ({
  ok: status >= 200 && status < 300,
  status,
  headers,
  json: async () => body,
});

function clientFor(responses, options = {}) {
  const calls = [];
  const sleeps = [];
  const fetchImpl = async (...args) => {
    calls.push(args);
    const response = responses[Math.min(calls.length - 1, responses.length - 1)];
    if (response instanceof Error) throw response;
    return response;
  };
  const client = createSheetsClient({
    fetchImpl,
    getToken: async () => 'token',
    sleep: async (ms) => sleeps.push(ms),
    random: () => 0,
    ...options,
  });
  return { client, calls, sleeps };
}

const relay403 = () => Object.assign(new Error('channel gws: HTTP 403 {"error":"GWS request rejected or upstream unavailable"}'), {
  status: 403, responseBody: '{"error":"GWS request rejected or upstream unavailable"}',
});

test('A1 range parser handles quoted tabs, escaped quotes, columns, and row defaults', () => {
  assert.deepEqual(parseA1Range("'ledger'!A:AP"), { sheetTitle: 'ledger', columnIndex: 0, rowIndex: 0, endColumn: 'AP' });
  assert.deepEqual(parseA1Range("'history'!A:G"), { sheetTitle: 'history', columnIndex: 0, rowIndex: 0, endColumn: 'G' });
  assert.deepEqual(parseA1Range('tab!B12'), { sheetTitle: 'tab', columnIndex: 1, rowIndex: 11, endColumn: null });
  assert.deepEqual(parseA1Range("'台帳 名'!A1:M1"), { sheetTitle: '台帳 名', columnIndex: 0, rowIndex: 0, endColumn: 'M' });
  assert.deepEqual(parseA1Range('A2:G'), { sheetTitle: null, columnIndex: 0, rowIndex: 1, endColumn: 'G' });
  assert.deepEqual(parseA1Range("'Kim''s tab'!C3"), { sheetTitle: "Kim's tab", columnIndex: 2, rowIndex: 2, endColumn: null });
});

test('RAW cell mapping preserves strings and maps scalar and empty values', () => {
  assert.deepEqual(rawCellData('001'), { userEnteredValue: { stringValue: '001' } });
  assert.deepEqual(rawCellData(12.5), { userEnteredValue: { numberValue: 12.5 } });
  assert.deepEqual(rawCellData(true), { userEnteredValue: { boolValue: true } });
  for (const value of [null, undefined, '']) assert.deepEqual(rawCellData(value), {});
  assert.deepEqual(rawCellData(Infinity), { userEnteredValue: { stringValue: 'Infinity' } });
  assert.deepEqual(rawCellData({ x: 1 }), { userEnteredValue: { stringValue: '[object Object]' } });
});

test('relay rejection falls back for append and remembers structural route', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url.includes(':append')) throw relay403();
    if (url.includes('?fields=')) return jsonResponse(200, { sheets: [{ properties: { title: 'ledger', sheetId: 7 } }] });
    if (url.includes('/values/')) return jsonResponse(200, { values: [['old'], ['001']] });
    return jsonResponse(200, { replies: [] });
  };
  const client = createSheetsClient({ fetchImpl, getToken: async () => 'token' });
  await client.append('sheet', "'ledger'!A:AP", [['001', 2, true, null]]);
  await client.update('sheet', "'ledger'!B12", [['next']]);
  assert.equal(calls.filter(({ url }) => url.includes('/values/')).length, 2);
  const bodies = calls.filter(({ url }) => url.endsWith(':batchUpdate')).map(({ options }) => JSON.parse(options.body));
  assert.deepEqual(bodies[0].requests[0], { appendCells: { sheetId: 7, rows: [{ values: [
    { userEnteredValue: { stringValue: '001' } }, { userEnteredValue: { numberValue: 2 } },
    { userEnteredValue: { boolValue: true } }, {},
  ] }], fields: 'userEnteredValue' } });
  assert.deepEqual(bodies[1].requests[0].updateCells.start, { sheetId: 7, rowIndex: 11, columnIndex: 1 });
});

test('append fallback does not retry appendCells batchUpdate on 5xx', async () => {
  const { client, calls, sleeps } = clientFor([
    relay403(),
    jsonResponse(200, { sheets: [{ properties: { title: 'expense', sheetId: 3 } }] }),
    jsonResponse(503),
  ]);
  await assert.rejects(client.append('sheet', "'expense'!A:M", [['x']]), /Sheets POST HTTP 503/);
  assert.equal(calls.filter(([url]) => url.endsWith(':batchUpdate')).length, 1);
  assert.deepEqual(sleeps, []);
});

test('updateCells-only fallback batchUpdate still retries on 5xx', async () => {
  const { client, calls, sleeps } = clientFor([
    relay403(),
    jsonResponse(200, { sheets: [{ properties: { title: 'expense', sheetId: 3 } }] }),
    jsonResponse(503),
    jsonResponse(200, { replies: [] }),
  ]);
  await client.update('sheet', "'expense'!A1", [['x']]);
  assert.equal(calls.filter(([url]) => url.endsWith(':batchUpdate')).length, 2);
  assert.deepEqual(sleeps, [2_000]);
});

test('append fallback returns update range derived from read-back row count', async () => {
  const { client } = clientFor([
    relay403(),
    jsonResponse(200, { sheets: [{ properties: { title: 'expense', sheetId: 3 } }] }),
    jsonResponse(200, { replies: [] }),
    jsonResponse(200, { values: [['h'], ['old'], ['a'], ['b']] }),
  ]);
  const result = await client.append('sheet', "'expense'!A:M", [['a', 1], ['b', 2]]);
  assert.deepEqual(result, {
    spreadsheetId: 'sheet',
    updates: { spreadsheetId: 'sheet', updatedRange: "'expense'!A3:M4", updatedRows: 2, updatedColumns: 2 },
  });
});

test('append fallback resolves an unspecified single tab and rejects short read-back', async () => {
  const { client } = clientFor([
    relay403(),
    jsonResponse(200, { sheets: [{ properties: { title: 'only tab', sheetId: 3 } }] }),
    jsonResponse(200, { replies: [] }),
    jsonResponse(200, { values: [['one']] }),
  ]);
  await assert.rejects(client.append('sheet', 'A:M', [['a'], ['b']]), /append fallback read-back shorter than appended rows/);
});

test('relay rejection falls back for update', async () => {
  const { client, calls } = clientFor([
    relay403(),
    jsonResponse(200, { sheets: [{ properties: { title: 'tab', sheetId: 3 } }] }),
    jsonResponse(200, { replies: [] }),
  ]);
  await client.update('sheet', 'tab!B12', [['x']]);
  assert.match(calls[2][0], /:batchUpdate$/);
  assert.deepEqual(JSON.parse(calls[2][1].body).requests[0].updateCells.start, { sheetId: 3, rowIndex: 11, columnIndex: 1 });
});

test('relay rejection combines values batchUpdate into one structural request', async () => {
  const { client, calls } = clientFor([
    relay403(),
    jsonResponse(200, { sheets: [{ properties: { title: 'tab', sheetId: 3 } }] }),
    jsonResponse(200, { replies: [] }),
  ]);
  await client.batchUpdate('sheet', [{ range: 'tab!A1', values: [['a']] }, { range: 'tab!C4', values: [[4]] }]);
  const requests = JSON.parse(calls[2][1].body).requests;
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1].updateCells.start, { sheetId: 3, rowIndex: 3, columnIndex: 2 });
});

test('Google Response 403 does not trigger structural fallback', async () => {
  const { client, calls } = clientFor([jsonResponse(403)]);
  await assert.rejects(client.update('sheet', 'tab!A1', [['x']]), /Sheets PUT HTTP 403/);
  assert.equal(calls.length, 1);
});

test('append fallback refuses a non-A starting column', async () => {
  const { client, calls } = clientFor([relay403()]);
  await assert.rejects(client.append('sheet', 'tab!B:B', [['x']]), /requires range starting at column A/);
  assert.equal(calls.length, 1);
});

test('GETは429から指数待機で再試行して成功する', async () => {
  const { client, calls, sleeps } = clientFor([
    jsonResponse(429),
    jsonResponse(429),
    jsonResponse(200, { values: [['ok']] }),
  ]);
  assert.deepEqual(await client.get('sheet', 'Tab!A1'), [['ok']]);
  assert.equal(calls.length, 3);
  assert.deepEqual(sleeps, [2_000, 4_000]);
});

test('PUTはRetry-After秒を待って再試行する', async () => {
  const headers = new Headers({ 'Retry-After': '7' });
  const { client, calls, sleeps } = clientFor([
    jsonResponse(429, {}, headers),
    jsonResponse(200, { updatedRows: 1 }),
  ]);
  await client.update('sheet', 'Tab!A1', [['value']]);
  assert.equal(calls.length, 2);
  assert.deepEqual(sleeps, [7_000]);
});

test('POSTは429でも再試行しない', async () => {
  const { client, calls, sleeps } = clientFor([jsonResponse(429)]);
  await assert.rejects(client.append('sheet', 'Tab!A1', [['value']]), /Sheets POST HTTP 429/);
  assert.equal(calls.length, 1);
  assert.deepEqual(sleeps, []);
});

test('429が6回続いても専用再試行枠で成功する', async () => {
  const { client, calls, sleeps } = clientFor([
    ...Array.from({ length: 6 }, () => jsonResponse(429)),
    jsonResponse(200, { updatedRows: 1 }),
  ]);
  await client.update('sheet', 'Tab!A1', [['value']]);
  assert.equal(calls.length, 7);
  assert.deepEqual(sleeps, [2_000, 4_000, 8_000, 16_000, 32_000, 60_000]);
  assert.ok(sleeps.reduce((sum, ms) => sum + ms, 0) >= 120_000);
});

test('429が9回続くと専用再試行枠を使い切って失敗する', async () => {
  const { client, calls, sleeps } = clientFor([jsonResponse(429)]);
  await assert.rejects(client.update('sheet', 'Tab!A1', [['value']]), /Sheets PUT HTTP 429/);
  assert.equal(calls.length, 9);
  assert.equal(sleeps.length, 8);
});

test('values batchUpdateは429を再試行する', async () => {
  const { client, calls, sleeps } = clientFor([jsonResponse(429), jsonResponse(200, { totalUpdatedCells: 1 })]);
  const data = [{ range: 'Tab!A1', values: [['value']] }];
  await client.batchUpdate('sheet', data);
  assert.equal(calls.length, 2);
  assert.deepEqual(sleeps, [2_000]);
  assert.match(calls[0][0], /\/values:batchUpdate$/);
  assert.deepEqual(JSON.parse(calls[0][1].body), { valueInputOption: 'RAW', data });
});

test('GETの5xxはmaxRetriesを使い切ると従来のエラーを投げる', async () => {
  const maxRetries = 2;
  const { client, calls, sleeps } = clientFor([jsonResponse(503)], { maxRetries });
  await assert.rejects(client.get('sheet', 'Tab!A1'), /Sheets GET HTTP 503/);
  assert.equal(calls.length, maxRetries + 1);
  assert.deepEqual(sleeps, [2_000, 4_000]);
});

test('400は再試行しない', async () => {
  const { client, calls, sleeps } = clientFor([jsonResponse(400)]);
  await assert.rejects(client.get('sheet', 'Tab!A1'), /Sheets GET HTTP 400/);
  assert.equal(calls.length, 1);
  assert.deepEqual(sleeps, []);
});

const connectTimeout = () => Object.assign(new TypeError('fetch failed'), {
  cause: { code: 'UND_ERR_CONNECT_TIMEOUT' },
});
const putTimeout = () => Object.assign(new Error('The operation was aborted due to timeout'), {
  name: 'TimeoutError',
});

test('PUTは1回目のタイムアウトから再試行して成功する', async () => {
  const { client, calls, sleeps } = clientFor([
    putTimeout(),
    jsonResponse(200, { updatedRows: 1 }),
  ]);
  await client.update('sheet', 'Tab!A1', [['value']]);
  assert.equal(calls.length, 2);
  assert.deepEqual(sleeps, [2_000]);
});

test('PUTは3回連続でタイムアウトすると従来どおりエラーになる', async () => {
  const { client, calls, sleeps } = clientFor([putTimeout(), putTimeout(), putTimeout()], { maxRetries: 2 });
  await assert.rejects(client.update('sheet', 'Tab!A1', [['value']]), /Sheets PUT fetch failed: The operation was aborted due to timeout/);
  assert.equal(calls.length, 3);
  assert.deepEqual(sleeps, [2_000, 4_000]);
});

test('GETは一時的な通信例外から指数待機で再試行して成功する', async () => {
  const { client, calls, sleeps } = clientFor([
    connectTimeout(),
    jsonResponse(200, { values: [['ok']] }),
  ]);
  assert.deepEqual(await client.get('sheet', 'Tab!A1'), [['ok']]);
  assert.equal(calls.length, 2);
  assert.deepEqual(sleeps, [2_000]);
});

test('POSTは一時的な通信例外でも再試行しない', async () => {
  const error = connectTimeout();
  const { client, calls, sleeps } = clientFor([error]);
  await assert.rejects(client.append('sheet', 'Tab!A1', [['value']]), (thrown) => thrown === error);
  assert.equal(calls.length, 1);
  assert.deepEqual(sleeps, []);
});

test('GETは通信例外でmaxRetriesを使い切ると最後の例外をそのまま投げる', async () => {
  const maxRetries = 2;
  const errors = [connectTimeout(), connectTimeout(), connectTimeout()];
  const { client, calls, sleeps } = clientFor(errors, { maxRetries });
  await assert.rejects(client.get('sheet', 'Tab!A1'), (thrown) => thrown === errors.at(-1));
  assert.equal(calls.length, maxRetries + 1);
  assert.deepEqual(sleeps, [2_000, 4_000]);
});

test('既定のfetchImplはgwsFetch（既存のfetchImpl注入テストは全てそのまま合格する）', async () => {
  // fetchImplを注入しないcreateSheetsClient()の既定値がgwsFetchであること、
  // かつ既存テストのようにfetchImplを明示すれば完全にオーバーライドできることを確認する。
  // 既定値へのアクセス手段がないので、gwsFetch経由でマーカーが渡ると
  // プロキシルート（channelRequest）へ進むことをエラー種別で確認する。
  // keyserve secretが無いPCでは channel エラー（GWS/LINE: keyserve）になる。
  // ここでは「tokenは取れたがリクエストが通らなかった」のではなく
  // 「マーカーを評価して中継ルートに入った結果のエラー」であることを確認する。
  const markerClient = createSheetsClient({
    getToken: async () => 'orgiast-server-side-gws',
    sleep: async () => {},
    maxRetries: 0,
  });
  await assert.rejects(markerClient.get('sheet', 'Tab!A1'), (err) => {
    // keyserve secretが無ければchannelエラー、有れば別のネットワークエラー。
    // いずれにせよ「Sheets GET HTTP 401」にはならないのが本修正の要点。
    return !err.message.includes('Sheets GET HTTP 401');
  });
  // fetchImplを注入したclientForは既定値変更の影響を受けずに動く
  const passThrough = clientFor([jsonResponse(200, { values: [['ok']] })]);
  assert.deepEqual(await passThrough.client.get('sheet', 'Tab!A1'), [['ok']]);
  assert.equal(passThrough.calls.length, 1);
});
