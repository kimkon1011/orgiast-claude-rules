import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { fetchAttachments, gmailJson } from './lib/confidential-attachment-gmail.mjs';
import { getLocalGoogleToken } from './lib/drive-auth.mjs';
import { checkAttachments, extractText, findMarkers, loadConfig, sha256 } from './lib/confidential-attachment.mjs';
import { syntheticZip, installedMupdf, syntheticPdf } from './test-fixtures/confidential-attachment.mjs';

const config = loadConfig(), attachment = (text, name = '見積.txt') => ({ name, data: Buffer.from(text) });

function syntheticKey(t, prefix = 'attachment-fallback-') {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const keyPath = path.join(home, 'sa.json'); fs.writeFileSync(keyPath, JSON.stringify({ client_email: 'synthetic@example.invalid', private_key: privateKey }));
  return { home, keyPath };
}

test('Gmail 添付は 413 後、config.users の主体で global fetch を一度だけ使う', async t => {
  const { home, keyPath } = syntheticKey(t);
  const data = Buffer.from([0, 128, 255]); let proxy = 0, tokens = 0, direct = 0;
  const result = await fetchAttachments({ id: 'm1', payload: { parts: [{ filename: 'synthetic.bin', body: { attachmentId: 'a1' } }] } }, {
    token: 'proxy-marker', user: 'seisaku-team@orgiast.jp', allowedUsers: ['seisaku-team@orgiast.jp'],
    fetchImpl: async () => { proxy++; return new Response('{}', { status: 413 }); },
    localTokenOptions: { home, env: {}, keyPath, fetchImpl: async (_url, options) => {
      tokens++; const claims = JSON.parse(Buffer.from(new URLSearchParams(options.body).get('assertion').split('.')[1], 'base64url'));
      assert.equal(claims.sub, 'seisaku-team@orgiast.jp'); assert.equal(claims.scope, 'https://www.googleapis.com/auth/gmail.readonly');
      return Response.json({ access_token: 'synthetic-direct-token' });
    } },
    directFetch: async (url, options) => { direct++; assert.match(url, /messages\/m1\/attachments\/a1$/); assert.equal(options.method, 'GET'); assert.equal(new Headers(options.headers).get('authorization'), 'Bearer synthetic-direct-token'); return Response.json({ data: data.toString('base64url') }); },
  });
  assert.deepEqual(result[0].data, data); assert.deepEqual([proxy, tokens, direct], [1, 1, 1]);
});

test('Gmail メッセージ GET も一時障害後に一度だけ直接取得し、PUT は再試行しない', async t => {
  const { home, keyPath } = syntheticKey(t, 'message-fallback-'); let direct = 0;
  const options = { token: 'proxy-marker', user: 'seisaku-team@orgiast.jp', allowedUsers: ['seisaku-team@orgiast.jp'],
    fetchImpl: async () => { throw Object.assign(new Error('channel gws: HTTP 503'), { status: 503 }); },
    localTokenOptions: { home, env: {}, keyPath, fetchImpl: async () => Response.json({ access_token: 'synthetic-direct-token' }) },
    directFetch: async (_url, request) => { direct++; assert.equal(request.method, 'GET'); return Response.json({ id: 'message1' }); } };
  assert.equal((await gmailJson('/messages/message1?format=full', options)).id, 'message1'); assert.equal(direct, 1);
  await assert.rejects(gmailJson('/drafts/draft1', { ...options, method: 'PUT', body: {} }), /503/); assert.equal(direct, 1);
});

test('Gmail GET の流量制限は 1/2/4 秒バックオフし、3回の再試行で打ち切る', async () => {
  const delays = []; let calls = 0;
  const recovered = await gmailJson('/messages/synthetic', {
    token: 't', sleep: async ms => delays.push(ms),
    fetchImpl: async () => ++calls < 3 ? new Response('Forbidden', { status: 403 }) : Response.json({ id: 'synthetic' }),
  });
  assert.equal(recovered.id, 'synthetic'); assert.equal(calls, 3); assert.deepEqual(delays, [1000, 2000]);
  calls = 0; delays.length = 0;
  await assert.rejects(gmailJson('/messages/synthetic', {
    token: 't', sleep: async ms => delays.push(ms),
    fetchImpl: async () => { calls++; return Response.json({ error: { errors: [{ reason: 'userRateLimitExceeded' }] } }, { status: 403 }); },
  }), /403/);
  assert.equal(calls, 4); assert.deepEqual(delays, [1000, 2000, 4000]);
});

