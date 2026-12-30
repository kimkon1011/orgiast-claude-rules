import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { judge } from './guest-message-gate.mjs';
import { latestFacts } from './lib/guest-facts.mjs';
import { main as preSend } from './pre-send-reply-check.mjs';

const fact = { id: 'f1', case: 'a', subject: '洗面所のお湯', fact: '条件つきで出る',
  condition: 'キッチンの給湯器コンセントが抜けていると出ない', source: '設備業者 2026-12-27 23:29',
  observedAt: '2026-12-27T23:29:00+09:00', supersededBy: null };
const bad = '洗面台ではお湯が出ない仕様でございました。シャワーのお湯はご利用いただけますので、そちらをご利用いただけますでしょうか';
const good = 'キッチンのシンク付近のコンセントが抜けていないかご確認ください。給湯器の電源で、抜けていると洗面所もシャワーもお湯が出ません。[出典: 設備業者 2026-12-27 23:29]';
const check = (text, instructionFacts) => judge({ text, facts: [fact], instructionFacts });
const codes = result => result.findings.map(f => f.code);

test('事故の両文を止め、最新の根拠と問題の文を併記する', () => {
  const result = check(bad);
  assert.equal(result.ok, false);
  assert.deepEqual(codes(result), ['NO_SOURCE', 'ASSERTION_WITHOUT_PRIMARY', 'CONTRADICTS_FACTS', 'NO_SOURCE', 'ALTERNATIVE_SHARES_CAUSE']);
  assert.match(result.findings[2].sentence, /洗面台/);
  assert.ok(result.findings[2].fix.includes(fact.condition));
  assert.deepEqual(check(good), { ok: true, findings: [] });
});
test('通常案内、署名、空行、明示した回答期限を通す', () => {
  for (const text of ['こんにちは。\nチェックインは15時からです。[出典: 予約票]\n\n管理人',
    '入口の暗証番号は予約画面に表示されます。[出典: 公式案内]',
    '館内では喫煙できません。[出典: 管理者]', '確認中ですので本日中に回答します。[出典: f1]']) {
    assert.deepEqual(check(text).findings, [], text);
  }
});
test('お詫びだけ、期限のない保留、出典の流用を止める', () => {
  for (const text of ['申し訳ございません。[出典: f1]', '確認中です。[出典: f1]', '少々お待ちください。[出典: f1]']) {
    assert.ok(codes(check(text)).includes('PENDING_WITHOUT_DUE'));
  }
  assert.deepEqual(codes(check('入室は不可です。ご案内します。[出典: 公式]')), ['NO_SOURCE', 'ASSERTION_WITHOUT_PRIMARY']);
  assert.deepEqual(codes(check('入室は不可です。[出典: 伝聞]')), ['ASSERTION_WITHOUT_PRIMARY']);
});
test('独立した系統の根拠がある代替案だけ通す', () => {
  const text = '代わりに別館をご利用ください。';
  assert.deepEqual(codes(check(text + '[出典: 公式]')), ['ALTERNATIVE_SHARES_CAUSE']);
  assert.ok(check(text + '[出典: 管理者が別系統と確認]').ok);
  assert.ok(judge({ text: text + '[出典: alt]', facts: [{ id: 'alt', subject: '別館', fact: '別系統' }] }).ok);
});
test('失効行と古い観測を除き、案件を区別する', () => {
  const other = { ...fact, case: 'b' };
  assert.deepEqual(latestFacts([fact, other, { ...fact, observedAt: '2026-10-01' },
    { ...fact, supersededBy: 'f1' }, { ...fact, superseded_by: 'f1' }]), [fact, other]);
});
test('誤った指示に触れずに送る場合だけ指示の不一致を指摘する', () => {
  const instruction = '洗面所のお湯は出ない仕様です。';
  assert.deepEqual(codes(check('ご案内します。[出典: f1]', instruction)), ['INSTRUCTION_FACT_UNCHECKED']);
  assert.deepEqual(check(good, instruction).findings, []);
});
test('CLIの行番号、終了値、指示ファイルと既存入口の opt-in', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'guest-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const draft = path.join(home, 'text'), ledger = path.join(home, 'facts.jsonl'), instruction = path.join(home, 'instruction');
  const args = ['--text-file', draft, '--json'];
  const cli = (...more) => spawnSync(process.execPath, [fileURLToPath(new URL('./guest-message-gate.mjs', import.meta.url)),
    ...args, '--facts', ledger, ...more], { encoding: 'utf8' });
  fs.writeFileSync(draft, good);
  fs.writeFileSync(ledger, JSON.stringify(fact) + '\n{\n{}');
  const broken = cli();
  assert.equal(broken.status, 2);
  assert.deepEqual(JSON.parse(broken.stdout).findings.map(f => f.sentence), [ledger + ' 2行目', ledger + ' 3行目']);
  fs.writeFileSync(ledger, JSON.stringify(fact));
  assert.equal(cli().status, 0);
  fs.writeFileSync(draft, 'ご案内します。');
  fs.writeFileSync(instruction, bad);
  assert.ok(codes(JSON.parse(cli('--instruction-file', instruction).stdout)).includes('INSTRUCTION_FACT_UNCHECKED'));
  let result;
  const run = (...more) => preSend(['--channel', 'line', '--chat', 'fixture', ...args, ...more], {
    home, stdout: out => { result = JSON.parse(out); }, stderr: () => {},
    fetchHistory: async () => ({ target: 'fixture', messages: [{ id: '1', text: '承知しました。', at: new Date().toISOString(), isSender: false }] })
  });
  assert.equal(await run(), 0, JSON.stringify(result));
  assert.equal(await run('--facts', ledger), 2);
  assert.ok(codes(result).includes('NO_SOURCE'));
});

