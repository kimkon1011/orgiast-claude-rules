import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { classifyCases, classifyGmail, classifyGmailDetailed, classifyBeeper, gmailSourceState, loadConfig, loadGmail, mergeConfig, run, searchGmailWithRetry, validateCases } from './booth-pipeline-check.mjs';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(toolsDir, 'fixtures', 'booth-pipeline-check');
const read = name => JSON.parse(fs.readFileSync(path.join(fixtures, name)));
const config = JSON.parse(fs.readFileSync(path.join(toolsDir, '..', 'config', 'booth-pipeline-check.json')));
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

const mail = (threadId, from, internalDate = 1) => ({ threadId, from, internalDate });
const sampleMail = () => read('gmail-classification.json').map(([from, subject, to = 'seisaku-team@orgiast.jp'], i) =>
  ({ ...mail(String(i), from, 1798000000000 + i), subject, to }));

test('gmail exclusions depend only on supplied configuration', () => {
  const inbound = [mail('sender', 'info@BANK.example'), { ...mail('subject', 'a'), subject:' 自動返信' },
    mail('name', '"架空社長" ＜a@example.org＞'), mail('keep', 'client')];
  const rules = { gmailExcludeSenders:['bank.example'], gmailExcludeSubjectRegex:['^自動返信'], gmailExcludeFromRegex:['^\\s*"?架空社長"?\\s*<'] };
  const { rows, excluded } = classifyGmailDetailed(inbound, [], rules);
  assert.deepEqual(rows.map(row => row.threadId), ['keep']);
  assert.deepEqual(excluded, { '配信・通知':3 });
  const all = classifyGmailDetailed(inbound, [], {});
  assert.equal(all.rows.length, 4);
  assert.deepEqual(all.excluded, {});
});

test('internal replies close only threads with no newer customer mail', () => {
  const partner = 'partner@example.org';
  const inbound = [mail('A', 'client'), mail('A', partner, 2), mail('B', 'client', 2), mail('B', partner), mail('C', partner)];
  const { rows, excluded } = classifyGmailDetailed(inbound, [mail('C', 'company', 2)], { gmailInternalSenders:[partner] });
  assert.deepEqual(rows.map(row => row.threadId), ['B']);
  assert.deepEqual(excluded, { 'こちら側の送信':1 });
});

test('gmail lanes match CC or subject in config order after common exclusions', () => {
  const rules = { gmailSeparateLanes:[{ label:'first', recipients:['other@'] }, { label:'second', subjectRegex:['^abc'] }],
    gmailExcludeRecipients:['skip@'], gmailExcludeSenders:['noise'] };
  const inbound = [{ ...mail('cc', 'a'), cc:'OTHER@example.org', subject:'ABC' }, { ...mail('subject', 'b'), subject:'abc' },
    { ...mail('skip', 'noise'), to:'skip@example.org', subject:'abc' }, { ...mail('notice', 'noise'), subject:'abc' },
    mail('keep', 'other@example.org')];
  const { rows, excluded } = classifyGmailDetailed(inbound, [], rules);
  assert.deepEqual(rows.map(row => row.threadId), ['keep']);
  assert.deepEqual(excluded, { first:1, second:1, '対象外の宛先':1, '配信・通知':1 });
});

test('configured rules retain all eight business threads and classify the other sixteen', () => {
  const { rows, excluded } = classifyGmailDetailed(sampleMail(), [], mergeConfig(config, read('local-config.json')));
  assert.deepEqual(rows.map(row => row.threadId), ['6', '5', '4', '3', '1', '0', '7', '2']);
  assert.equal(rows.find(row => row.threadId === '7').status, '個人メールの返信は未確認');
  assert.deepEqual(excluded, { '配信・通知':11, 'アサイン宛':3, '学会コーディネート宛':1, '対象外の宛先':1 });
});

test('public rules retain the three threads excluded only by local settings', () => {
  const { rows, excluded } = classifyGmailDetailed(sampleMail(), [], config);
  assert.deepEqual(rows.map(row => row.threadId), ['23', '18', '15', '6', '5', '4', '3', '1', '0', '7', '2']);
  assert.deepEqual(excluded, { '配信・通知':9, 'アサイン宛':3, '学会コーディネート宛':1 });
});