test('Gmail 添付は鍵なし・signal なしでも元の 413 を保ち、kim@ は直接取得しない', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'attachment-no-key-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const original = Object.assign(new Error('channel gws: HTTP 413'), { status: 413 });
  const message = { id: 'm1', payload: { parts: [{ filename: 'synthetic.bin', body: { attachmentId: 'a1' } }] } };
  const base = { token: 'proxy-marker', allowedUsers: ['seisaku-team@orgiast.jp'], fetchImpl: async () => { throw original; }, directFetch: async () => assert.fail('直接取得は禁止') };
  await assert.rejects(fetchAttachments(message, { ...base, user: 'seisaku-team@orgiast.jp', localTokenOptions: { home, env: {}, keyPath: path.join(home, 'absent.json') } }), error => error === original);
  await assert.rejects(fetchAttachments(message, { ...base, user: 'kim@orgiast.jp', allowedUsers: ['kim@orgiast.jp'], localTokenOptions: { getLocalGoogleToken: () => assert.fail('kim@ の直接トークンは禁止') } }), error => error === original);
});

test('ローカル env / workspace-sa.env をトークン取得に使い、壊れた鍵の値は表示しない', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'attachment-fallback-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const keyPath = path.join(home, 'absent.json');
  const raw = JSON.stringify({ client_email: 'synthetic@example.invalid', private_key: privateKey });
  fs.mkdirSync(path.join(home, '.claude')); fs.writeFileSync(path.join(home, '.claude/workspace-sa.env'), `GOOGLE_SERVICE_ACCOUNT_JSON=${raw}\n`);
  for (const env of [{ GOOGLE_SERVICE_ACCOUNT_JSON: raw }, {}]) {
    const token = await getLocalGoogleToken({ env, home, keyPath, impersonate: 'seisaku-team@orgiast.jp', scope: 'https://www.googleapis.com/auth/drive', fetchImpl: async () => Response.json({ access_token: 'synthetic-token' }) });
    assert.equal(token, 'synthetic-token');
  }
  fs.writeFileSync(keyPath, 'synthetic-sensitive-invalid-json');
  await assert.rejects(getLocalGoogleToken({ home, keyPath, env: {} }), error => !error.message.includes('synthetic-sensitive') && /パース/.test(error.message));
});

test('文字なし / 置換文字・制御文字30%以上を区別し、どちらも unreadable に残す', async () => {
  for (const [text, kind] of [[' \n\t\f', 'no_text'], ['abcde\uFFFD\u0000\uFFFD', 'garbled'], ['abcdefg\uFFFD\u0000\uFFFD', 'garbled'], ['abcdefgh\uFFFD\uFFFD', 'pdf'], ['😀😀😀😀😀😀😀\uFFFD\uFFFD\uFFFD', 'garbled']]) {
    const result = await extractText(attachment('synthetic-pdf', 'test.pdf'), { extractPdf: () => text });
    assert.equal(result.kind, kind, JSON.stringify(text)); assert.equal(result.readable, kind === 'pdf');
  }
  for (const text of ['', '\uFFFD\uFFFD\u0001']) {
    const result = await checkAttachments([attachment(text)]);
    assert.equal(result.unreadable.length, 1); assert.equal(result.ok, false);
  }
  const failure = await extractText(attachment('broken', 'test.pdf'), { extractPdf: () => { throw new Error('synthetic failure'); } });
  assert.equal(failure.kind, 'pdf'); assert.equal(failure.readable, false);
});

