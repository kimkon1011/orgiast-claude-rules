import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { HEADERS, decideAction, saveLocalStore, valuesToRow } from './followup-ledger.mjs';
import { extractClaims, runCli } from './ledger-claim-audit.mjs';

const id = 'switch-018-to-cr-account';
const claim = '追いかけ台帳 `switch-018-to-cr-account`（期限 2026-12-12 18:00）登録済み';
const sample = '## 018の切替\n- デスクトップのファイルをダブルクリック。人にしかできない\n### 用意したもの\n- ' + claim;
const now = Date.parse('2026-12-13T10:00:00+09:00');

function fixture(t, summary = sample) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-claim-audit-'));
  const old = process.env.FOLLOWUP_LEDGER_HOME;
  process.env.FOLLOWUP_LEDGER_HOME = dir;
  t.after(() => {
    if (old === undefined) delete process.env.FOLLOWUP_LEDGER_HOME;
    else process.env.FOLLOWUP_LEDGER_HOME = old;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(dir, 'summary-018.md'), summary);
  const rows = [], messages = [], history = [];
  const sheets = {
    metadata: async () => ({ sheets: ['ledger', 'history'].map(title => ({ properties: { title, gridProperties: { columnCount: HEADERS.length } } })) }),
    get: async (_, range) => range.includes('!A1:') ? [HEADERS] : structuredClone(range.includes('ledger') ? rows : history),
    append: async (_, range, values) => (range.includes('ledger') ? rows : history).push(...structuredClone(values)),
    update: async () => assert.fail('既存行を更新しない'),
  };
  const run = (args = [], overrides = {}) => runCli(['--reports-dir', dir, '--pcs', '018', '--act', '--json', ...args],
    { config: { spreadsheetId: 'mock' }, sheets, now, inbox: item => messages.push(item), ...overrides });
  return { run, rows, messages, sheets, dir, history };
}

test('018 の登録報告を正本に補い、同じ報告内の手順を期限超過の ask にする', async t => {
  const { run, rows, messages, history } = fixture(t);
  const result = await run();
  assert.equal(result.ok, true, JSON.stringify(result.problems));
  assert.equal(rows.length, 1);
  assert.equal(history.length, 1);
  const row = valuesToRow(rows[0]);
  assert.equal(row.id, id);
  assert.equal(row.status, '依頼中');
  assert.equal(row.requestKind, 'human');
  assert.deepEqual(decideAction(row, [], new Date(now)), { action: 'escalate', reason: '手動チャネル・期限超過' });
  assert.equal(row.channel, 'manual');
  assert.equal(row.ownerPc, '018');
  assert.equal(row.note, '自動補完');
  assert.equal(row.requestedBy, 'ledger-claim-audit');
  assert.equal(Date.parse(row.dueAt), Date.parse('2026-12-12T18:00:00+09:00'));
  assert.equal(row.task, 'summary-018.md:4 で登録済みと書かれたが正本に無かった: - ' + claim);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].dedupeKey, 'ledger-claim-audit:' + id);
  assert.equal(messages[0].kind, 'ask');
  assert.match(messages[0].text, /人にしかできない1点.*ダブルクリック/);
});

test('正本に既存なら書き込みも通知もない', async t => {
  const { run, rows, messages, history } = fixture(t);
  rows.push([id]);
  assert.deepEqual((await run()).actions, []);
  assert.deepEqual([rows, messages, history], [[[id]], [], []]);
});

test('重複報告・次回巡回でも同じIDは二度補完しない', async t => {
  const { run, rows, messages, history } = fixture(t, sample + '\n' + claim);
  await run();
  rows.length = 0;
  assert.deepEqual((await run()).actions, []);
  assert.equal(history.length, 1);
  assert.equal(messages.length, 1);
});

test('期限前はinfo、期限なしは発見から24時間後、別報告の承認は対象外', async t => {
  const { run, rows, messages } = fixture(t, [
    'followup-ledger `before-due` 期限 2026-12-14 12:00 登録した',
    '台帳 `no-due` 追加済み', '台帳 `past-due` 期限 2026-12-12 18:00 登録しました',
    '## 別件', '承認ボタンをクリック',
  ].join('\n'));
  await run();
  assert.deepEqual(messages.map(item => item.kind), ['info', 'info', 'info']);
  assert.equal(Date.parse(valuesToRow(rows[1]).dueAt), now + 86400_000);
});