test('mergeConfig combines ordered arrays and lanes without mutating inputs', () => {
  const base = { enabled:true, items:['a', 'b'], gmailSeparateLanes:[
    { label:'one', recipients:['a', 'b'], subjectRegex:['x'] }, { label:'two' },
  ] };
  const local = { enabled:false, items:['b', 'c', 'c'], gmailSeparateLanes:[
    { label:'one', recipients:['b', 'c'], subjectRegex:['x', 'y'] }, { label:'three', recipients:['d'] },
  ] };
  const before = JSON.stringify([base, local]);
  assert.deepEqual(mergeConfig(base, local), { enabled:false, items:['a', 'b', 'c'], gmailSeparateLanes:[
    { label:'one', recipients:['a', 'b', 'c'], subjectRegex:['x', 'y'] }, { label:'two' }, { label:'three', recipients:['d'] },
  ] });
  for (const invalid of [null, undefined, 1, 'text']) {
    const copy = mergeConfig(base, invalid);
    assert.notEqual(copy, base);
    assert.deepEqual(copy, base);
  }
  assert.equal(JSON.stringify([base, local]), before);
});

const localConfigPath = path.join(fixtures, 'local-config.json');

test('missing or malformed local settings leave public classification available', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-config-'));
  const options = { today:'2026-12-24', out, fixtures };
  const dependencies = { localConfigPath:path.join(out, 'settings.json'), fixtureGmail:{ inbound:sampleMail(), outbound:[] } };
  const missing = await run({ ...options, dependencies });
  assert.equal(missing.exitCode, 0);
  assert.deepEqual(missing.result.localConfig, { file:'settings.json', status:'なし' });
  assert.equal(missing.result.summary.E.count, 11);
  assert.match(fs.readFileSync(missing.mdPath, 'utf8'), /> 非公開の除外設定（settings\.json）: なし。公開設定だけで判定したため、配信・通知が多く残る\n\n> 一覧から外した/);
  fs.writeFileSync(dependencies.localConfigPath, '{');
  const broken = await run({ ...options, dependencies });
  assert.equal(broken.exitCode, 0);
  assert.equal(broken.result.summary.E.count, 11);
  assert.equal(broken.result.localConfig.status, '読めなかった');
  assert.ok(broken.result.localConfig.reason);
  assert.match(fs.readFileSync(broken.mdPath, 'utf8'), /非公開の除外設定（settings\.json）: 読めなかった/);
  const failed = loadConfig({ localPath:out });
  assert.equal(failed.local.status, '読めなかった');
  assert.ok(!failed.local.reason.includes(out));
});

test('fixtures ignore environment settings unless explicitly supplied', async () => {
  const previous = process.env.BOOTH_PIPELINE_LOCAL_CONFIG;
  try {
    process.env.BOOTH_PIPELINE_LOCAL_CONFIG = localConfigPath;
    assert.deepEqual(loadConfig(), { config, local:undefined });
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-isolated-'));
    const { result, mdPath } = await run({ today:'2026-12-24', out, fixtures,
      dependencies:{ fixtureGmail:{ inbound:sampleMail(), outbound:[] } } });
    assert.equal(result.localConfig, undefined);
    assert.ok(!Object.hasOwn(result, 'localConfig'));
    assert.equal(result.summary.E.count, 11);
    assert.doesNotMatch(fs.readFileSync(mdPath, 'utf8'), /非公開の除外設定/);
  } finally {
    if (previous === undefined) delete process.env.BOOTH_PIPELINE_LOCAL_CONFIG;
    else process.env.BOOTH_PIPELINE_LOCAL_CONFIG = previous;
  }
});

test('fixture report orders reasons and pending rows, keeping search stats in JSON only', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-pipeline-reasons-'));
  const inbound = [...sampleMail().reverse(), mail('internal', 'partner@partner.example')];
  const Gmail = gmailSourceState({ verifiedDays:14, reason:'test', stats:[{ window:'hidden-stat' }] });
  const { mdPath, jsonPath } = await run({ today:'2026-12-24', out, fixtures, dependencies:{ localConfigPath, fixtureGmail:{ inbound, outbound:[] }, fixtureSources:{ Gmail } } });
  const report = JSON.parse(fs.readFileSync(jsonPath));
  assert.deepEqual(report.sources.Gmail, Gmail);
  assert.deepEqual(report.localConfig, { file:'local-config.json', status:'読み込み済み' });
  assert.equal(report.summary.E.excludedTotal, 17);
  assert.equal(report.summary.E.count, 8);
  const md = fs.readFileSync(mdPath, 'utf8');
  assert.doesNotMatch(md, /hidden-stat/);
  assert.doesNotMatch(md, /非公開の除外設定/);
  assert.match(md, /未返信 6件 \/ 返信未確認（個人宛） 2件 \/ 直近14日分だけ確認/);
  const section = md.split('## E ')[1].split('## F ')[0];
  assert.match(section, /> Gmail: 直近14日分だけ確認.*\n\n> 一覧から外した 17件: 配信・通知 11件 \/ 学会コーディネート宛 1件 \/ アサイン宛 3件 \/ こちら側の送信 1件 \/ 対象外の宛先 1件\n/);
  assert.match(section, /\| 未返信 \|[\s\S]*\| 個人メールの返信は未確認 \|/);
});