test('同じ条件で結果が逆、独立未確認の代替案は通さない', () => {
  assert.deepEqual(codes(check('抜けていると洗面所のお湯が出ます。[出典: f1]')), ['CONTRADICTS_FACTS']);
  assert.deepEqual(codes(check('代わりに別館をご利用ください。[出典: 別系統かどうか未確認]')), ['ALTERNATIVE_SHARES_CAUSE']);
});
test('同じ対象の時刻を正規化し、新しい行だけで比較する', () => {
  const facts = [{ id: 'new', subject: '入室', fact: '15時から', observedAt: '2026-12-27' },
    { id: 'old', subject: '入室', fact: '14時から', observedAt: '2026-12-26' }];
  assert.ok(judge({ text: '入室は15:00からです。[出典: new]', facts }).ok);
  assert.deepEqual(codes(judge({ text: '入室は14時からです。[出典: new]', facts })), ['CONTRADICTS_FACTS']);
});

const g1 = { id: 'g1', role: 'guest_report', subject: 'シャワーのお湯', fact: '出る。1階洗面所だけ出ない', source: 'ゲスト 12/26 23:13' };
const s1 = { id: 's1', role: 'our_statement', open: true, subject: '洗面所のお湯の案内', fact: '「お湯出ます」と案内した', source: 'スタッフ 12/26 22:24' };
const z1 = { id: 'z1', role: 'primary', subject: 'キッチンのコンセント', fact: '給湯器の電源', source: '設備業者 12/27 23:29', ruledOut: 'お風呂とキッチンは湯が出ているため' };
const h1 = { id: 'h1', role: 'primary', subject: '1階洗面所のお湯', fact: '原因は未確認', source: '管理担当 12/28' };
const ledgerRows = [g1, s1, z1, h1];
const guestCodes = (text, facts = ledgerRows) => codes(judge({ text, facts, guest: true }));
const plug = 'キッチンの給湯器コンセントが刺さっているかご確認ください。[出典: z1]';
const correction = '先日「お湯出ます」とご案内したのは確認不足でした。[出典: s1]';
const reply = 'まだ原因が分かっておらず、ご滞在中は1階洗面所のお湯をお使いいただけない見込みです。[出典: h1]'
  + correction + 'お湯は1階のお風呂、2階のキッチンをお使いいただけますでしょうか。[出典: g1]';

