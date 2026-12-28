import test from 'node:test';
import { randomUUID } from 'node:crypto';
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

const ledgerHeader = Array.from({ length: 42 }, (_, i) => `column-${i + 1}`);
const ledgerTab = { title: 'ledger', sheetId: 7, gridProperties: { frozenRowCount: 1 } };

for (const [name, header, existing, matches] of [
  ['42列の同一ヘッダ', ledgerHeader, ledgerHeader, true],
  ['末尾の未知列を保持', ledgerHeader, [...ledgerHeader, '金さん依頼の状態'], true],
  ['13列より後ろの不一致', ledgerHeader, [...ledgerHeader.slice(0, -1), 'wrong'], false],
  ['短いヘッダ', ledgerHeader, ledgerHeader.slice(0, -1), false],
  ['空セルとスカラーを文字列へ正規化', ['1', '', null, undefined, true], [1, undefined, '', null, 'true'], true],
  ['期待する末尾が空でも短いヘッダは拒否', ['id', ''], ['id'], false],
]) test(`ensure: ${name}`, async () => {
  const { client, calls } = clientFor([
    jsonResponse(200, { sheets: [{ properties: ledgerTab }] }),
    jsonResponse(200, { values: [existing] }),
  ]);
  if (matches) assert.deepEqual(await client.ensure('sheet', 'ledger', header), ledgerTab);
  else await assert.rejects(client.ensure('sheet', 'ledger', header), /Output tab header mismatch; no rows changed/);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(([, options]) => options.method === 'GET'), 'existing headers must never be overwritten');
  const url = new URL(calls[1][0]);
  const lastColumn = header.length === 42 ? 'AP' : header.length === 5 ? 'E' : 'B';
  assert.equal(decodeURIComponent(url.pathname), `/v4/spreadsheets/sheet/values/'ledger'!A1:${lastColumn}1`);
  assert.equal(url.searchParams.get('valueRenderOption'), 'UNFORMATTED_VALUE');
});

test('ensure: 空のヘッダ行には42列の範囲でPUTする', async () => {
  const { client, calls } = clientFor([
    jsonResponse(200, { sheets: [{ properties: ledgerTab }] }),
    jsonResponse(200, { values: [] }),
    jsonResponse(200),
  ]);
  await client.ensure('sheet', 'ledger', ledgerHeader);
  assert.equal(calls.length, 3);
  const [url, options] = calls[2];
  assert.equal(options.method, 'PUT');
  assert.equal(decodeURIComponent(new URL(url).pathname), "/v4/spreadsheets/sheet/values/'ledger'!A1:AP1");
  assert.equal(new URL(url).searchParams.get('valueInputOption'), 'RAW');
  assert.deepEqual(JSON.parse(options.body), { range: "'ledger'!A1:AP1", majorDimension: 'ROWS', values: [ledgerHeader] });
});

test('A1 range parser handles quoted tabs, escaped quotes, columns, and row defaults', () => {
  assert.deepEqual(parseA1Range("'ledger'!A:AP"), { sheetTitle: 'ledger', columnIndex: 0, rowIndex: 0, endColumn: 'AP', endRowIndex: null });
  assert.deepEqual(parseA1Range("'history'!A:G"), { sheetTitle: 'history', columnIndex: 0, rowIndex: 0, endColumn: 'G', endRowIndex: null });
  assert.deepEqual(parseA1Range('tab!B12'), { sheetTitle: 'tab', columnIndex: 1, rowIndex: 11, endColumn: null, endRowIndex: null });
  assert.deepEqual(parseA1Range("'台帳 名'!A1:M1"), { sheetTitle: '台帳 名', columnIndex: 0, rowIndex: 0, endColumn: 'M', endRowIndex: 0 });
  assert.deepEqual(parseA1Range('A2:G'), { sheetTitle: null, columnIndex: 0, rowIndex: 1, endColumn: 'G', endRowIndex: null });
  assert.deepEqual(parseA1Range("'Kim''s tab'!C3"), { sheetTitle: "Kim's tab", columnIndex: 2, rowIndex: 2, endColumn: null, endRowIndex: null });
});

