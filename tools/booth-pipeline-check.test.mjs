import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { classifyCases, classifyGmail, classifyBeeper, run, searchGmailWithRetry, validateCases } from './booth-pipeline-check.mjs';

const fixtures = path.resolve('tools/fixtures/booth-pipeline-check');
const read = name => JSON.parse(fs.readFileSync(path.join(fixtures, name)));
const config = JSON.parse(fs.readFileSync(path.resolve('config/booth-pipeline-check.json')));
const header = read('cases.json')[0];
const caseRow = (code, delivery, billing = '', invoice = '') => ['', '確定', '', '', '', '', '', '', code, '架空社', '架空案件', '2026/12/01', delivery, billing, '', '1,600,000', '', '', '', '担当', '', invoice, '', '展示会'];

test('validateCases accepts actual headers', () => {
  assert.deepEqual(validateCases([header, caseRow('26001', '2026/12/10')]), { ok:true });
});

test('validateCases rejects changed headers and Excel serial dates', () => {
  const changed = [...header];
  changed[15] = '金額';
  assert.match(validateCases([changed, caseRow('26001', '2026/12/10')]).reason, /列の並びが想定と違う/);
  assert.match(validateCases([header, caseRow('26001', '46445'), caseRow('26002', '46424.0')]).reason, /XLSX 経路/);
});

test('case rules distinguish today billing from future billing', () => {
  const rows = read('cases.json');
  rows.push(caseRow('26012', '2026/12/10', '2026/12/24'));
  rows.push(caseRow('26013', '2026/12/10', '2026/12/25'));
  const sections = classifyCases(rows, '2026-12-24');
  assert.equal(sections.A.find(row => row.code === '26012').status, '未請求');
  assert.equal(sections.A.find(row => row.code === '26013').status, '請求日未到来');
  assert.equal(sections.A.find(row => row.code === '26003').status, '停止中');
  assert.deepEqual(sections.B.map(row => row.code), ['26002']);
  assert.deepEqual(sections.C.map(row => row.code), ['26005']);
  assert.equal(sections.D[0].status, '金額未入力（仮）');
  assert.ok(!Object.values(sections).flat().some(row => /NXA|ORGIAST|E2E|26007/.test(row.code)));
});

test('gmail keeps customer wording and excludes calendar notifications', () => {
  const inbound = [
    { threadId:'keep', internalDate:'1798000000000', from:'client@example.com', to:'seisaku-team@orgiast.jp', subject:'ご辞退のご連絡' },
    { threadId:'calendar1', internalDate:'1798000000001', from:'client@example.com', to:'seisaku-team@orgiast.jp', subject:'承諾: M:打合せ - 2026/12/25 (金) 10:00' },
    { threadId:'calendar2', internalDate:'1798000000002', from:'client@example.com', to:'seisaku-team@orgiast.jp', subject:'招待 - 更新: M:打合せ - 2026/12/24' },
  ];
  assert.deepEqual(classifyGmail(inbound, [], config).map(row => row.threadId), ['keep']);
});

test('gmail emits latest inbound threads and adds JST time', () => {
  const rows = classifyGmail(read('gmail-inbound.json'), read('gmail-outbound.json'), config);
  assert.deepEqual(rows.map(row => row.threadId).sort(), ['t1', 't3']);
  assert.match(rows[0].receivedAtJst, /^\d{2}\/\d{2} \d{2}:\d{2}$/);
});

test('gmail quota retry succeeds on second attempt without real waiting', async () => {
  let calls = 0;
  const waits = [];
  const page = await searchGmailWithRetry({ query:'x' }, {
    searchGmail:async () => {
      calls += 1;
      if (calls === 1) throw Error('Quota exceeded for quota metric');
      return { messages:[{ threadId:'ok' }] };
    },
    wait:async ms => waits.push(ms),
  });
  assert.equal(calls, 2);
  assert.deepEqual(waits, [20000]);
  assert.equal(page.messages[0].threadId, 'ok');
});

test('beeper excludes configured noise and cleans HTML', () => {
  const bodies = ['認証番号: 8004', 'ワンタイムパスワード：646058', '【三井住友カード】ご利用確認のお願い', '着信あり', '一斉送信失礼します'];
  const items = bodies.map((body, index) => ({ thread:`noise-${index}`, from:{name:'架空'}, body, receivedAt:'2026-12-23T01:00:00Z' }));
  items.push({ thread:'sender-1', from:{name:'負動産の掲示板（配信専用）'}, body:'案件', receivedAt:'2026-12-23T01:00:00Z' });
  items.push({ thread:'sender-2', from:{name:'@gmessagesbot:beeper.local'}, body:'案件', receivedAt:'2026-12-23T01:00:00Z' });
  items.push({ thread:'keep', channel:'line', from:{name:'架空担当'}, body:'<a href="https://matrix.to/#/@x:beeper.local">@yuna</a> <br>懇親会の件 &amp; 機材', receivedAt:'2026-12-23T01:00:00Z' });
  const rows = classifyBeeper(items, config);
  assert.deepEqual(rows.map(row => row.thread), ['keep']);
  assert.equal(rows[0].body, '@yuna / 懇親会の件 & 機材');
});

test('fixture run writes named summary, breakdown and matching JSON', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-pipeline-test-'));
  const { result, mdPath, jsonPath, exitCode } = await run({ today:'2026-12-24', out, fixtures });
  assert.equal(exitCode, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(jsonPath)).summary, result.summary);
  const markdown = fs.readFileSync(mdPath, 'utf8');
  assert.match(markdown, /\| A 請求の滞り \| 3 \|/);
  assert.match(markdown, /未請求 0件 0円 \/ 停止中 2件 550,000円 \/ 請求日未到来 1件 1,600,000円/);
  assert.match(markdown, /うち金額未入力（仮） 1件/);
});

test('exhausted gmail retries mark E unverified', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-pipeline-unverified-'));
  await assert.rejects(searchGmailWithRetry({ query:'x' }, { searchGmail:async () => { throw Error('Quota exceeded'); }, wait:async () => {} }), /Quota exceeded/);
  const { result, mdPath } = await run({ today:'2026-12-24', out, fixtures, dependencies:{ fixtureSources:{ Gmail:{ status:'未確認', reason:'Quota exceeded' } } } });
  assert.equal(result.summary.E.count, null);
  assert.equal(result.summary.E.unverified, true);
  assert.match(fs.readFileSync(mdPath, 'utf8'), /\| E 社外から未返信（Gmail） \| 未確認 \| 未確認 \|/);
});