test('症状と合わない確認依頼、除外済みの原因、過去の案内漏れを区別する', () => {
  assert.ok(guestCodes(bad + '。').includes('REQUEST_WITHOUT_MATCH'));
  assert.deepEqual(guestCodes(plug), ['CITES_RULED_OUT', 'REQUEST_WITHOUT_MATCH', 'PRIOR_STATEMENT_UNADDRESSED']);
  const { ruledOut, ...power } = z1;
  assert.deepEqual(guestCodes(plug, [g1, s1, power]), ['REQUEST_WITHOUT_MATCH', 'PRIOR_STATEMENT_UNADDRESSED']);
  assert.deepEqual(guestCodes(plug + correction, [g1, s1, { ...power, explains: ['g1'] }]), []);
  assert.deepEqual(guestCodes(reply), []);
  assert.deepEqual(guestCodes(reply.replace(correction, '')), ['PRIOR_STATEMENT_UNADDRESSED']);
  assert.deepEqual(codes(judge({ text: plug, facts: ledgerRows })), []);
});

test('同じ対象でも役割を分け、失効した申告は根拠にしない', () => {
  const primary = { ...g1, id: 'p', role: 'primary', explains: ['g1'] };
  assert.deepEqual(latestFacts([g1, primary]), [g1, primary]);
  const request = 'お試しください。[出典: p]';
  assert.deepEqual(guestCodes(request, [{ ...g1, supersededBy: 'g2' }, primary]), ['MISSING_GUEST_REPORT', 'REQUEST_WITHOUT_MATCH']);
  assert.deepEqual(guestCodes(request, [g1, primary, { ...g1, id: 'g2' }]), ['REQUEST_WITHOUT_MATCH']);
  assert.deepEqual(guestCodes(request, [g1, primary]), []);
});

test('挨拶の出典では未対応の案内を消さず、決着した案内は求めない', () => {
  const second = { ...s1, id: 's2', subject: '訪問予定' };
  assert.deepEqual(guestCodes('こんにちは。[出典: s1][出典: z1]', [g1, s1, second, z1]),
    ['PRIOR_STATEMENT_UNADDRESSED', 'PRIOR_STATEMENT_UNADDRESSED']);
  assert.deepEqual(guestCodes(correction, [g1, s1, { ...second, open: false }]), []);
});

test('同じ対象の未対応の案内は出典ごとに確認し、失効した案内は求めない', () => {
  const first = { ...s1, observedAt: '2026-12-26T22:24:00+09:00' };
  const second = { ...s1, id: 's2', fact: '「確認中」と案内した', source: 'スタッフ 12/26 23:02',
    observedAt: '2026-12-26T23:02:00+09:00' };
  const facts = [g1, first, second];
  const text = 'その後「確認中」とお伝えした件は15時までにご連絡します。[出典: s2]';
  const result = judge({ text, facts, guest: true });
  assert.equal(result.ok, false);
  assert.deepEqual(codes(result), ['PRIOR_STATEMENT_UNADDRESSED']);
  assert.equal(result.findings[0].sentence, first.fact);
  assert.deepEqual(guestCodes(correction + text, facts), []);
  assert.deepEqual(guestCodes(correction.replace('s1', first.source) + text, facts), []);
  for (const key of ['supersededBy', 'superseded_by']) {
    assert.deepEqual(guestCodes(text, [g1, { ...first, [key]: 's2' }, second]), []);
  }
});

test('操作依頼と待機依頼を区別する', () => {
  for (const action of ['ご確認ください', 'お確かめください', 'お試しください', '差し込んでください', '押してください',
    '入れてください', '見ていただけますか', 'お試しいただけますでしょうか']) {
    assert.deepEqual(guestCodes(action + '？[出典: h1]', [g1, h1]), ['REQUEST_WITHOUT_MATCH'], action);
    assert.deepEqual(guestCodes(action + '？[出典: g1]', [g1]), [], action);
  }
  assert.deepEqual(guestCodes('お待ちいただけますでしょうか。[出典: h1]', [g1, h1]), ['PENDING_WITHOUT_DUE']);
  assert.deepEqual(guestCodes('15時までお待ちいただけますか。[出典: h1]', [g1, h1]), []);
});

test('ゲストが使えると申告した代替手段を通す', () => {
  const text = '代わりにそちらをご利用ください。[出典: g1]';
  assert.deepEqual(guestCodes(text, [g1]), []);
  assert.deepEqual(guestCodes(text, [{ ...g1, fact: '出ない' }]), ['ALTERNATIVE_SHARES_CAUSE']);
  assert.deepEqual(codes(judge({ text, facts: [g1] })), ['ALTERNATIVE_SHARES_CAUSE']);
});