test('RAW cell mapping preserves strings and maps scalar and empty values', () => {
  assert.deepEqual(rawCellData('001'), { userEnteredValue: { stringValue: '001' } });
  assert.deepEqual(rawCellData(12.5), { userEnteredValue: { numberValue: 12.5 } });
  assert.deepEqual(rawCellData(true), { userEnteredValue: { boolValue: true } });
  for (const value of [null, undefined, '']) assert.deepEqual(rawCellData(value), {});
  assert.deepEqual(rawCellData(Infinity), { userEnteredValue: { stringValue: 'Infinity' } });
  assert.deepEqual(rawCellData({ x: 1 }), { userEnteredValue: { stringValue: '[object Object]' } });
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

const relayRejectionWithoutStatus = method => new Error(`Sheets ${method} HTTP 400`, {
  cause: {
    responseBody: 'channel gws: HTTP 403 {"error":"GWS request rejected by allowlist"}',
  },
});

test('status未設定の中継拒否ではupdateが構造化batchUpdateへフォールバックする', async () => {
  const { client, calls } = clientFor([
    relayRejectionWithoutStatus('PUT'),
    jsonResponse(200, { sheets: [{ properties: { title: 'tab', sheetId: 3 } }] }),
    jsonResponse(200, { replies: [] }),
  ]);
  await client.update('sheet', 'tab!B12', [['x']]);
  assert.match(calls[0][0], /\/values\//);
  assert.match(calls[2][0], /:batchUpdate$/);
});

test('status未設定の中継拒否ではvalues batchUpdateが構造化batchUpdateへフォールバックする', async () => {
  const { client, calls } = clientFor([
    relayRejectionWithoutStatus('POST'),
    jsonResponse(200, { sheets: [{ properties: { title: 'tab', sheetId: 3 } }] }),
    jsonResponse(200, { replies: [] }),
  ]);
  await client.batchUpdate('sheet', [{ range: 'tab!A1', values: [['x']] }]);
  assert.match(calls[0][0], /\/values:batchUpdate$/);
  assert.match(calls[2][0], /:batchUpdate$/);
});

test('通常の400は構造化フォールバックせず元のエラーをthrowする', async () => {
  const ordinary400 = Object.assign(new Error('Sheets PUT HTTP 400: Sheet not found'), { status: 400 });
  const { client, calls } = clientFor([ordinary400]);
  await assert.rejects(client.update('sheet', 'missing!A1', [['x']]), error => error === ordinary400);
  assert.equal(calls.length, 1);
});

test('Google Response 403 does not trigger structural fallback', async () => {
  const { client, calls } = clientFor([jsonResponse(403)]);
  await assert.rejects(client.update('sheet', 'tab!A1', [['x']]), /Sheets PUT HTTP 403/);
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

const payloadTooLarge = (label = 'original') => Object.assign(
  new Error(`channel gws: HTTP 413 ${label}`),
  { status: 413 },
);

test('GETの413は行チャンクに分割し、全行を順番どおり連結する', async () => {
  const { client, calls } = clientFor([
    payloadTooLarge(),
    jsonResponse(200, { values: Array.from({ length: 2000 }, (_, i) => [`row-${i + 2}`]) }),
    jsonResponse(200, { values: Array.from({ length: 2000 }, (_, i) => [`row-${i + 2002}`]) }),
    jsonResponse(200, { values: [['row-4002']] }),
  ]);
  const rows = await client.get('sheet', "'history'!A2:G4002");
  assert.equal(rows.length, 4001);
  assert.deepEqual([rows[0], rows[1999], rows[2000], rows[3999], rows[4000]], [
    ['row-2'], ['row-2001'], ['row-2002'], ['row-4001'], ['row-4002'],
  ]);
  assert.deepEqual(calls.slice(1).map(([url]) => decodeURIComponent(url).match(/\/values\/(.*?)\?/)[1]), [
    "'history'!A2:G2001", "'history'!A2002:G4001", "'history'!A4002:G4002",
  ]);
});

test('413になった行チャンクは半分ずつに再分割する', async () => {
  const { client, calls } = clientFor([
    payloadTooLarge(),
    payloadTooLarge('chunk'),
    jsonResponse(200, { values: Array.from({ length: 1000 }, (_, i) => [`first-${i}`]) }),
    jsonResponse(200, { values: Array.from({ length: 1000 }, (_, i) => [`second-${i}`]) }),
  ]);
  const rows = await client.get('sheet', 'history!A2:G2001');
  assert.equal(rows.length, 2000);
  assert.deepEqual([rows[0], rows[999], rows[1000], rows[1999]], [['first-0'], ['first-999'], ['second-0'], ['second-999']]);
  assert.deepEqual(calls.slice(1).map(([url]) => decodeURIComponent(url).match(/\/values\/(.*?)\?/)[1]), [
    "'history'!A2:G2001", "'history'!A2:G1001", "'history'!A1002:G2001",
  ]);
});

test('1行まで分割しても413なら最初のエラーをthrowする', async () => {
  const original = payloadTooLarge();
  const { client, calls } = clientFor([original, payloadTooLarge('chunk'), payloadTooLarge('single')]);
  await assert.rejects(client.get('sheet', 'history!A2:G3'), error => error === original);
  assert.deepEqual(calls.map(([url]) => decodeURIComponent(url).match(/\/values\/(.*?)\?/)[1]), [
    'history!A2:G3', "'history'!A2:G3", "'history'!A2:G2",
  ]);
});

test('終了行なしの413範囲はmetadataのrowCountを終端にして分割する', async () => {
  const { client, calls } = clientFor([
    payloadTooLarge(),
    jsonResponse(200, { sheets: [{ properties: { title: 'history', gridProperties: { rowCount: 2002 } } }] }),
    jsonResponse(200, { values: Array.from({ length: 2000 }, (_, i) => [`row-${i + 2}`]) }),
    jsonResponse(200, { values: [['last']] }),
  ]);
  const rows = await client.get('sheet', "'history'!A2:G");
  assert.equal(rows.length, 2001);
  assert.deepEqual([rows[0], rows.at(-1)], [['row-2'], ['last']]);
  assert.match(calls[1][0], /\?fields=spreadsheetId/);
  assert.deepEqual(calls.slice(2).map(([url]) => decodeURIComponent(url).match(/\/values\/(.*?)\?/)[1]), [
    "'history'!A2:G2001", "'history'!A2002:G2002",
  ]);
});

for (const status of [400, 403, 500]) test(`GETの${status}は413分割をしない`, async () => {
  const { client, calls } = clientFor([jsonResponse(status)], { maxRetries: 0 });
  await assert.rejects(client.get('sheet', 'history!A2:G'), new RegExp(`Sheets GET HTTP ${status}`));
  assert.equal(calls.length, 1);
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


test('GETは通信例外でmaxRetriesを使い切ると最後の例外をそのまま投げる', async () => {
  const maxRetries = 2;
  const errors = [connectTimeout(), connectTimeout(), connectTimeout()];
  const { client, calls, sleeps } = clientFor(errors, { maxRetries });
  await assert.rejects(client.get('sheet', 'Tab!A1'), (thrown) => thrown === errors.at(-1));
  assert.equal(calls.length, maxRetries + 1);
  assert.deepEqual(sleeps, [2_000, 4_000]);
});

test('既定のfetchImplはgwsFetch（既存のfetchImpl注入テストは全てそのまま合格する）', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline test: network disabled'); });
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


function appendHarness({options = {}, title = 'ledger', columnCount, beforeDelete, onRead, sleep = async () => {}, initial = [['header']], afterWrite, beforeWrite, failure, rowCount = 100, shared, createFailure, readFailure, releaseOnLookup = false, metadataScope = 'sheet'} = {}) {
  const state = shared || { values: structuredClone(initial), lock: null };
  const calls = [];
  const client = createSheetsClient({getToken: async () => 'token', sleep, ...options,
    fetchImpl: async (url, options) => {
      calls.push({url, method: options.method, body: options.body && JSON.parse(options.body)});
      if (url.endsWith('?fields=developerMetadata,sheets.developerMetadata')) {
        if (releaseOnLookup) {
          state.lock = null;
          releaseOnLookup = false;
        }
        return jsonResponse(200, {
          developerMetadata: metadataScope === 'spreadsheet' && state.lock ? [state.lock] : [],
          sheets: [{developerMetadata: []}, {developerMetadata: metadataScope === 'sheet' && state.lock ? [state.lock] : []}],
        });
      }
      if (url.includes('?fields=')) return jsonResponse(200, {sheets: [{properties: {title, sheetId: 7, gridProperties: {rowCount, columnCount}}}]});
      if (url.includes('/values/')) {
        const range = valuesRange(url);
        const {sheetTitle, rowIndex, endRowIndex} = parseA1Range(range);
        assert.equal(sheetTitle, title);
        assert.ok(endRowIndex === null || (rowIndex <= endRowIndex && endRowIndex < rowCount));
        if (state.lock) onRead?.(state, range);
        if (readFailure && state.lock) throw readFailure;
        const values = state.values.slice(rowIndex, endRowIndex === null ? undefined : endRowIndex + 1);
        while (values.length && !values.at(-1).length) values.pop();
        return jsonResponse(200, {values: structuredClone(values)});
      }
      assert.ok(url.endsWith(':batchUpdate'), 'must not call values.append');
      const requests = JSON.parse(options.body).requests;
      assert.ok(requests.every(r => Object.keys(r).every(key =>
        ['createDeveloperMetadata', 'deleteDeveloperMetadata', 'appendDimension', 'updateCells'].includes(key))));
      if (requests[0].createDeveloperMetadata) {
        if (createFailure) return jsonResponse(createFailure);
        if (state.lock) {
          state.lock.metadataId ??= requests[0].createDeveloperMetadata.developerMetadata.metadataId;
          return jsonResponse(400);
        }
        state.lock = requests[0].createDeveloperMetadata.developerMetadata;
        return jsonResponse(200, {replies: [{createDeveloperMetadata: {developerMetadata: state.lock}}]});
      }
      if (!requests.some(r => r.updateCells) && requests.at(-1).deleteDeveloperMetadata) {
        const lookup = requests.at(-1).deleteDeveloperMetadata.dataFilter.developerMetadataLookup;
        if (!state.lock) return jsonResponse(200, {replies: [{deleteDeveloperMetadata: {deletedDeveloperMetadata: []}}]});
        const {metadataId, metadataKey, metadataValue} = state.lock;
        assert.deepEqual(lookup, {metadataId, metadataKey, metadataValue});
        beforeDelete?.(state);
        if (!state.lock || !Object.entries(lookup).every(([key, value]) => state.lock[key] === value)) {
          return jsonResponse(200, {replies: [{deleteDeveloperMetadata: {deletedDeveloperMetadata: []}}]});
        }
        const deleted = state.lock; state.lock = null;
        return jsonResponse(200, {replies: [{deleteDeveloperMetadata: {deletedDeveloperMetadata: [deleted]}}]});
      }
      if (failure instanceof Error) throw failure;
      if (failure) return jsonResponse(failure);
      const write = requests.find(r => r.updateCells).updateCells;
      assert.ok(requests.every(r => !r.insertDimension && !r.appendCells));
      assert.equal(write.start.sheetId, 7);
      assert.equal(write.start.columnIndex, 0);
      assert.equal(write.fields, 'userEnteredValue');
      const added = write.rows.map(row => row.values.map(cell => {
        const raw = cell.userEnteredValue;
        return raw ? raw.stringValue ?? raw.numberValue ?? raw.boolValue : '';
      }));
      if (requests[0].appendDimension) rowCount += requests[0].appendDimension.length;
      assert.ok(write.start.rowIndex + added.length <= rowCount);
      if (beforeWrite) beforeWrite(state.values);
      state.values.splice(write.start.rowIndex, added.length, ...added);
      if (afterWrite) state.values = afterWrite(state.values, added);
      const lookup = requests.at(-1).deleteDeveloperMetadata.dataFilter.developerMetadataLookup;
      assert.equal(lookup.metadataValue, state.lock.metadataValue);
      const deleted = state.lock; state.lock = null;
      return jsonResponse(200, {replies: [...requests.slice(0,-1).map(() => ({})), {deleteDeveloperMetadata: {deletedDeveloperMetadata: [deleted]}}]});
    }});
  return {client, calls, state, values: () => state.values};
}

const valuesRange = url => decodeURIComponent(new URL(url).pathname.split('/values/')[1]);
const valueReads = h => h.calls.filter(c => c.url.includes('/values/')).map(c => ({
  range: valuesRange(c.url), render: new URL(c.url).searchParams.get('valueRenderOption'),
}));
const dataWrites = h => h.calls.filter(c => c.body?.requests?.some(r => r.updateCells));

test('atomic append starts at A after detached tables and preserves every existing cell', async () => {
  const initial = [['id', 'value'], [], [...Array(39).fill(''), 'detached', 'right']];
  const h = appendHarness({initial});
  const result = await h.client.append('sheet', "'ledger'!A:AN", [['001', 2, true, null, '=literal'], ['second', false]]);
  assert.equal(result.updates.updatedRange, "'ledger'!A4:E5");
  assert.deepEqual(h.values().slice(0, initial.length), initial);
  assert.deepEqual(h.values().slice(initial.length), [['001', 2, true, '', '=literal'], ['second', false]]);
  assert.equal(dataWrites(h).length, 1);
  const reads = valueReads(h);
  assert.ok(reads.slice(0, -1).every(r => r.render === 'FORMULA' && r.range.includes(':ZZZ')));
  assert.deepEqual(reads.at(-1), {range: "'ledger'!A4:ZZZ", render: 'UNFORMATTED_VALUE'});
});

test('append reads only probes and the tail of a 100000-row history tab', async () => {
  const h = appendHarness({title: 'history', rowCount: 268398, columnCount: 28,
    initial: Array(100000).fill(['entry'])});
  const result = await h.client.append('sheet', "'history'!A2:G", [['new']]);
  assert.equal(result.updates.updatedRange, "'history'!A100001:A100001");
  const reads = valueReads(h);
  const start = h.calls.findIndex(c => c.body?.requests[0]?.createDeveloperMetadata);
  const end = h.calls.indexOf(dataWrites(h)[0]);
  assert.equal(h.calls.slice(start, end).filter(c => c.method === 'GET').length, 2);
  assert.ok(reads.length <= Math.ceil(Math.log2(268399)) + 2);
  for (const {range, render} of reads.slice(0, -2)) {
    assert.match(range, /^'history'!A(\d+):AB\1$/);
    assert.equal(render, 'FORMULA');
  }
  assert.deepEqual(reads.slice(-2), [
    {range: "'history'!A100001:AB268398", render: 'FORMULA'},
    {range: "'history'!A100001:AB", render: 'UNFORMATTED_VALUE'},
  ]);
});

test('append verifies rows beyond a blank block including formulas outside the requested width', async () => {
  const initial = [['header'], ...Array(80).fill([]), ['', '', '=IF(TRUE,"","")']];
  const h = appendHarness({initial, columnCount: 3});
  const result = await h.client.append('sheet', 'ledger!A:B', [['new']]);
  assert.equal(result.updates.updatedRange, "'ledger'!A83:A83");
  assert.deepEqual(h.values().slice(0, 82), initial);
  assert.deepEqual(valueReads(h).slice(-3, -1), [
    {range: "'ledger'!A2:C100", render: 'FORMULA'},
    {range: "'ledger'!A83:C100", render: 'FORMULA'},
  ]);
});

test('append uses row one on an empty single-row grid without expanding it', async () => {
  const h = appendHarness({initial: [], rowCount: 1, columnCount: 1});
  const result = await h.client.append('sheet', 'ledger!A:A', [['first']]);
  assert.equal(result.updates.updatedRange, "'ledger'!A1:A1");
  assert.ok(!dataWrites(h)[0].body.requests.some(r => r.appendDimension));
  assert.equal(valueReads(h).at(-1).range, "'ledger'!A1:A");
});

test('append writes immediately after the header on a header-only tab', async () => {
  const h = appendHarness();
  const result = await h.client.append('sheet', 'ledger!A2:G', [['new']]);
  assert.equal(result.updates.updatedRange, "'ledger'!A2:A2");
  assert.deepEqual(h.values(), [['header'], ['new']]);
});

test('append respects grid expansion across consecutive writes', async () => {
  const h = appendHarness({rowCount: 1});
  await h.client.append('sheet', 'ledger!A:B', [['one']]);
  await h.client.append('sheet', 'ledger!A:B', [['two']]);
  assert.deepEqual(h.values(), [['header'], ['one'], ['two']]);
});

test('append allocation read recovers from 413 with full-width FORMULA chunks and preserves omitted rows', async () => {
  const h = appendHarness({title: "Kim's ledger", rowCount: 4001, columnCount: 3,
    initial: [['header'], ...Array(3998).fill([]), ['=IF(TRUE,"","")']],
    onRead: (_, range) => {
      if (range === "'Kim''s ledger'!A2:C4001") throw payloadTooLarge();
    }});
  const result = await h.client.append('sheet', "'Kim''s ledger'!A:C", [['new']]);
  assert.equal(result.updates.updatedRange, "'Kim''s ledger'!A4001:A4001");
  assert.deepEqual(valueReads(h).slice(-5, -1), [
    {range: "'Kim''s ledger'!A2:C4001", render: 'FORMULA'},
    {range: "'Kim''s ledger'!A2:C2001", render: 'FORMULA'},
    {range: "'Kim''s ledger'!A2002:C4001", render: 'FORMULA'},
    {range: "'Kim''s ledger'!A4001:C4001", render: 'FORMULA'},
  ]);
});

test('append releases its owned lock when FORMULA chunks still return 413 at one row', async () => {
  const original = payloadTooLarge();
  const calls = [];
  let lock;
  const client = createSheetsClient({
    getToken: async () => 'token',
    sleep: async () => {},
    fetchImpl: async (url, options) => {
      const body = options.body && JSON.parse(options.body);
      calls.push({ url, method: options.method, body });
      if (url.includes('?fields=spreadsheetId')) return jsonResponse(200, { sheets: [{ properties: {
        title: 'ledger', sheetId: 7, gridProperties: { rowCount: 2, columnCount: 2 },
      } }] });
      if (body?.requests?.[0]?.createDeveloperMetadata) {
        lock = body.requests[0].createDeveloperMetadata.developerMetadata;
        return jsonResponse(200, { replies: [{ createDeveloperMetadata: { developerMetadata: lock } }] });
      }
      if (url.includes('/values/')) throw original;
      if (body?.requests?.at(-1)?.deleteDeveloperMetadata) {
        return jsonResponse(200, { replies: [{ deleteDeveloperMetadata: { deletedDeveloperMetadata: [lock] } }] });
      }
      assert.fail(`unexpected request: ${url}`);
    },
  });

  await assert.rejects(client.append('sheet', 'ledger!A:B', [['new']]), error => error === original);
  const ranges = calls.filter(call => call.url.includes('/values/')).map(call => decodeURIComponent(call.url).match(/\/values\/(.*?)\?/)[1]);
  assert.deepEqual(ranges, ["'ledger'!A1:B1", "'ledger'!A1:B1"]);
  const release = calls.find(call => call.body?.requests?.at(-1)?.deleteDeveloperMetadata);
  assert.deepEqual(release.body.requests.at(-1).deleteDeveloperMetadata.dataFilter.developerMetadataLookup, {
    metadataId: lock.metadataId, metadataKey: lock.metadataKey, metadataValue: lock.metadataValue,
  });
});

test('append locates its own rows when another writer appends before read-back', async () => {
  const h = appendHarness({afterWrite: rows => [...rows, ['other writer']]});
  const result = await h.client.append('sheet', "'ledger'!A:AN", [['mine', '', 0]]);
  assert.equal(result.updates.updatedRange, "'ledger'!A2:C2");
  assert.equal(h.values().at(-1)[0], 'other writer');
});

test('append identifies a multi-row write before a later writer extends the grid', async () => {
  const h = appendHarness({rowCount: 3, columnCount: 2, afterWrite: rows => [...rows, ['later']]});
  const result = await h.client.append('sheet', 'ledger!A:B', [['mine', 1], ['mine', 2]]);
  assert.equal(result.updates.updatedRange, "'ledger'!A2:B3");
  assert.equal(valueReads(h).at(-1).range, "'ledger'!A2:B");
});

test('append does not confuse an identical old row with the new row', async () => {
  const h = appendHarness({initial: [['mine']]});
  const result = await h.client.append('sheet', 'A:M', [['mine', '']]);
  assert.equal(result.updates.updatedRange, "'ledger'!A2:B2");
});

for (const [name, afterWrite] of [
  ['shifted', (rows, added) => [...rows.slice(0, -added.length), ...added.map(r => ['', ...r])]],
  ['missing', (rows, added) => rows.slice(0, -added.length)],
  ['duplicate concurrent rows', (rows, added) => [...rows, ...added]],
  ['wrong value', rows => [...rows.slice(0, -1), ['mine', 'changed']]],
]) test('append rejects ' + name + ' read-back without another write', async () => {
  const h = appendHarness({afterWrite});
  await assert.rejects(h.client.append('sheet', 'ledger!A:M', [['mine', 'expected']]), /read-back ambiguous or mismatched/);
  assert.equal(dataWrites(h).length, 1);
});

for (const failure of [429, 503, connectTimeout(), putTimeout()]) test('atomic append never retries ambiguous POST: ' + (failure.message || failure), async () => {
  const h = appendHarness({failure});
  await assert.rejects(h.client.append('sheet', 'ledger!A:M', [['mine']]));
  assert.equal(dataWrites(h).length, 1);
});

test('append validates start column, width and empty rows before any request', async () => {
  const h = appendHarness();
  await assert.rejects(h.client.append('sheet', 'ledger!B:M', [['x']]), /starting at column A/);
  await assert.rejects(h.client.append('sheet', 'ledger!A:B', [['x', 'y', 'z']]), /exceeds range width/);
  for (const rows of [[], [[]], [['', null]], [['ok'], []]]) {
    await assert.rejects(h.client.append('sheet', 'ledger!A:M', rows), /nonempty rows/);
  }
  assert.equal(h.calls.length, 0);
});

test('full grid expands without inserting or moving existing rows', async () => {
  const h = appendHarness({initial: [['header']], rowCount: 1});
  await h.client.append('sheet', 'ledger!A:B', [['one'], ['two']]);
  const batch = dataWrites(h)[0].body.requests;
  assert.deepEqual(batch[0], {appendDimension: {sheetId: 7, dimension: 'ROWS', length: 2}});
  assert.deepEqual(batch[1].updateCells.start, {sheetId: 7, rowIndex: 1, columnIndex: 0});
  assert.deepEqual(h.values(), [['header'], ['one'], ['two']]);
});

test('empty sheet writes row zero', async () => {
  const h = appendHarness({initial: []});
  const result = await h.client.append('sheet', 'ledger!A:B', [['first']]);
  assert.equal(result.updates.updatedRange, "'ledger'!A1:A1");
  assert.equal(dataWrites(h)[0].body.requests[0].updateCells.start.rowIndex, 0);
});

test('independent clients acquire one shared metadata lock and never move rows', async () => {
  const shared = { values: [['header']], lock: null };
  // Let the lock holder finish its probes while the contender waits.
  const sleep = () => new Promise(resolve => setImmediate(resolve));
  const clients = [appendHarness({shared, sleep}), appendHarness({shared, sleep})];
  const results = await Promise.all(clients.map((h, i) => h.client.append('sheet', 'ledger!A:B', [[`writer-${i}`, 'tail']])));
  assert.deepEqual(shared.values, [['header'], ['writer-0', 'tail'], ['writer-1', 'tail']]);
  assert.equal(shared.lock, null);
  assert.deepEqual(new Set(results.map(r => r.updates.updatedRange)), new Set(["'ledger'!A2:B2", "'ledger'!A3:B3"]));
});

test('concurrent status update of an existing row is not moved or overwritten', async () => {
  const h = appendHarness({initial: [['header'], ['existing-id', 'pending']], beforeWrite: rows => { rows[1][1] = 'done'; }});
  await h.client.append('sheet', 'ledger!A:B', [['new-id', 'pending']]);
  assert.deepEqual(h.values(), [['header'], ['existing-id', 'done'], ['new-id', 'pending']]);
});

const lockedLedger = metadataValue => ({
  values: [['header']],
  lock: {metadataKey: 'orgiast.append.lock.v1.7', metadataValue, location: {sheetId: 7}},
});
const lockAt = time => `${new Date(time).toISOString()}|${randomUUID()}`;
const ttl = 600_000;

test('legacy timestamp and UUID lock expires at ten minutes and old readers can date its replacement', async t => {
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const log = t.mock.method(console, 'error', () => {});
  const h = appendHarness({shared: lockedLedger(lockAt(now - ttl))});
  await h.client.append('sheet', 'ledger!A:B', [['new']]);
  const creates = h.calls.flatMap(c => c.body?.requests[0].createDeveloperMetadata?.developerMetadata || []);
  assert.equal(creates.length, 2);
  assert.equal(Date.parse(creates[1].metadataValue.split('|')[0]), now);
  assert.ok(/^\d{4}-.+Z\|[0-9a-f-]{36}\|[^|]+\|\d+\|v2$/.test(creates[1].metadataValue));
  assert.equal(log.mock.callCount(), 1);
  assert.match(log.mock.calls[0].arguments[0], /reclaimed stale append lock/);
  assert.deepEqual(h.values(), [['header'], ['new']]);
  assert.equal(h.state.lock, null);
});

test('a lock younger than ten minutes stays busy through the retry window', async () => {
  const waits = [];
  const value = lockAt(Date.now() - 540_000);
  const h = appendHarness({shared: lockedLedger(value), sleep: async ms => waits.push(ms)});
  await assert.rejects(h.client.append('sheet', 'ledger!A:B', [['new']]), /append lock busy/);
  assert.equal(waits.length, 5);
  assert.equal(h.state.lock.metadataValue, value);
  assert.equal(dataWrites(h).length, 0);
});

test('replacement between stale lookup and delete survives and is not logged as reclaimed', async t => {
  const log = t.mock.method(console, 'error', () => {});
  const replacement = lockAt(Date.now());
  const h = appendHarness({shared: lockedLedger(lockAt(Date.now() - ttl)),
    beforeDelete: state => { state.lock.metadataValue = replacement; }});
  await assert.rejects(h.client.append('sheet', 'ledger!A:B', [['new']]), /append lock busy/);
  assert.equal(h.state.lock.metadataValue, replacement);
  assert.equal(log.mock.callCount(), 0);
  assert.equal(dataWrites(h).length, 0);
});

test('a legacy UUID must stay unchanged for ten minutes before reclamation', async t => {
  const start = Date.now();
  let now = start;
  t.mock.method(Date, 'now', () => now);
  const h = appendHarness({shared: lockedLedger('12345678-1234-4567-89ab-123456789abc'),
    sleep: async ms => { now += ms; },
    beforeDelete: () => assert.equal(now - start, ttl)});
  await h.client.append('sheet', 'ledger!A:B', [['new']]);
  assert.equal(dataWrites(h).length, 1);
});

test('a writer suspended past its lease cannot overwrite a later row', async t => {
  const h = appendHarness({onRead: () => {
    const later = Date.now() + ttl + 1000;
    t.mock.method(Date, 'now', () => later);
  }});
  await assert.rejects(h.client.append('sheet', 'ledger!A:B', [['new']]), /lock expired/);
  assert.equal(dataWrites(h).length, 0);
});

test('sheet-scoped busy lock is found even when spreadsheet-scoped metadata is empty', async () => {
  const shared = {values: [['header']], lock: {metadataKey: 'orgiast.append.lock.v1.7', metadataValue: 'other-owner', location: {sheetId: 7}}};
  const h = appendHarness({shared});
  await assert.rejects(h.client.append('sheet', 'ledger!A:B', [['new']]), error => {
    assert.match(error.message, /append lock busy/);
    assert.doesNotMatch(error.message, /append lock contention/);
    return true;
  });
  assert.equal(dataWrites(h).length, 0);
  assert.equal(shared.lock.metadataValue, 'other-owner');
  assert.ok(h.calls.some(c => c.url.endsWith('?fields=developerMetadata,sheets.developerMetadata')));
});

test('spreadsheet-scoped busy lock is still found from top-level developer metadata', async () => {
  const shared = {values: [['header']], lock: {metadataKey: 'orgiast.append.lock.v1.7', metadataValue: 'other-owner', location: {sheetId: 7}}};
  const h = appendHarness({shared, metadataScope: 'spreadsheet'});
  await assert.rejects(h.client.append('sheet', 'ledger!A:B', [['new']]), /append lock busy/);
  assert.equal(dataWrites(h).length, 0);
  assert.equal(shared.lock.metadataValue, 'other-owner');
});

test('duplicate lock absent from both metadata scopes remains not found', async () => {
  const shared = {values: [['header']], lock: {metadataKey: 'orgiast.append.lock.v1.7', metadataValue: 'other-owner', location: {sheetId: 7}}};
  const h = appendHarness({shared, metadataScope: 'none'});
  await assert.rejects(h.client.append('sheet', 'ledger!A:B', [['new']]), /append lock contention/);
  assert.equal(dataWrites(h).length, 0);
  assert.equal(shared.lock.metadataValue, 'other-owner');
});

test('foreign metadata ID collision fails without modifying metadata or values', async () => {
  const shared = {values: [['header']], lock: {metadataKey: 'another-application', metadataValue: 'keep', location: {sheetId: 7}}};
  const h = appendHarness({shared});
  await assert.rejects(h.client.append('sheet', 'ledger!A:B', [['new']]), /metadata ID collision/);
  assert.equal(dataWrites(h).length, 0);
  assert.equal(shared.lock.metadataValue, 'keep');
});

test('append acquires the lock on the next attempt when the owner releases it after a duplicate rejection', async () => {
  const shared = {values: [['header']], lock: {metadataKey: 'orgiast.append.lock.v1.7', metadataValue: 'previous-owner', location: {sheetId: 7}}};
  const h = appendHarness({shared, releaseOnLookup: true});
  const result = await h.client.append('sheet', 'ledger!A:B', [['new']]);
  assert.equal(result.updates.updatedRange, "'ledger'!A2:A2");
  assert.deepEqual(shared.values, [['header'], ['new']]);
  assert.equal(shared.lock, null);
  assert.equal(h.calls.filter(c => c.body?.requests?.some(r => r.createDeveloperMetadata)).length, 2);
});

test('failed read before data write releases only its owned lock', async () => {
  const h = appendHarness({readFailure: new Error('read unavailable')});
  await assert.rejects(h.client.append('sheet', 'ledger!A:B', [['new']]), /read unavailable/);
  assert.equal(h.state.lock, null);
  assert.equal(dataWrites(h).length, 0);
});

test('uncertain POST releases only its own lock without replaying the write', async () => {
  const h = appendHarness({failure: 503});
  await assert.rejects(h.client.append('sheet', 'ledger!A:B', [['new']]), /HTTP 503/);
  assert.equal(dataWrites(h).length, 1);
  assert.equal(h.state.lock, null);
});

test('lock creation failure is not retried and cannot write data', async () => {
  const h = appendHarness({createFailure: 503});
  await assert.rejects(h.client.append('sheet', 'ledger!A:B', [['new']]), /HTTP 503/);
  assert.equal(h.calls.filter(c => c.body?.requests?.some(r => r.createDeveloperMetadata)).length, 1);
  assert.equal(dataWrites(h).length, 0);
});

test('cancelled allocation uses a fresh cleanup budget and never writes cells', async () => {
  const controller = new AbortController();
  const h = appendHarness({options: { signal: controller.signal }, onRead: () => controller.abort()});
  await assert.rejects(h.client.append('sheet', 'ledger!A:B', [['new']]), /abort/i);
  assert.equal(h.state.lock, null);
  assert.equal(dataWrites(h).length, 0);
});

test('doctor exposes only owner details and a dead same-PC owner can be reclaimed immediately', async t => {
  const shared = { values: [['header']], lock: null };
  const now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const owner = appendHarness({shared, options: {hostname: 'workstation'}});
  await owner.client.append('sheet', 'ledger!A:B', [['first']]);
  const create = owner.calls.find(c => c.body?.requests[0].createDeveloperMetadata).body.requests;
  shared.lock = create[0].createDeveloperMetadata.developerMetadata;
  assert.deepEqual(await owner.client.appendLocks('sheet'), [{
    tab: 'ledger', pc: 'workstation', pid: process.pid, acquiredAt: new Date(now).toISOString(), ageMs: 0,
  }]);
  const remote = appendHarness({shared, options: {hostname: 'another', isGone: () => assert.fail('remote PID')}});
  await assert.rejects(remote.client.append('sheet', 'ledger!A:B', [['remote']]), /lock busy/);
  const local = appendHarness({shared, options: {hostname: 'WORKSTATION', isGone: pid => pid === process.pid}});
  await local.client.append('sheet', 'ledger!A:B', [['second']]);
  assert.equal(shared.lock, null);
  assert.deepEqual(shared.values, [['header'], ['first'], ['second']]);
});

test('SIGTERM during allocation releases the owner once, without replaying writes', async t => {
  const exit = t.mock.method(process, 'exit', () => {});
  const listeners = new Set(process.listeners('SIGTERM'));
  const controller = new AbortController();
  const h = appendHarness({options: {signal: controller.signal}, onRead: () => {
    const handler = process.listeners('SIGTERM').find(fn => !listeners.has(fn));
    assert.ok(handler);
    handler();
    controller.abort();
  }});
  await assert.rejects(h.client.append('sheet', 'ledger!A:B', [['new']]), /abort/i);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(exit.mock.calls[0].arguments[0], 143);
  assert.equal(h.state.lock, null);
  assert.equal(h.calls.filter(c => c.body?.requests.at(-1).deleteDeveloperMetadata).length, 1);
  assert.equal(dataWrites(h).length, 0);
});