test('pdftotext と mupdf の文字なし・文字化けも共通判定になる', async () => {
  for (const [text, kind] of [[' \n', 'no_text'], ['\uFFFD\uFFFD\u0001', 'garbled']]) {
    const item = attachment('synthetic', 'test.pdf');
    const fallback = await extractText(item, { loadMupdf: async () => { throw new Error('synthetic missing'); }, pdftotext: () => ({ status: 0, stdout: text }) });
    assert.equal(fallback.kind, kind);
    const mupdf = { Document: { openDocument: () => ({ countPages: () => 1, loadPage: () => ({ toStructuredText: () => ({ asText: () => text, destroy() {} }), destroy() {} }), destroy() {} }) } };
    assert.equal((await extractText(item, { loadMupdf: async () => mupdf })).kind, kind);
  }
});
test('strong / pair / filename と NFKC・空白の揺れを照合する', () => {
  for (const word of config.strongWords) assert.ok(findMarkers(word, '', config).hits.some(hit => hit.word === word));
  assert.deepEqual(findMarkers('売上と利益', '').hits, [{ word: '売上', where: 'body' }, { word: '利益', where: 'body' }]);
  assert.equal(findMarkers('利益', '').hits.length, 0);
  assert.deepEqual(findMarkers('原 \n価', '社 内 用.pdf').hits, [{ word: '原価', where: 'body' }, { word: '社内用', where: 'filename' }]);
  assert.equal(findMarkers('ＣＯＳＴ ｶﾝﾘ', '', { strongWords: ['cost', 'カンリ'], pairWords: [], filenameWords: [] }).hits.length, 2);
});
test('合成のお客様用は通し、社内用を止める。本文や金額は結果に含めない', async () => {
  const customer = await checkAttachments([attachment('御見積書 項目 単価 数量 小計 合計 税込')]);
  assert.equal(customer.ok, true); assert.equal(customer.blocked.length, 0);
  const internal = await checkAttachments([attachment('コード クライアント名 売上 原価 利益 利益率 発注先')]);
  assert.equal(internal.ok, false); assert.equal(internal.blocked.length, 1);
  assert.equal(internal.results[0].readable, true); assert.equal('text' in internal.results[0], false);
});
test('allowSha256 は本文・名前の検出を免除し、設定を書き換えない', async () => {
  const item = attachment('原価', '社内用.txt'), local = { ...config, allowSha256: [sha256(item.data)] }, before = JSON.stringify(local);
  const result = await checkAttachments([item], { config: local });
  assert.equal(result.ok, true); assert.equal(result.skipped[0].reason, 'allowSha256'); assert.equal(result.blocked.length, 0); assert.equal(JSON.stringify(local), before);
});
test('合成 xlsx のシート名・共有文字列・インライン文字列を読む', async () => {
  for (const entries of [
    { 'xl/workbook.xml': '<workbook><sheets><sheet name="管理画面"/></sheets></workbook>' },
    { 'xl/sharedStrings.xml': '<sst><si><t>原価</t></si></sst>' },
    { 'xl/worksheets/sheet1.xml': '<worksheet><c t="inlineStr"><is><t>発注先</t></is></c></worksheet>' },
  ]) for (const compressed of [false, true]) {
    const result = await checkAttachments([{ name: '合成.xlsx', data: syntheticZip(entries, { compressed }) }]);
    assert.equal(result.blocked.length, 1); assert.equal(result.unreadable.length, 0);
  }
});
test('docx / pptx / ods と XML 実体参照・分割文字列を読む', async () => {
  for (const [name, entries] of [
    ['test.docx', { 'word/document.xml': '<w:t>原</w:t><w:t>&#x4FA1;</w:t>' }],
    ['test.pptx', { 'ppt/slides/slide1.xml': '<a:t>利益率</a:t>' }],
    ['test.ods', { 'content.xml': '<table:table table:name="管理画面"><text:p>項目</text:p></table:table>' }],
  ]) assert.equal((await checkAttachments([{ name, data: syntheticZip(entries) }])).blocked.length, 1);
});
test('ics / vcf / md / json をテキストとして扱い、検出語を含めば検出する', async () => {
  const clean = await checkAttachments([{ name: '予定.ics', data: Buffer.from('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nSUMMARY:打合せ\r\nDTSTART:20261214T100000\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n') }]);
  assert.equal(clean.ok, true); assert.equal(clean.results[0].readable, true); assert.equal(clean.blocked.length, 0);
  const hit = await checkAttachments([{ name: '予定.ics', data: Buffer.from('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nSUMMARY:原価会議\r\nDTSTART:20261214T100000\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n') }]);
  assert.equal(hit.ok, false); assert.equal(hit.blocked.length, 1); assert.deepEqual(hit.blocked[0].hits.map(h => h.word), ['原価']);
});
test('読めない PDF・破損 / 暗号化 ZIP・旧Office・不正 UTF-8 は未計測、画像は対象外', async () => {
  const deps = { loadMupdf: async () => { throw new Error('なし'); }, pdftotext: () => ({ status: 1 }) };
  for (const item of [attachment('broken', 'test.pdf'), attachment('broken', 'test.xlsx'), attachment('binary', 'test.xls'), { name: 'test.txt', data: Buffer.from([0xff]) }, { name: 'test.zip', data: syntheticZip({ 'word/document.xml': '<t>原価</t>' }, { encrypted: true }) }]) {
    const result = await checkAttachments([item], { deps }); assert.equal(result.ok, false); assert.equal(result.unreadable.length, 1);
  }
  const image = await checkAttachments([attachment('binary', 'photo.png')]); assert.equal(image.skipped.length, 1); assert.equal(image.ok, true);
  assert.equal((await checkAttachments([attachment('binary', '送付禁止.png')])).blocked.length, 1);
});
test('mupdf 不在時の pdftotext と文字のないページの未計測', async () => {
  const item = attachment('%PDF-', 'test.pdf');
  const deps = { loadMupdf: async () => { throw new Error('なし'); }, pdftotext: () => ({ status: 0, stdout: '原価\f' }) };
  assert.equal((await checkAttachments([item], { deps })).blocked.length, 1);
  const partial = await extractText(item, { ...deps, pdftotext: () => ({ status: 0, stdout: '原価\f\f' }) });
  assert.equal(partial.readable, true); assert.deepEqual(partial.emptyPages, [2]);
  assert.equal((await checkAttachments([item], { deps: { ...deps, pdftotext: () => ({ status: 0, stdout: '原価\f\f' }) } })).blocked.length, 1);
  const blank = await extractText(item, { ...deps, pdftotext: () => ({ status: 0, stdout: '\f\f' }) }); assert.equal(blank.readable, false); assert.equal(blank.kind, 'no_text');
});