test('言い訳を止め、時刻・駐車場・Wi-Fiの通常案内を通す', () => {
  for (const reason of ['担当者が不在のため', '混み合っており', '多忙で', '手違いで', '行き違いで', '確認に時間を要し']) {
    assert.deepEqual(guestCodes(reason + '、ご連絡が遅れました。[出典: h1]', [g1, h1]), ['EXCUSE']);
  }
  for (const [subject, info] of [['チェックイン', '15時からです'], ['駐車場', '建物の裏にあります'], ['Wi-Fi', '全室で無料です']]) {
    const report = { ...g1, subject, fact: '詳細を知りたい' };
    assert.deepEqual(guestCodes(subject + 'は' + info + '。[出典: p]', [report, { ...report, role: 'primary', id: 'p', fact: info }]), []);
  }
});

test('両入口で台帳を必須にし、合格時だけ改行を保った送信用本文を残す', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'guest-cli-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const draft = path.join(home, 'draft'), ledger = path.join(home, 'facts'), out = path.join(home, 'out');
  const args = ['--text-file', draft, '--guest', '--json'];
  const cli = (...more) => spawnSync(process.execPath, [fileURLToPath(new URL('./guest-message-gate.mjs', import.meta.url)),
    ...args, '--out', out, ...more], { encoding: 'utf8' });
  const files = ['--facts', ledger];
  fs.writeFileSync(ledger, ledgerRows.map(row => JSON.stringify(row)).join('\n'));
  fs.writeFileSync(draft, reply.replace('[出典: h1]', '  [出典： h1]  \r\n'));
  assert.equal(cli(...files).status, 0);
  assert.equal(fs.readFileSync(out, 'utf8'), reply.replace('[出典: h1]', '\r\n').replace('[出典: s1]', '').replace('[出典: g1]', ''));
  assert.equal(cli().status, 2);
  assert.equal(fs.statSync(out).size, 0);
  fs.writeFileSync(draft, plug);
  fs.writeFileSync(out, '古い案内');
  assert.equal(cli(...files).status, 2);
  assert.equal(fs.statSync(out).size, 0);
  let result;
  const run = (...more) => preSend(['--channel', 'line', '--chat', 'fixture', ...args, ...more], {
    home, stdout: data => { result = JSON.parse(data); }, stderr: () => {},
    fetchHistory: async () => ({ target: 'fixture', messages: [{ id: '1', text: '承知しました。', at: new Date().toISOString(), isSender: false }] })
  });
  await assert.rejects(run(), /--facts/);
  assert.equal(await run(...files), 2);
  assert.ok(codes(result).includes('CITES_RULED_OUT'));
  fs.writeFileSync(draft, reply);
  assert.equal(await run(...files), 0, JSON.stringify(result));
  fs.writeFileSync(ledger, [{ role: 'other' }, { open: 1 }, { explains: 'g1' }, { explains: [1] }, { ruledOut: false }]
    .map(fields => JSON.stringify({ ...g1, ...fields })).join('\n'));
  assert.equal(codes(JSON.parse(cli(...files).stdout)).filter(code => code === 'INVALID_FACT').length, 5);
});

test('出力先が入力と同じ場合は原稿と台帳を保護し、不合格時に新規出力しない', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'guest-out-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const draft = path.join(home, 'draft'), ledger = path.join(home, 'facts'), out = path.join(home, 'out');
  fs.writeFileSync(draft, plug);
  fs.writeFileSync(ledger, JSON.stringify(g1));
  for (const file of [draft, ledger, out]) {
    const run = spawnSync(process.execPath, [fileURLToPath(new URL('./guest-message-gate.mjs', import.meta.url)),
      '--guest', '--text-file', draft, '--facts', ledger, '--out', file], { encoding: 'utf8' });
    assert.equal(run.status, 2);
  }
  assert.equal(fs.readFileSync(draft, 'utf8'), plug);
  assert.equal(fs.readFileSync(ledger, 'utf8'), JSON.stringify(g1));
  assert.equal(fs.existsSync(out), false);
});