test('gmailSourceState retains stats for complete, partial and unverified searches', () => {
  const stats = [{ window:'5d', pages:1 }];
  assert.deepEqual(gmailSourceState({ complete:true, stats }), { status:'確認済み', verifiedDays:45, stats });
  assert.deepEqual(gmailSourceState({ complete:false, verifiedDays:5, reason:'stop', stats }),
    { status:'一部確認', verifiedDays:5, reason:'stop', stats });
  assert.deepEqual(gmailSourceState({ complete:false, verifiedDays:0, reason:'stop', stats }),
    { status:'未確認', reason:'stop', stats });
});

test('gmail single search timeout is distinct from the overall budget', async () => {
  const gmail = await loadGmail('inbound', { now:() => 0, searchGmail:async () => {
    throw Object.assign(Error('aborted'), { name:'AbortError' });
  } });
  assert.equal(gmail.reason, 'Gmail の検索1回が上限（120秒）を超えた');
});

test('gmail reports overall budget when a 20 second quota retry cannot fit', async () => {
  let clock = 0;
  const waits = [];
  const gmail = await loadGmail('inbound', {
    now:() => clock,
    wait:async ms => waits.push(ms),
    searchGmail:async () => {
      clock = 12 * 60000 - 15000;
      throw Object.assign(Error('quota'), { status:429 });
    },
  });
  assert.deepEqual(waits, []);
  assert.equal(gmail.reason, 'Gmail の取得が上限時間（12分）を超えた');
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
  assert.match(markdown, /金額あり 0件 0円 \/ 金額未入力（仮） 1件/);
});

test('gmail keeps only W1 when W2 inbound exceeds the budget', async () => {
  let clock = 0;
  const calls = [];
  const gmail = await loadGmail('inbound', {
    now:() => clock,
    gmailBudgetMs:12 * 60 * 1000,
    searchGmail:async ({ query }) => {
      calls.push(query);
      if (query.includes('newer_than:14d')) { clock = 12 * 60 * 1000; throw Object.assign(Error('The operation was aborted due to timeout'), { name:'AbortError' }); }
      clock += 1000;
      return { messages:[{ threadId:query.startsWith('inbound') ? 'w1-in' : 'w1-out', internalDate:'1798000000000', from:'client@example.com' }] };
    },
    wait:async ms => { clock += ms; },
  });
  assert.equal(gmail.verifiedDays, 5);
  assert.equal(gmail.reason, 'Gmail の取得が上限時間（12分）を超えた');
  assert.deepEqual(gmail.inbound.map(item => item.threadId), ['w1-in']);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-pipeline-partial-'));
  const { result, mdPath } = await run({ today:'2026-12-24', out, fixtures, dependencies:{ fixtureGmail:gmail, fixtureSources:{ Gmail:gmailSourceState(gmail) } } });
  assert.deepEqual(result.sources.Gmail.stats, gmail.stats);
  assert.equal(result.summary.E.breakdown, '未返信 1件 / 返信未確認（個人宛） 0件 / 直近5日分だけ確認（それより前は未確認）');
  assert.doesNotMatch(fs.readFileSync(mdPath, 'utf8'), /一覧から外した/);
  assert.equal(result.sources.Gmail.status, '一部確認');
  assert.equal(result.summary.E.partial, true);
  assert.equal(result.summary.E.verifiedDays, 5);
  assert.deepEqual(result.sections.E.map(item => item.threadId), ['w1-in']);
  assert.match(fs.readFileSync(mdPath, 'utf8'), /直近5日分だけ確認/);
});

