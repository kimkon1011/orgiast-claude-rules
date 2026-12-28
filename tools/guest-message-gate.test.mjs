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