test('会計書類の許可ファイル名だけ検出語を免除し、結果に根拠を残す', async () => {
  const allowed = await checkAttachments([attachment('売上 原価 利益', '合成_決算報告書.pdf')], { deps: { extractPdf: item => item.toString() } });
  assert.equal(allowed.blocked.length, 0); assert.equal(allowed.results[0].allowedByFilename, true); assert.deepEqual(allowed.results[0].hits, []);
  const estimate = await checkAttachments([attachment('売上 原価 利益', '合成_見積書.pdf')], { deps: { extractPdf: item => item.toString() } });
  assert.equal(estimate.blocked.length, 1); assert.equal(estimate.results[0].allowedByFilename, undefined);
});
test('mupdf で合成 PDF を実抽出する', async t => {
  const mupdf = await installedMupdf(); if (!mupdf) return t.skip('mupdf 未導入: 実 PDF 抽出のみ省略');
  for (const [text, blocked] of [['御見積書 項目 単価 数量 小計 合計 税込', false], ['売上 原価 利益 利益率 発注先', true]]) {
    const result = await checkAttachments([{ name: '合成.pdf', data: syntheticPdf(mupdf, text) }], { deps: { loadMupdf: async () => mupdf } });
    assert.equal(result.unreadable.length, 0); assert.equal(result.blocked.length > 0, blocked);
  }
});