test('gmail completes all windows as verified', async () => {
  const calls = [];
  const gmail = await loadGmail('inbound', { searchGmail:async ({ query, concurrency }) => { calls.push(query); assert.equal(concurrency, 4); return { messages:[] }; } });
  assert.equal(gmail.complete, true);
  assert.equal(gmail.verifiedDays, 45);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-pipeline-complete-'));
  const { result } = await run({ today:'2026-12-24', out, fixtures, dependencies:{ fixtureSources:{ Gmail:gmailSourceState(gmail) } } });
  assert.deepEqual(result.sources.Gmail, { status:'確認済み', verifiedDays:45, stats:gmail.stats });
  assert.equal(result.summary.E.partial, false);
  assert.equal(result.summary.E.verifiedDays, 45);
});

test('gmail searches inbound then outbound from newest window', async () => {
  const calls = [];
  await loadGmail('inbound', { searchGmail:async ({ query }) => { calls.push(query); return { messages:[] }; } });
  assert.deepEqual(calls.map(query => `${query.startsWith('inbound') ? '受信' : '送信'}:${query.match(/newer_than:(\d+d)/)[1]}`), ['受信:5d', '送信:5d', '受信:14d', '送信:14d', '受信:45d', '送信:45d']);
});

test('first gmail failure leaves E unverified', async () => {
  const gmail = await loadGmail('inbound', { searchGmail:async () => { throw Error('connection failed'); } });
  assert.equal(gmail.verifiedDays, 0);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-pipeline-first-failure-'));
  const { result, mdPath } = await run({ today:'2026-12-24', out, fixtures, dependencies:{ fixtureGmail:gmail, fixtureSources:{ Gmail:gmailSourceState(gmail) } } });
  assert.deepEqual(result.sources.Gmail, { status:'未確認', reason:gmail.reason, stats:gmail.stats });
  assert.equal(result.summary.E.unverified, true);
  assert.match(fs.readFileSync(mdPath, 'utf8'), /\| E 社外から未返信（Gmail） \| 未確認 \| 未確認 \|/);
});

test('B table uses payment date', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-pipeline-payment-date-'));
  const { mdPath } = await run({ today:'2026-12-24', out, fixtures });
  const markdown = fs.readFileSync(mdPath, 'utf8');
  assert.match(markdown, /\| コード \| 会社・案件 \| 入金予定日 \|/);
  assert.match(markdown, /\| 26002 \|[^\n]*\| 2026-12-20 \|/);
});

test('C D show large amount warning and D amount breakdown', async () => {
  const rows = read('cases.json');
  const bigC = caseRow('26090', '2026/12/01');
  bigC[1] = 'アプローチリスト'; bigC[15] = '419,175,000';
  const bigD = caseRow('26091', '2026/12/30');
  bigD[1] = 'アプローチリスト'; bigD[15] = '120,062,091';
  rows.push(bigC, bigD);
  const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-pipeline-fixture-'));
  for (const name of ['gmail-inbound.json', 'gmail-outbound.json', 'beeper.json']) fs.copyFileSync(path.join(fixtures, name), path.join(fixtureDir, name));
  fs.writeFileSync(path.join(fixtureDir, 'cases.json'), JSON.stringify(rows));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-pipeline-display-'));
  const { result, mdPath } = await run({ today:'2026-12-24', out, fixtures:fixtureDir });
  assert.ok(fs.existsSync(mdPath));
  assert.match(result.summary.C.breakdown, /1億円以上 1件 419,175,000円（入力値の確認が必要）/);
  assert.match(result.summary.D.breakdown, /金額あり 1件 120,062,091円 \/ 金額未入力（仮） 1件 \/ 1億円以上 1件 120,062,091円/);
});

test('exhausted gmail retries mark E unverified', async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-pipeline-unverified-'));
  await assert.rejects(searchGmailWithRetry({ query:'x' }, { searchGmail:async () => { throw Error('Quota exceeded'); }, wait:async () => {} }), /Quota exceeded/);
  const { result, mdPath } = await run({ today:'2026-12-24', out, fixtures, dependencies:{ fixtureSources:{ Gmail:{ status:'未確認', reason:'Quota exceeded' } } } });
  assert.equal(result.summary.E.count, null);
  assert.equal(result.summary.E.unverified, true);
  assert.match(fs.readFileSync(mdPath, 'utf8'), /\| E 社外から未返信（Gmail） \| 未確認 \| 未確認 \|/);
});