test('cc-015-ig-token-setup はダブルクリックが残っても既存なら触らない', async t => {
  const { run, rows, messages } = fixture(t, '台帳 `cc-015-ig-token-setup` 登録済み 期限 2026-12-12 18:00\n残り一手: Lahaina_Instagram_Token_Setup.cmdを018デスクトップでダブルクリック');
  rows.push(['cc-015-ig-token-setup']);
  assert.deepEqual((await run()).actions, []);
  assert.deepEqual(messages, []);
});

test('IDの大文字小文字と末尾の空白を正規化して比較する', async t => {
  const { run, rows, messages } = fixture(t, claim.replace(id, id + ' '));
  rows.push([id.toUpperCase() + '  ']);
  assert.deepEqual((await run()).actions, []);
  assert.equal(messages.length, 0);
});

test('dry-runは予定だけを返し、ローカル退避行を正本と誤認しない', async t => {
  const { run, dir, rows, messages } = fixture(t);
  saveLocalStore({ items: [{ id, _pendingSheet: true }], history: [] });
  assert.equal((await run(['--dry-run'])).actions[0].kind, 'ask');
  assert.equal(fs.existsSync(path.join(dir, 'ledger-claim-audit-state.json')), false);
  assert.deepEqual([rows, messages], [[], []]);
  assert.equal((await run()).ok, true);
  assert.equal(rows.length, 1);
});

test('正本が読めない時はローカルに切り替えて補完しない', async t => {
  const { run, sheets, messages } = fixture(t);
  sheets.get = async () => { throw new Error('HTTP 429'); };
  await assert.rejects(run(), /正本を取得できない/);
  assert.deepEqual(messages, []);
});

test('addのexit 3・読み戻し不一致は通知しない。復旧後に補完する', async t => {
  const { run, sheets, rows, messages } = fixture(t);
  const append = sheets.append;
  sheets.append = async () => { throw new Error('HTTP 503'); };
  assert.match((await run()).problems[0].error, /exit 3/);
  sheets.append = async () => {};
  assert.match((await run()).problems[0].error, /補完後の正本/);
  assert.deepEqual(messages, []);
  sheets.append = append;
  assert.equal((await run()).ok, true);
  assert.equal(rows.length, 1);
  assert.equal(messages.length, 1);
});

test('通知失敗後は台帳に再追加せず通知のみ再試行', async t => {
  const { run, rows, messages, history } = fixture(t);
  assert.equal((await run([], { inbox() { throw new Error('locked'); } })).ok, false);
  await run();
  assert.deepEqual([rows.length, history.length, messages.length], [1, 1, 1]);
});

test('定期実行は000以外で読み書きしない', async t => {
  const { run, sheets } = fixture(t);
  sheets.get = () => assert.fail();
  assert.equal((await run(['--hub-only'], { pc: '018' })).skipped, 'not-hub');
});

test('Drive経由の000巡回で元の行番号を保持し、200字を超えた引用を制限する', async t => {
  const { sheets, rows } = fixture(t);
  const files = new Map([['summary-018.md', '\n' + claim + 'あ'.repeat(300)]]);
  const result = await runCli(['--hub-only', '--dry-run', '--pcs', '018'], {
    pc: 'kim-PC', now, sheets, config: { spreadsheetId: 'mock', pcAliases: { '000': 'kim-PC' } },
    getOrderDriveToken: async () => 'mock',
    findOrderDriveFile: async ({ name }) => files.has(name) ? { id: name } : null,
    driveApi: async (_, url, options) => {
      assert.equal(options, undefined);
      assert.match(url, /summary-018\.md\?alt=media/);
      return { text: async () => files.get('summary-018.md') };
    },
  });
  assert.equal(result.actions[0].line, 2);
  assert.equal(rows.length, 0);
  assert.equal([...extractClaims('018', files.get('summary-018.md'))[0].body].length, 200);
});
