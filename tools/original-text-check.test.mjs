import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { extractFacts, splitItems, isDraftApprovalItem, parseOriginalRefs, compareWithOriginal, checkOriginalText, renderCorrectedPresentation } from './lib/original-text-check.mjs';
import { recordCorrection, loadCorrections, markApplied, applyToApprovalWaitingItems, extractLedgerRefs } from './lib/ledger-corrections.mjs';
import { createOriginalResolver } from './lib/original-text-resolve.mjs';
import { writeFeed } from './lib/approval-waiting-feed.mjs';
import { processBatch, renderFeed } from './approval-chat-watch.mjs';
import { auditInterim } from './lib/kaizen-interim-audit.mjs';
import { loadInterimRules, evaluateJudgment } from './lib/judgment-gate.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = name => fs.readFileSync(path.join(root, 'tools/fixtures/original-text', name), 'utf8');
const originalFile = path.join(root, 'tools/fixtures/original-text/fdl-draft-original-1a27425ce932f5ee.txt');
const original = fs.readFileSync(originalFile, 'utf8').replace(/\r\n/g, '\n');
const ref = 'gmail:seisaku-team@orgiast.jp:1a27425ce932f5ee';
const refLine = `\n【原文】${ref}`;
const resolveOriginal = async () => ({ text: original, source: ref });
const push = fixture('real-72979-push-1214-2125.md');
const fdl = splitItems(push).find(item => item.text.includes('FDL'));
const promise18 = '12月18日（金）までに、GIFまたは短い動画（MP4）でお送りします。';
const promise21 = '白抜き・色付きカードの出力可否と、印刷枚数を増やせる最終期限の計3点は、12月21日以降に確認し、結果をまとめてご連絡いたします。';
const good = `1. 返信下書き\n「${promise18}」「${promise21}」\n決める点：この文面で送ってよいか。${refLine}`;
const check = (text, options = {}) => checkOriginalText(text, { resolveOriginal, ...options });
const has = (result, code) => result.findings.some(row => row.code === code);
function temp(t) {
  const dir = fs.mkdtempSync(path.join(root, '.k050-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('事実抽出：日付・限定語・金額・時刻・数量、URLと分数を除外', () => {
  const facts = extractFacts('12月18日（金）、までに。12/21以降。2026-12-21以後。2026/12/21から。2026年12月21日より後。１月２５日迄。1,409,100円、140万円、税別140万円、¥12,000。15:00と10:04。2部3枚4名5個6台7本8セット9件10社。1/2、https://example.com/12/20/15:00 は除外。');
  assert.deepEqual(facts.filter(f => f.type === 'date').map(f => [f.key, f.qualifier]), [['12-18', 'まで'], ['12-21', '以降'], ['12-21', '以降'], ['12-21', '以降'], ['12-21', '以降'], ['01-25', 'まで']]);
  assert.deepEqual(facts.filter(f => f.type === 'amount').map(f => f.key), ['1409100', '1400000', '1400000', '12000']);
  assert.deepEqual(facts.filter(f => f.type === 'time').map(f => f.key), ['15:00', '10:04']);
  assert.equal(facts.filter(f => f.type === 'quantity').length, 9);
  assert.equal(extractFacts('99/99、12:99、2026-13-40').length, 0);
});

test('項目分割：行内番号・HTML・見出し・2空行、原文行は同じ項目', () => {
  assert.equal(fdl.label, '(2)');
  assert.ok(!fdl.text.includes('求人原稿'));
  assert.deepEqual(splitItems('1. 一\n1-2 二\n(2) 三\n（2）四\n6-2 五\n【見出し】六\n# 七\n\n\n八').map(i => i.label), ['1.', '1-2', '(2)', '（2）', '6-2', '【見出し】', '# 七', '項目8']);
  assert.equal(splitItems('<li>返信下書きを送ってよいか<br>【原文】doc:abc</li>')[0].text.includes('【原文】doc:abc'), true);
  assert.equal(splitItems(fdl.text + refLine).length, 1);
});

test('参照抽出：明示複数・省略ユーザー・絶対パス・暗黙URL', () => {
  const refs = parseOriginalRefs('【原文】gmail:abc123 gmail:x@example.com:r-123 doc:doc1 drive:drive1 file:"C:/My Files/draft.txt" beeper:chat#msg\nhttps://docs.google.com/document/d/doc2/edit https://drive.google.com/file/d/drive2/view');
  assert.deepEqual(refs.map(r => r.kind), ['gmail', 'gmail', 'doc', 'drive', 'file', 'beeper', 'doc', 'drive']);
  assert.equal(refs[0].user, 'seisaku-team@orgiast.jp');
  assert.equal(refs[1].id, 'r-123');
  assert.equal(refs[4].id, 'C:/My Files/draft.txt');
  assert.deepEqual(parseOriginalRefs('【原文】file:relative.txt'), []);
});

test('real-72979：原文参照なしは差し戻し、参照付きは12/21の抜けと原文2文の訂正', async () => {
  const noRef = await check(push);
  assert.ok(noRef.findings.some(f => f.item === '(2)' && f.code === 'ORIG_NO_SOURCE'));
  const result = await check(fdl.text + refLine);
  assert.ok(result.findings.some(f => f.code === 'ORIG_FACT_OMITTED' && f.message.includes('12-21（以降）')));
  const correction = result.items[0].correction;
  assert.ok(correction.corrected.includes(`「${promise18}」`));
  assert.ok(correction.corrected.includes(`「${promise21}」`));
  assert.match(correction.id, /^OC-[0-9a-f]{10}$/);
  assert.equal(correction.originalSha256.length, 64);
  assert.ok(correction.wrong.includes('FDL'));
  assert.match(renderCorrectedPresentation(result.items[0], correction), /原文（gmail:.*）の約束：.*12月21日/u);
  assert.equal((await check(renderCorrectedPresentation(result.items[0], correction))).ok, true);
});

test('real-72977：説明も原文にある12/21の抜けを差し戻す', async () => {
  const item = splitItems(fixture('real-72977-explain-1214-2125.md')).find(i => i.text.includes('FDL'));
  const result = await check(item.text + refLine);
  assert.ok(has(result, 'ORIG_FACT_OMITTED'));
  assert.ok(result.findings.some(f => f.message.includes('12-21')));
});

test('real-73924：6-2と旧下書き2通を送らない判断の6-1も参照が必要', async () => {
  const result = await check(fixture('real-73924-repush-1215-1018.md'));
  for (const label of ['6-1', '6-2']) assert.ok(result.findings.some(f => f.item === label && f.code === 'ORIG_NO_SOURCE'));
});

test('原文の2文の引用と署名・宛名を含む全文提示は合格', async () => {
  assert.equal((await check(good)).ok, true);
  const full = `1. 返信下書きを送ってよいか\n${original}${refLine}`;
  const result = await check(full);
  assert.equal(result.ok, true);
  assert.equal(result.items[0].comparisons[0].fullTextIncluded, true);
  assert.deepEqual(result.items[0].comparisons[0].omitted, []);
  assert.equal(compareWithOriginal(good, original).fullTextIncluded, false);
});

test('限定語の逆転・原文外の事実は全文提示の外でも差し戻す', async () => {
  const text = `返信下書きは「確認3点は12/21までに連絡」でよいか。${refLine}`;
  assert.ok(has(await check(text), 'ORIG_QUALIFIER_MISMATCH'));
  const full = `返信下書きを送ってよいか。\n${original}\n返信の約束は12/21まで。返信の金額は999円。${refLine}`;
  const result = await check(full);
  assert.ok(has(result, 'ORIG_QUALIFIER_MISMATCH'));
  assert.ok(has(result, 'ORIG_FACT_NOT_IN_SOURCE'));
});

test('提示側の期限・ボード版・参照の数字は主張事実にしない', () => {
  const result = compareWithOriginal(`${good}\n期限：12/24 15:00。推奨：12/25。\nボード版2026-12-14-案1`, original);
  assert.deepEqual(result.notInOriginal, []);
  assert.deepEqual(result.qualifierMismatch, []);
  assert.equal(compareWithOriginal('「12/21まで。」を送ってよいか。', original).qualifierMismatch.length, 1);
  assert.deepEqual(extractFacts('https://example.com/12/20 12/21以降。').map(f => f.key), ['12-21']);
  const spaced = extractFacts('１２ 月 １８ 日 （金） までに');
  assert.equal(spaced[0].key, '12-18');
  assert.equal(spaced[0].raw, '１２ 月 １８ 日');
  assert.equal(spaced[0].qualifier, 'まで');
});

test('原文未確認：決める点は拒否、理由と担当への依頼の報告はwarn合格', async () => {
  assert.ok(has(await check('返信は原文未確認。決める点：送ってよいか。'), 'ORIG_UNVERIFIED_DECISION'));
  const result = await check('返信は原文未確認。権限がないため担当へ全文の取得を依頼済みです。');
  assert.equal(result.ok, true);
  assert.ok(result.findings.some(f => f.code === 'ORIG_UNVERIFIED_NOTED' && f.severity === 'warn'));
});

test('取得例外・空本文は両モードで拒否し秘密を出さない', async () => {
  for (const mode of ['presend', 'watch']) {
    const result = await check(good, { mode, resolveOriginal: async () => { throw new Error('Bearer secret-token'); } });
    assert.ok(has(result, 'ORIG_UNREADABLE'));
    assert.ok(!JSON.stringify(result).includes('secret-token'));
  }
  assert.ok(has(await check(good, { resolveOriginal: async () => ({ text: '' }) }), 'ORIG_UNREADABLE'));
});

test('訂正記録は追記・ID重複排除、refなしの誤要約再提示も拒否', async t => {
  const reports = temp(t), correction = (await check(fdl.text + refLine)).items[0].correction;
  recordCorrection(reports, correction, { ledgerRefs: ['AW-014-12345678'], sourceMessageId: '72979' });
  recordCorrection(reports, correction);
  assert.equal(loadCorrections(reports).length, 1);
  const result = await check('返信下書きは12/18までにアニメ素材を送る。決める点：送ってよいか。', { corrections: loadCorrections(reports) });
  assert.ok(has(result, 'ORIG_KNOWN_WRONG_SUMMARY'));
  markApplied(reports, correction.id, { by: '014', where: '台帳#1' });
  assert.ok(!fs.readFileSync(path.join(reports, 'ledger-corrections/status.md'), 'utf8').includes(correction.id));
  assert.equal(fs.readFileSync(path.join(reports, 'ledger-corrections/corrections.jsonl'), 'utf8').trim().split('\n').length, 2);
  assert.ok(has(await check(fdl.text + refLine, { corrections: loadCorrections(reports) }), 'ORIG_KNOWN_WRONG_SUMMARY'));
  assert.equal((await check(good, { corrections: loadCorrections(reports) })).ok, true);
});

test('誤った要約の「」引用が原文の一部でも、訂正文を全部引用した提示は合格', async () => {
  const quoted = (await check('1. 返信案\n決める点：アニメ素材の納期を「12月18日（金）まで」とお客様に伝えてよいか' + refLine)).items[0].correction;
  assert.ok(quoted.wrong.includes('「12月18日（金）まで」'));
  assert.equal((await check(good, { corrections: [quoted] })).ok, true);
  assert.ok(has(await check('2. 返信の件\n決める点：「12月18日（金）まで」と伝えてよいか', { corrections: [quoted] }), 'ORIG_KNOWN_WRONG_SUMMARY'));
});

test('台帳Doc IDへ連動しwriteFeedに訂正文を表示、元配列は変更しない', async t => {
  const reports = temp(t), doc = '1HI4q81NQVLTeyj5q8Z52GTDkqv81rk1F_PYRSULRs2M';
  const correction = (await check(fdl.text + refLine)).items[0].correction;
  recordCorrection(reports, correction, { ledgerRefs: extractLedgerRefs(`AW-014-12345678 JG-chat-72979 20261215-1026-014-kaizen-original-text https://docs.google.com/document/d/${doc}/edit`) });
  const item = { id: 'AW-014-12345678', fullText: `返信下書き https://docs.google.com/document/d/${doc}/edit`, nextKim: '承認', title: 'FDL', status: 'open', origin: 'hook', firstSeenAt: '2026-12-16T00:00:00Z', updatedAt: '2026-12-16T00:00:00Z' };
  const updated = applyToApprovalWaitingItems([item], loadCorrections(reports));
  assert.equal(updated[0].originalCorrection.id, correction.id);
  assert.equal(item.originalCorrection, undefined);
  const home = path.join(reports, 'home');
  fs.mkdirSync(path.join(home, '.claude/approval-waiting'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude/approval-waiting/items.json'), JSON.stringify({ a: item }));
  writeFeed({ home, gbReportsDir: reports, pc: '014' });
  assert.match(fs.readFileSync(path.join(reports, 'latest-approval-waiting.md'), 'utf8'), /原文で訂正（K-050）:.*12月21日/u);
  assert.deepEqual(loadCorrections(path.join(reports, 'absent')), []);
});

test('報告文は対象外、本文の承認依頼と全文提示は対象', async () => {
  assert.equal((await check(fixture('real-73931-kim-1215-1024.md'))).ok, true);
  assert.equal((await check('承認いただいた返信は送信しました。')).ok, true);
  assert.equal(isDraftApprovalItem('下書きに入れました。承認いただいた文面に差し替え済みです。送信はしていません。'), false);
  assert.equal(isDraftApprovalItem('承認済みの文面は送信キューに残ったままです。'), false);
  assert.equal(isDraftApprovalItem('川本さんへの送信、完了しました。承認いただいた文面をDiscord DMで送りました。'), false);
  assert.equal(isDraftApprovalItem('返信下書きです。この文面で送ってよいですか。'), true);
  assert.equal(isDraftApprovalItem('購入比較：A社140万円、B社120万円。推奨：B社。'), false);
  const result = await check(fixture('real-73941-fuwa-1215.md'));
  assert.ok(result.findings.some(f => f.item === '8-1' && f.code === 'ORIG_FULLTEXT_NO_REF' && f.severity === 'warn'));
  assert.equal(result.ok, true);
});

test('全文提示は参照なしでも警告合格、同じ訂正文のfindingは重複しない', async () => {
  const full = `返信下書きです。この文面で送ってよいですか。\nご担当者様\nお世話になっております。\n本文です。\n株式会社オージャスト`;
  const warned = await check(full);
  assert.equal(warned.ok, true);
  assert.deepEqual(warned.findings.map(f => [f.code, f.severity]), [['ORIG_FULLTEXT_NO_REF', 'warn']]);
  const correction = (await check(fdl.text + refLine)).items[0].correction;
  const repeated = await check(fdl.text + refLine, { corrections: [correction, { ...correction, id: 'duplicate-id' }] });
  assert.equal(repeated.findings.filter(f => f.code === 'ORIG_KNOWN_WRONG_SUMMARY').length, 1);
});

test('引用・区切りの全文は隣接する承認項目の原文として扱う', async () => {
  const quoted = `> ご担当者様\n> お世話になっております。\n> 12月18日までに送ります。\n> よろしくお願いします。\n> 株式会社オージャスト\n\nこの文面で送ってよいか、判断をお願いします。`;
  const delimited = `---\nご担当者様\nお世話になっております。\n12月18日までに送ります。\nよろしくお願いします。\n株式会社オージャスト\n---\n\nこの文面で送ってよいですか。`;
  for (const text of [quoted, delimited]) {
    const result = await check(text);
    assert.equal(result.ok, true);
    assert.ok(result.findings.some(f => f.code === 'ORIG_FULLTEXT_NO_REF' && f.severity === 'warn'));
  }
});

test('全文ブロック外の要約で日付が違えば差し戻す', async () => {
  const text = `---\nご担当者様\nお世話になっております。\n12月18日までに送ります。\nよろしくお願いします。\n株式会社オージャスト\n---\n\n返信は12月19日までに送る文面です。この文面で送ってよいですか。`;
  const result = await check(text);
  assert.equal(result.ok, false);
  assert.ok(has(result, 'ORIG_FACT_NOT_IN_SOURCE'));
});

test('複数参照は相互の事実を誤検知せず、読めない1参照も拒否', async () => {
  const text = '返信下書きは「12/18までにお送りします。」「12/21以降ご連絡いたします。」でよいか。\n【原文】doc:one doc:two';
  assert.equal((await check(text, { resolveOriginal: async r => ({ text: r.id === 'one' ? '12月18日までにお送りします。' : '12月21日以降ご連絡いたします。' }) })).ok, true);
  assert.ok(has(await check(text, { resolveOriginal: async r => { if (r.id === 'two') throw new Error(); return { text: '12月18日までにお送りします。' }; } }), 'ORIG_UNREADABLE'));
});

test('resolver：Gmail message/draft・Doc export・Drive download・file・Beeperをモックで読む', async t => {
  const dir = temp(t), local = path.join(dir, 'original.txt'); fs.writeFileSync(local, original);
  const calls = [], tokens = [];
  const resolver = createOriginalResolver({ home: dir, getToken: async opts => { tokens.push(opts); return 'mock-token'; }, fetchImpl: async (url, options) => {
    calls.push({ url, options });
    if (url.includes('gmail')) return { ok: true, json: async () => {
      const message = { payload: { mimeType: 'text/plain', body: { data: Buffer.from(original).toString('base64url') } } };
      return url.includes('/drafts/') ? { message } : message;
    } };
    return new Response(original);
  } });
  for (const raw of [ref, 'gmail:seisaku-team@orgiast.jp:r-123', 'doc:one', 'drive:one', `file:${local}`]) {
    assert.equal((await resolver(parseOriginalRefs(`【原文】${raw}`)[0])).text, original);
  }
  assert.match(calls[0].url, /users\/me\/messages\/1a27425ce932f5ee\?format=full/);
  assert.match(calls[1].url, /drafts\/r-123/);
  assert.match(calls[2].url, /export\?mimeType=text%2Fplain/);
  assert.match(calls[3].url, /alt=media/);
  assert.equal(tokens[0].impersonate, 'seisaku-team@orgiast.jp');
  assert.match(tokens[0].scope, /gmail.readonly$/);
  const failed = createOriginalResolver({ getToken: async () => 'secret', fetchImpl: async () => new Response('secret', { status: 403 }) });
  await assert.rejects(failed({ kind: 'doc', id: 'no', raw: 'doc:no' }), /HTTP 403/);
  const originalEnv = { BEEPER_ACCESS_TOKEN: process.env.BEEPER_ACCESS_TOKEN, BEEPER_GATEWAY_DISABLE: process.env.BEEPER_GATEWAY_DISABLE };
  process.env.BEEPER_ACCESS_TOKEN = 'mock-beeper-token';
  process.env.BEEPER_GATEWAY_DISABLE = '1';
  t.after(() => { for (const [key, value] of Object.entries(originalEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const beeper = createOriginalResolver({ home: dir, fetchImpl: async () => new Response(JSON.stringify({ items: [{ id: 'msg', text: original }] }), { headers: { 'content-type': 'application/json' } }) });
  assert.equal((await beeper({ kind: 'beeper', id: 'chat#msg', raw: 'beeper:chat#msg' })).text, original);
});

test('本番8件：差し戻し2・警告2・対象外4', async () => {
  const expected = new Map([
    ['prod-75121.md', ['ORIG_NO_SOURCE', 'reject']], ['prod-74921.md', ['ORIG_NO_SOURCE', 'reject']],
    ['prod-73329.md', ['ORIG_FULLTEXT_NO_REF', 'warn']], ['prod-73665.md', ['ORIG_FULLTEXT_NO_REF', 'warn']],
    ['prod-75255.md', null], ['prod-74045.md', null], ['prod-73314.md', null], ['prod-70815.md', null]
  ]);
  for (const [name, wanted] of expected) {
    const result = await checkOriginalText(fixture(name));
    if (!wanted) { assert.equal(result.items.length, 0, name); assert.equal(result.findings.length, 0, name); continue; }
    assert.ok(result.findings.some(row => row.code === wanted[0] && row.severity === wanted[1]), name);
    assert.equal(result.ok, wanted[1] !== 'reject', name);
  }
});

test('CLI：--originalだけで差し戻し・記録・JSON・合格・no-record・helpを検証', t => {
  const reports = temp(t), file = path.join(reports, 'input.md');
  const run = extra => spawnSync(process.execPath, ['tools/original-text-check.mjs', '--file', file, '--reports', reports, '--original', `${ref}=${originalFile}`, ...extra], { cwd: root, encoding: 'utf8' });
  fs.writeFileSync(file, fdl.text + refLine);
  let result = run([]);
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stdout, /差し戻し（K-050）/u);
  assert.match(result.stdout, /差し替え用の文/u);
  assert.match(result.stdout, /台帳の訂正:/u);
  assert.equal(loadCorrections(reports).length, 1);
  result = run(['--json']); assert.equal(JSON.parse(result.stdout).ok, false);
  fs.writeFileSync(file, good);
  result = run([]); assert.equal(result.status, 0, result.stdout); assert.match(result.stdout, /原文照合: 合格/u);
  const absent = path.join(reports, 'no-record');
  fs.writeFileSync(file, fdl.text + refLine);
  result = run(['--no-record', '--reports', absent]);
  assert.equal(result.status, 2); assert.ok(!fs.existsSync(absent));
  assert.equal(run(['--help']).status, 0);
});

test('見張り：1メッセージ1イベントと差し戻し、金さん除外、取得失敗でも継続、暫定監査に計上', async t => {
  const reports = temp(t), config = JSON.parse(fs.readFileSync(path.join(root, 'config/approval-chat-watch.json')));
  const now = Date.parse('2026-12-16T09:00:00+09:00');
  const state = { items: {}, incidents: [], seen: [], cursors: {} };
  const decisions = { async analyze() { return { isAsk: false, isProgressQuestion: false, items: [] }; } };
  const message = { id: '72979', chatID: 'mock', ts: new Date(now).toISOString(), fromKim: false, text: push };
  const deps = { decisions, resolveOriginal: async () => { throw new Error('network unavailable'); } };
  await processBatch([message], { state, now, config, reports, deps });
  await processBatch([message], { state, now, config, reports, deps });
  let events = fs.readFileSync(path.join(reports, 'approval-chat-watch/events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).filter(r => r.type === 'original-text-check');
  assert.equal(events.length, 1); assert.equal(events[0].ok, false);
  assert.deepEqual(events[0].interim, [{ id: 'K-050', passed: false }]);
  const pushes = fs.readFileSync(path.join(reports, 'push-outbox', fs.readdirSync(path.join(reports, 'push-outbox'))[0]), 'utf8');
  assert.equal(pushes.split('【差し戻し・原文照合 K-050】').length - 1, 1);
  assert.doesNotMatch(pushes, /ORIG_NO_SOURCE:\s*ORIG_NO_SOURCE:/u);
  await processBatch([{ ...message, id: 'unreadable', text: good }, { ...message, id: 'kim', fromKim: true, text: good }], { state, now, config, reports, deps });
  events = fs.readFileSync(path.join(reports, 'approval-chat-watch/events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).filter(r => r.type === 'original-text-check');
  assert.equal(events.length, 2); assert.ok(events[1].codes.includes('ORIG_UNREADABLE'));
  assert.match(renderFeed(state, now), /K-050 対象2\/差し戻し2/u);
  fs.mkdirSync(path.join(reports, 'kaizen-interim'));
  fs.copyFileSync(path.join(root, 'tools/fixtures/judgment-gate/K-050.md'), path.join(reports, 'kaizen-interim/K-050.md'));
  assert.equal(loadInterimRules(reports, now)[0].error, undefined);
  assert.equal(auditInterim({ reports, now }).metrics.find(r => r.id === 'K-050').total, 2);
  assert.ok(!evaluateJudgment('返信下書きの承認', { reports, now }).findings.some(r => r.code === 'INTERIM_UNKNOWN_CHECK'));
  await processBatch([{ ...message, id: 'correction', text: fdl.text + refLine }], { state, now, config, reports, deps: { decisions, resolveOriginal } });
  assert.equal(loadCorrections(reports).length, 1);
});
