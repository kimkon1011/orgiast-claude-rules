import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { main as register } from './register-unregistered-requests.mjs';
import { deskClient, isRequest, readLedger, readTickets, runCli } from './unregistered-requests.mjs';

const now = Date.parse('2030-03-01T12:00:00Z');
const page = (items, oldestCursor) => ({ items, hasMore: !!oldestCursor, oldestCursor });
const msg = (id, text = '確認して', hours = 1) => ({ id, text, timestamp: now - hours * 3600_000, isSender: true });
const failed = async () => { throw Error('秘密のエラー本文'); };
function fixture(t, a = [], b = []) {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'tmp-test-direct-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const folder = join(dir, 'unregistered-requests');
  const state = join(folder, 'state.json'), latest = join(folder, 'latest.md');
  const api = {
    getAccounts: async () => [{ id: 'mock', bridge: { type: 'Muse' } }],
    listChats: async () => page([{ id: 'one', accountID: 'mock' }, { id: 'two', title: 'Grok Bot' },
      { id: 'other', network: 'ChatGPT Dots' }]),
    listMessages: async id => page(id === 'one' ? a : id === 'two' ? b : [msg('other', '対象外を調べて')]),
  };
  const run = async (overrides = {}, args = []) => {
    const lines = [];
    const code = await runCli(args, { dir, now, api, ledger: async () => [], tickets: async () => [],
      log: line => lines.push(line), ...overrides });
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^(?:(?:未登録|候補|照合未確認|前回から残っている未登録|AIからの取り次ぎ|続きの指示|未確認の情報源)\d+件\s*)+$/);
    const report = fs.readFileSync(latest, 'utf8');
    assert.doesNotMatch(report, /秘密のエラー本文|対象外を調べて/);
    return { code, output: lines[0], report, seen: JSON.parse(fs.readFileSync(state)).seen };
  };
  const status = join(folder, 'run-status.json');
  return { api, run, folder, state, latest, dir, status, readStatus: () => JSON.parse(fs.readFileSync(status)) };
}

test('000 の Windows だけで登録を呼ぶ。判定のみの場合は登録しない', () => {
  const calls = [];
  const spawnImpl = (...args) => { calls.push(args); return { status: 0, stdout: 'stub' }; };
  for (const label of ['kim-PC', 'other', '']) {
    const before = calls.length;
    const options = { label, platform: 'win32', spawnImpl };
    assert.equal(register({ ...options, check: true }), label === 'kim-PC' ? 0 : 2);
    assert.equal(register({ ...options, platform: 'linux' }), 0);
    assert.equal(calls.length, before);
    assert.equal(register(options), 0);
    assert.equal(calls.length, before + (label === 'kim-PC' ? 1 : 0));
  }
  assert.equal(calls.length, 1);
  assert.equal(calls[0][2].windowsHide, true);
  assert.match(calls[0][1].at(-1), /register-unregistered-requests\.ps1$/);
});

test('000 専用の非表示タスクは毎日00:20起点で4時間ごとに48時間を点検する', () => {
  const read = name => fs.readFileSync(join(import.meta.dirname, name), 'utf8');
  const source = read('register-unregistered-requests.ps1');
  assert.match(source, /register-unregistered-requests\.mjs'\) --is-controller\s+if \(\$LASTEXITCODE -eq 2\) \{ exit 0 \}/);
  assert.match(source, /Resolve-RegisterToolsDir.*'unregistered-requests\.mjs'/);
  assert.match(source, /\$script = Join-Path \$toolsDir 'unregistered-requests\.mjs'/);
  assert.match(source, /New-HiddenScheduledTaskAction -Execute \$node -ChildArgument @\(\$script, '--hours', '48'\)/);
  assert.match(source, /New-ScheduledTaskTrigger -Daily -At '00:20'/);
  assert.match(source, /-RepetitionInterval \(New-TimeSpan -Hours 4\) -RepetitionDuration \(New-TimeSpan -Hours 24\)/);
  assert.match(source, /\$trigger\.Repetition = \$repeat\.Repetition/);
  assert.match(source, /-Priority 4 .* -ExecutionTimeLimit \(New-TimeSpan -Minutes 10\) -MultipleInstances IgnoreNew/);
  const item = JSON.parse(read('setup-manifest.json')).items.find(i => i.id === 'task:unregistered-requests');
  assert.equal(item.scope, 'kim-only');
  assert.equal(item.type, 'scheduled-task');
  assert.equal(item.severity, 'optional');
  assert.equal(item.spec.name, 'OrgiastUnregisteredRequests');
  assert.equal(item.spec.maxRunAgeHours, 6);
  assert.deepEqual(item.repair, ['register-unregistered-requests.mjs']);
  assert.ok(source.includes("$taskName = '" + item.spec.name + "'"));
  const entries = JSON.parse(read('fleet-scope.json')).entries.filter(e => e.step === item.id);
  assert.ok(entries.every(e => e.scope === 'kim-only'));
  assert.deepEqual(entries.map(e => e.path).sort(), ['tools/register-unregistered-requests.mjs',
    'tools/register-unregistered-requests.ps1', 'tools/unregistered-requests.mjs']);
});

test('実行状況に時刻・結果・件数だけを記録し、一部未確認と中止では最終成功時刻を維持する', async t => {
  const { run, readStatus, state, latest } = fixture(t, [
    msg('a', '見本宛の非公開資料を調べて'), msg('b', '進めて'), msg('c', '【依頼：非公開】図を作って'),
  ]);
  const first = await run({}, ['--hours', '48']);
  assert.equal(first.code, 0);
  const lastSuccessAt = '2030-03-01T21:00:00+09:00';
  const counts = { 未登録: 1, 候補: 0, 照合未確認: 0, 前回から残っている未登録: 0,
    AIからの取り次ぎ: 1, 続きの指示: 1, 未確認の情報源: 0 };
  assert.deepEqual(readStatus(), { runAt: lastSuccessAt, result: '成功', counts, lastSuccessAt });
  const partial = await run({ now: now + 60_000, tickets: failed });
  assert.equal(partial.code, 2);
  assert.equal(partial.output, '照合未確認1件　AIからの取り次ぎ1件　続きの指示1件　未確認の情報源1件');
  assert.deepEqual(readStatus(), { runAt: '2030-03-01T21:01:00+09:00', result: '一部未確認',
    counts: { ...counts, 未登録: 0, 照合未確認: 1, 未確認の情報源: 1 }, lastSuccessAt });
  fs.writeFileSync(state, '壊れた記録の秘密の本文');
  await assert.rejects(run({ now: now + 120_000 }), SyntaxError);
  assert.deepEqual(readStatus(), { runAt: '2030-03-01T21:02:00+09:00', result: '中止', counts: null, lastSuccessAt });
  assert.equal(fs.readFileSync(latest, 'utf8'), partial.report);
  assert.equal(fs.readFileSync(state, 'utf8'), '壊れた記録の秘密の本文');
});

test('初回中止や壊れた実行状況から復旧でき、前回の任意の文字列を転記しない', async t => {
  const { run, readStatus, status } = fixture(t);
  await assert.rejects(run({}, ['--hours', '0']), /hours/);
  assert.equal(readStatus().lastSuccessAt, null);
  for (const raw of ['{', JSON.stringify({ lastSuccessAt: '秘密の本文', chat: '秘密の部屋' })]) {
    fs.writeFileSync(status, raw);
    assert.equal((await run({ ledger: failed })).code, 2);
    assert.equal(readStatus().lastSuccessAt, null);
    assert.doesNotMatch(fs.readFileSync(status, 'utf8'), /秘密/);
  }
  assert.equal((await run()).code, 0);
  assert.equal(readStatus().lastSuccessAt, readStatus().runAt);
});

test('実行状況だけが保存できない場合も点検の結果と例外を保つ', async t => {
  const { run, status } = fixture(t, [msg('a')]);
  fs.mkdirSync(status, { recursive: true });
  assert.equal((await run()).code, 0);
  assert.equal((await run({ tickets: failed })).code, 2);
  await assert.rejects(run({}, ['--hours', '0']), /hours/);
});

test('短文、敬語、命令形、長文中の依頼、引用の外にある新規依頼', () => {
  for (const text of ['して', 'お願い！', '調べて', '確認してね', '資料を作れ', '再確認せよ', '原因を調べろ',
    'ご確認をお願いいたします。', '調べていただけますか？', '確認して下さい', '背景です。'.repeat(100) + '一覧を作って。以上です。',
    'ありがとう。続きもお願い', '> 受付ID: old\n別の案を調べて', '「確認して」の箇所を直して',
    '通知設定を確認して', '応募通知の形式を調べて', '応募がありました。新規依頼です。案内を作って',
    '面接の日程を新しく調整して', '履歴書の書式を作ってください']) assert.equal(isRequest(text), true, text);
});

test('雑談、お礼、返事、転送通知、採用通知、引用だけ、受付済みの文を拾わない', () => {
  for (const text of ['こんにちは', '何してる？', 'どうして？', '応募がありました。履歴書を確認してください。', '確認しています', '確認してくれてありがとう', '助かりました',
    'ありがとう！', 'はい', 'OK', 'よろしくお願いします', '【自動通知】動作を確認してください', '通知：対応して',
    '【応募通知】履歴書を確認してください', 'Airワークからのお知らせ。応募がありました。', '面談の日程が確定しました',
    '> 確認して\n＞ 調べて', '「調べて」', '『お願い』', '```\n確認して\n```', '受付ＩＤ：demo-a\n確認して',
    '【指示ID demo-b】調べて', '（受付ID: demo-c）お願い']) assert.equal(isRequest(text), false, text);
});

test('架空の実行例。48時間以内の自分の発言だけを別日時ごとに記録し、再取得を除く', async t => {
  const { run } = fixture(t, [msg('a'), msg('a'), msg('b', '確認して', 48), msg('old', '作って', 49),
    msg('future', '直して', -1), { ...msg('auto'), type: 'NOTIFICATION' }, { ...msg('reply'), isSender: false }, { ...msg('del'), isDeleted: true }],
  [msg('a', '例の図を作って')]);
  const first = await run({ tickets: async () => [{ id: 'example', task: '例の図を作って。' }] });
  assert.equal(first.code, 0);
  assert.match(first.output, /^未登録2件　候補1件/);
  assert.equal(Object.keys(first.seen).length, 3);
  assert.equal(first.report.match(/確認して/g).length, 2);
  assert.match(first.report, /## 候補\n- .*Grok Bot.*受付票 example/);
  const repeat = await run();
  assert.match(repeat.output, /^未登録0件　候補0件/);
  assert.deepEqual(repeat.seen, first.seen);
  assert.match(repeat.report, /## 未登録\nなし/);
  assert.equal(section(repeat.report, '前回から残っている未登録').match(/確認して/g).length, 2);
  assert.match((await run({}, ['--hours', '50'])).output, /^未登録1件/);
  await assert.rejects(run({}, ['--hours', '0']), /hours/);
});

test('台帳・受付票のID、サービスとチャットと発言の組だけが確定。本文は候補にとどめる', async t => {
  const { run } = fixture(t, [msg('a'), msg('b'), msg('c', '見本の修正をお願い'), msg('d', '計画を調べて'),
    { ...msg('e'), ticketId: 'ticket' }, { ...msg('f'), orderId: 'subtask' }, msg('g', '別件の確認をお願い')]);
  const result = await run({
    ledger: async () => [
      { id: 'one', task: '旧文', channel: 'beeper', chatId: 'one', lastSentId: 'a' },
      { id: 'two', task: '旧文', channel: 'telegram', chatId: 'one', lastSentId: 'c' },
      { id: 'three', task: '今日の見本の修正をお願い', channel: 'beeper', chatId: 'other', lastSentId: 'c' },
      { id: 'four', task: '処理', note: '指示ID: subtask' },
    ],
    tickets: async () => [
      { id: 'ticket', task: '計画を調べて', requestSource: { service: 'Muse', chatID: 'one', messageID: 'b' } },
      { id: 'other', task: '別文', chatId: 'one', messageId: 'g' },
    ],
  });
  assert.match(result.output, /^未登録1件　候補2件/);
  assert.match(result.report, /別件の確認をお願い/);
  assert.match(result.report, /依頼台帳 three/);
  assert.match(result.report, /受付票 ticket/);
});

test('Beeper、受付の複数ページを読み、カーソルが進まなければ未確認', async t => {
  const { run, api } = fixture(t);
  api.listChats = async ({ cursor }) => cursor ? page([{ id: 'two', network: 'Grok Bot' }]) : page([{ id: 'one', accountName: 'Muse' }], 'next');
  api.listMessages = async (id, { cursor }) => id === 'two' ? page([]) : cursor ? page([msg('b')]) : page([msg('a')], 'next');
  const calls = [];
  const call = async (op, { since }) => {
    calls.push([op, since]);
    return since ? { rows: [{ id: 'end', task: '確認して' }], hasMore: false }
      : { rows: [{ id: 'first', task: '別文', updatedAt: 't' }], hasMore: true, cursor: { id: 'first', updatedAt: 't' } };
  };
  const result = await run({ tickets: () => readTickets({ call }) });
  assert.match(result.output, /候補2件/);
  assert.deepEqual(calls, [['changes', null], ['changes', { id: 'first', updatedAt: 't' }]]);
  api.listMessages = async () => page([], 'stuck');
  assert.equal((await run()).code, 2);
  await assert.rejects(readTickets({ call: () => call('changes', { since: null }) }));
  await assert.rejects(readTickets({ call: async () => ({}) }));
  await assert.rejects(readTickets({ call: async () => ({ ok: false, rows: [], hasMore: false }) }));
});

test('受付には票の読み取りだけを送る。設定なしと空の応答を区別', async t => {
  const { dir } = fixture(t);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(JSON.parse(options.body));
    return Response.json({ rows: [], hasMore: false });
  });
  await assert.rejects(readTickets({ home: dir }));
  fs.mkdirSync(join(dir, '.claude'));
  fs.writeFileSync(join(dir, '.claude', 'telegram-desk-runner.env'),
    'WORKER_URL=https://localhost/api/worker\nRUNNER_SECRET=mock\n');
  assert.deepEqual(await readTickets({ home: dir }), []);
  assert.deepEqual(calls, [{ op: 'changes', since: null }]);
});

test('受付は changes 以外と不正な接続先を送信前に拒否し、外部の中止も反映する', async t => {
  const { dir } = fixture(t);
  fs.mkdirSync(join(dir, '.claude'));
  const client = origin => {
    fs.writeFileSync(join(dir, '.claude', 'telegram-desk-runner.env'),
      'WORKER_URL=' + origin + '/api/worker\nRUNNER_SECRET=mock\n');
    return deskClient(dir);
  };
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true }));
  for (const origin of ['http://', 'https://user@', 'https://:pass@'].map(start => start + 'desk.invalid')) {
    assert.throws(() => client(origin), { message: '形式不正' });
  }
  const call = client('https://desk.invalid');
  for (const op of ['wake', 'cmd', 'attachment', undefined]) {
    await assert.rejects(call(op), { message: '拒否' });
  }
  await assert.rejects(call('changes', { toJSON: () => ({ op: 'wake' }) }), { message: '拒否' });
  await assert.rejects(call('changes', {}, AbortSignal.abort()), { message: '時間切れ' });
  assert.equal(fetchMock.mock.callCount(), 0);

  const timeout = t.mock.method(AbortSignal, 'timeout');
  const controller = new AbortController();
  await call('changes', { op: 'wake', since: null }, controller.signal);
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.deepEqual(timeout.mock.calls[0].arguments, [10_000]);
  const [url, options] = fetchMock.mock.calls[0].arguments;
  assert.equal(url.href, 'https://desk.invalid/api/worker');
  assert.equal(options.method, 'POST');
  assert.equal(options.redirect, 'error');
  assert.equal(options.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(options.body), { since: null, op: 'changes' });
  assert.equal(options.signal.aborted, false);
  controller.abort();
  assert.equal(options.signal.aborted, true);
});

const validRows = count => Array.from({ length: count }, (_, i) => ({ id: 'sample-' + i, task: '別の作業' }));
test('少数のID欠落は情報源ごとに集計し、別の情報源の不正率には影響しない', async t => {
  const { run } = fixture(t, [msg('a', '空の色を調べて')]);
  const ledger = async () => [{ task: '見本' }, { id: null, task: '空の色を調べて' }, ...validRows(48)];
  const tickets = async () => [{ id: '', task: '試作品' }, ...validRows(18)];
  const result = await run({ ledger, tickets });
  assert.equal(result.code, 2);
  assert.match(result.report, /IDの無い台帳の行 2件/);
  assert.match(result.report, /IDの無い受付票の行 1件/);
  assert.equal(section(result.report, '取得できなかった情報源'), '- 受付票　未確認（形式不正）');
  assert.match(section(result.report, '照合未確認'), /空の色を調べて.*依頼台帳 IDなし/);
});

for (const source of ['ledger', 'tickets']) {
  const name = source === 'ledger' ? '台帳' : '受付票';
  test(name + 'のID空欄がちょうど5%なら本文だけで照合し、超過時はその情報源を未確認にする', async t => {
    const { run } = fixture(t, [
      msg('a', '架空の図案を作って'), { ...msg('b', '表を直して'), receiptId: 'alias' },
      { ...msg('c', '資料を探して'), orderId: 'ref' }, { ...msg('d', '手順を教えて'), ticketId: 'sample-0' },
    ]);
    const blank = { id: '　 ', task: '架空の図案を作って', ticketId: 'alias', note: '受付ID: ref',
      requestSource: { service: 'Muse', chatID: 'one', messageID: 'a' } };
    const lookup = n => run({ [source]: async () => [blank, ...validRows(n)] });
    const over = await lookup(18);
    assert.equal(over.code, 2);
    assert.ok(section(over.report, '取得できなかった情報源').includes(name + '　未確認（形式不正）'));
    assert.match(section(over.report, '照合未確認'), /手順を教えて/);
    assert.deepEqual(over.seen, {});
    const exact = await lookup(19);
    assert.equal(exact.code, 0);
    assert.ok(exact.report.includes('IDの無い' + name + 'の行 1件'));
    assert.match(exact.output, /^未登録2件　候補1件/);
    assert.match(section(exact.report, '候補'), /架空の図案を作って.*IDなし/);
    assert.match(section(exact.report, '未登録'), /表を直して\n.*資料を探して/);
    assert.doesNotMatch(exact.report, /手順を教えて|undefined/);
  });

  test(name + 'の不正行を重複なく数え、読めない本文で登録を確定しない', async t => {
    const { run } = fixture(t, [{ ...msg('a', '見本を調べて'), ticketId: 'bad' }]);
    const rows = [null, { task: null }, { id: 'bad', task: 42 }, ...validRows(57)];
    const lookup = () => run({ [source]: async () => rows });
    const exact = await lookup();
    assert.equal(exact.code, 0);
    assert.match(section(exact.report, '未登録'), /見本を調べて/);
    rows.pop();
    assert.equal((await lookup()).code, 2);
  });

  test(source + ' だけ失敗しても他方を照合し、未確認を既出にせず復旧後に拾う', async t => {
    const { run } = fixture(t, [msg('a'), msg('b', '今日の分をお願い')]);
    const other = async () => [{ id: 'mock', task: '確認して', channel: 'beeper', chatId: 'one', messageId: 'a' }];
    const result = await run({ ledger: other, tickets: other, [source]: failed });
    assert.equal(result.code, 2);
    assert.match(result.report, source === 'ledger' ? /依頼台帳　未確認/ : /受付票　未確認/);
    assert.match(result.report, /照合未確認\n- .*今日の分をお願い/);
    assert.doesNotMatch(result.report + result.output, /未登録0件|確認して/);
    assert.deepEqual(result.seen, {});
    assert.match((await run({ ledger: other })).output, /未登録1件/);
  });
}

test('本当に空の正本と取得失敗時のローカル退避を区別し、読み取りだけを使う', async t => {
  const { dir, run } = fixture(t, [msg('a')]);
  const old = process.env.FOLLOWUP_LEDGER_HOME;
  process.env.FOLLOWUP_LEDGER_HOME = dir;
  t.after(() => { if (old === undefined) delete process.env.FOLLOWUP_LEDGER_HOME; else process.env.FOLLOWUP_LEDGER_HOME = old; });
  const file = join(dir, 'ledger.json');
  const saved = JSON.stringify({ items: [{ id: 'local', _pendingSheet: true, task: '確認して' }] });
  fs.writeFileSync(file, saved);
  const ledger = get => () => readLedger({ config: { spreadsheetId: 'mock' }, sheets: { get } });
  assert.equal((await run({ ledger: ledger(failed) })).code, 2);
  const result = await run({ ledger: ledger(async () => []) });
  assert.equal(result.code, 0);
  assert.match(result.output, /^未登録1件　候補0件/);
  assert.equal(fs.readFileSync(file, 'utf8'), saved);
});

test('シートの空行を除いた全行で判定し、少数のID空欄と壊れた行があっても続ける', async t => {
  const { run, dir } = fixture(t, [msg('a', '図案を確認して')]);
  const old = process.env.FOLLOWUP_LEDGER_HOME;
  process.env.FOLLOWUP_LEDGER_HOME = dir;
  t.after(() => { if (old === undefined) delete process.env.FOLLOWUP_LEDGER_HOME; else process.env.FOLLOWUP_LEDGER_HOME = old; });
  const rows = [[], null, ['', '', '', '', '', '図案を確認して'], ...validRows(38).map(r => [r.id, '', '', '', '', r.task])];
  const ledger = () => readLedger({ config: { spreadsheetId: 'mock' }, sheets: { get: async () => rows } });
  const exact = await run({ ledger });
  assert.equal(exact.code, 0);
  assert.match(exact.report, /IDの無い台帳の行 1件/);
  assert.match(section(exact.report, '候補'), /図案を確認して/);
  rows.pop();
  assert.equal((await run({ ledger })).code, 2);
});

test('Beeper 全体・片方・対象不明・不正応答。残りの情報源の点検は続く', async t => {
  const { run, api } = fixture(t);
  let reads = 0;
  const read = async () => { reads++; return []; };
  const down = await run({ api: { getAccounts: failed, listChats: failed }, ledger: read, tickets: read });
  assert.equal(reads, 2);
  assert.equal(down.code, 2);
  assert.doesNotMatch(down.output + down.report, /未登録0件/);
  assert.match(down.report, /Beeper チャット一覧　未確認/);
  api.listMessages = async id => id === 'one' ? failed() : page([msg('ok')]);
  const partial = await run();
  assert.equal(partial.code, 2);
  assert.match(partial.output, /未登録1件/);
  assert.match(partial.report, /Grok Bot.*確認して/);
  assert.match(partial.report, /Muse の発言　未確認/);
  api.listChats = async () => page([]);
  assert.equal((await run()).code, 2);
  api.listChats = async () => ({});
  assert.equal((await run()).code, 2);
});

test('state が壊れたら読取開始前に停止し、既存の両ファイルを保持', async t => {
  const { run, state, latest, folder } = fixture(t);
  fs.mkdirSync(folder);
  fs.writeFileSync(latest, '前回の報告');
  let reads = 0;
  for (const raw of ['{', 'null', '{}', '{"version":1,"seen":[]}', '{"version":1,"seen":{"bad":42}}',
    '{"version":1,"seen":{},"pending":null}', '{"version":1,"seen":{},"pending":{"bad":[]}}']) {
    fs.writeFileSync(state, raw);
    await assert.rejects(run({ ledger: () => { reads++; return []; } }));
    assert.equal(fs.readFileSync(state, 'utf8'), raw);
    assert.equal(fs.readFileSync(latest, 'utf8'), '前回の報告');
  }
  assert.equal(reads, 0);
});

test('定期点検の正本と実行ファイル', () => {
  const config = JSON.parse(fs.readFileSync(new URL('../config/fuwa-canonical-audit.json', import.meta.url)));
  assert.equal(config.canonicalSource, 'RULES-MASTER.md');
  assert.equal(config.checks.find(c => c.id === 'unregistered-requests').script, 'tools/unregistered-requests.mjs');
});

function section(report, title) {
  return report.split('## ' + title + '\n')[1].split('\n## ')[0].trim();
}

test('台帳は全体・通信とも180秒。時間切れや不正な行を空の成功にしない', async t => {
  const { run, dir } = fixture(t);
  const old = process.env.FOLLOWUP_LEDGER_HOME;
  process.env.FOLLOWUP_LEDGER_HOME = dir;
  t.after(() => { if (old === undefined) delete process.env.FOLLOWUP_LEDGER_HOME; else process.env.FOLLOWUP_LEDGER_HOME = old; });
  const timeout = t.mock.method(AbortSignal, 'timeout');
  const config = { spreadsheetId: 'mock' };
  let clientOptions;
  assert.deepEqual(await readLedger({ config, createClient(options) {
    clientOptions = options;
    return { get: async () => [] };
  } }), []);
  assert.equal(clientOptions.timeoutMs, 180_000);
  assert.ok(timeout.mock.calls.some(c => c.arguments[0] === 180_000 && c.result === clientOptions.signal));
  for (const [get, expected] of [
    [async () => { throw new DOMException('秘密のエラー本文', 'TimeoutError'); }, '時間切れ'],
    [async () => { throw Error('Sheets GET HTTP 403 秘密のエラー本文'); }, '拒否'],
    [async () => [null], '形式不正'], [failed, '通信'],
  ]) {
    const result = await run({ ledger: () => readLedger({ config, sheets: { get } }) });
    assert.equal(result.code, 2);
    assert.equal(section(result.report, '取得できなかった情報源'), '- 依頼台帳　未確認（' + expected + '）');
  }
});

test('分割設定で作業役の鍵を優先し、空ならランナーの鍵。失敗の分類以外は残さない', async t => {
  const { run, dir, state } = fixture(t);
  const config = join(dir, '.claude');
  fs.mkdirSync(config);
  const runner = join(config, 'telegram-desk-runner.env'), worker = join(config, 'telegram-desk.env');
  fs.writeFileSync(runner, 'WORKER_URL=https://desk.invalid/api/worker\nRUNNER_SECRET=example-runner\n');
  fs.writeFileSync(worker, 'WORKER_SECRET=example-worker\n');
  const tickets = () => readTickets({ home: dir });
  let respond = () => Response.json({ rows: [], hasMore: false });
  const auth = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    auth.push(options.headers.authorization);
    return respond();
  });
  assert.deepEqual(await tickets(), []);
  fs.writeFileSync(worker, 'WORKER_SECRET=\n');
  assert.deepEqual(await tickets(), []);
  assert.deepEqual(auth, ['Bearer example-worker', 'Bearer example-runner']);
  fs.writeFileSync(worker, 'WORKER_SECRET=example-worker\n');
  const detail = 'https://desk.invalid/ example-worker example-runner 秘密のエラー本文';
  for (const [reply, expected] of [
    [() => new Response(detail, { status: 403 }), '拒否'],
    [() => new Response(detail, { status: 503 }), '通信'],
    [() => new Response(detail), '形式不正'],
    [() => Response.json({ rows: [] }), '形式不正'],
    [() => { throw new DOMException(detail, 'TimeoutError'); }, '時間切れ'],
    [() => { throw Error(detail); }, '通信'],
  ]) {
    respond = reply;
    const before = auth.length;
    const result = await run({ tickets });
    assert.equal(auth.length, before + 1);
    assert.equal(result.code, 2);
    assert.equal(section(result.report, '取得できなかった情報源'), '- 受付票　未確認（' + expected + '）');
    assert.doesNotMatch(result.report + result.output + fs.readFileSync(state, 'utf8'), /desk\.invalid|example-worker|example-runner|秘密のエラー本文/);
  }
  fs.writeFileSync(runner, 'WORKER_URL=https://[desk.invalid/api/worker\n');
  await assert.rejects(tickets(), { message: '形式不正' });
});

test('HTML を判定前に取り除き、改行・リンクの文字・本文照合を保つ', async t => {
  const { run, state } = fixture(t, [
    msg('a', '<p>背景です<br/>電気代を<a title="a > b" href="https://link.invalid/">調べて</a></p><p>以上</p>'),
    msg('b', '<p><a href="https://link.invalid/">見本</a>を作って</p>'),
    msg('c', '<p>挨拶</p><a href="調べて">こんにちは</a>'),
    msg('d', '<p>&gt; 確認して</p>'),
    msg('e', '<p>【自動通知】</p>調べて'),
  ]);
  const result = await run({ ledger: async () => [{ id: 'mock', task: '<p>見本を作って</p>' }] });
  assert.match(result.output, /^未登録1件　候補1件/);
  assert.match(section(result.report, '未登録'), /背景です 電気代を調べて 以上/);
  assert.match(section(result.report, '候補'), /見本を作って/);
  assert.doesNotMatch(result.report + fs.readFileSync(state, 'utf8'), /href|link\.invalid|<p>|<br|title=|こんにちは/);
});

const rules = '作業前に https://rules.invalid/guide.md（作業の決まり）を読み、該当するルールに従ってください。';
test('決まりを読む前置き・後置きを分類・本文照合・表示から除き、具体的な作業は残す', async t => {
  const task = '作業前に https://sample.invalid/manual（仕様書）を読み、該当箇所を直してください。';
  const { run, state } = fixture(t, [
    msg('a', rules), msg('b', rules + 'こんにちは'), msg('c', rules + '絵を描いてください。' + rules),
    msg('d', '地図を作って\n' + rules), msg('e', '<p>' + rules + '</p>進めて'), msg('f', task),
    msg('g', '作業前に https://rules.invalid/ を読み、該当項目を守ってください'),
  ], [msg('h', rules + '【試作】確認して')]);
  assert.equal(isRequest(rules), false);
  assert.equal(isRequest(task), true);
  assert.equal(isRequest(task.replace('直して', '確認して')), true);
  assert.equal(isRequest(rules.slice(0, -1) + ' 別の案を作って'), true);
  assert.equal(isRequest(rules.replace('に従ってください', 'を直してください')), true);
  assert.equal(isRequest(rules.replace('に従ってください', 'に従い、一覧を作ってください')), true);
  const result = await run({ ledger: async () => [{ id: 'sample', task: '絵を描いてください。' }] });
  assert.match(result.output, /^未登録2件　候補1件/);
  assert.match(section(result.report, '候補'), /絵を描いてください。/);
  assert.match(section(result.report, '未登録'), /地図を作って\n.*該当箇所を直してください/);
  assert.equal(section(result.report, '続きの指示'), '1件');
  assert.match(section(result.report, 'AIからの取り次ぎ'), /【試作】確認して/);
  assert.doesNotMatch(result.report + fs.readFileSync(state, 'utf8'), /rules\.invalid|該当するルール|該当項目|こんにちは/);
});

test('Grok Bot 宛ての取り次ぎと口語の本人依頼を分け、Muse 宛ての見出しは残す', async t => {
  const heading = '【試作の相談】別の色を調べて';
  const relays = [heading, 'グロボへ依頼です。見本を作ってください', 'グロボへ確認のお願いです。\n図を見てください',
    'グロボさん、案の承認が出ました。作業を進めて', 'AI廃人部の取り込み（2030-02-28、ふわ）\n例を確認して',
    '正本 https://sample.invalid/guide\n直近の変更点を１行で答えてください。以上です。', '018 です。図案を直して'];
  const own = ['グロボさん、これ調べて', 'グロボへ依頼した件を見て', '承認が出たら教えて', '018の件を確認して',
    '【試作】という見出しを直して', 'AI廃人部の取り込みを調べて', '正本の場所を教えて'];
  const { run } = fixture(t, [msg('a', heading)], [...relays, ...own, '【応募通知】履歴書を確認してください'].map((text, i) => msg(i, text)));
  for (const text of relays) assert.equal(isRequest(text, 'Grok Bot'), false, text);
  for (const text of own) assert.equal(isRequest(text, 'Grok Bot'), true, text);
  assert.equal(isRequest(heading, 'Muse'), true);
  const result = await run();
  const direct = section(result.report, '未登録');
  assert.match(direct, /Muse .*【試作の相談】/);
  assert.doesNotMatch(direct, /Grok Bot .*【試作の相談】/);
  for (const text of own) assert.ok(direct.includes(text), text);
  assert.equal(section(result.report, 'AIからの取り次ぎ').split('\n').length, relays.length);
  assert.equal(Object.keys(result.seen).length, own.length + 1);
  assert.doesNotMatch(result.report, /応募通知/);
});

test('期間外の旧記録も定型文を除き、保存された宛先で取り次ぎを判定する', async t => {
  const { run, state } = fixture(t, [msg('a', '図案を確認して'), msg('b', '色を調べて')], [msg('c', '図案を確認して')]);
  const { seen } = await run();
  for (const key of Object.keys(seen)) {
    seen[key] = seen[key].replace('図案を確認して', rules + '【相談】図案を確認して').replace('色を調べて', rules);
  }
  fs.writeFileSync(state, JSON.stringify({ version: 1, seen }));
  const result = await run({ now: now + 72 * 3600_000 });
  assert.match(section(result.report, '前回から残っている未登録'), /Muse .*【相談】図案を確認して/);
  assert.doesNotMatch(result.report, /rules\.invalid|Grok Bot/);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(state)).pending).length, 1);
});

test('旧記録の末尾が切れていて依頼か再判定できない場合は残件を保つ', async t => {
  const { run, state } = fixture(t, [msg('a', '色を調べて')]);
  const { seen } = await run();
  const [key] = Object.keys(seen);
  seen[key] = seen[key].replace('色を調べて', rules.padEnd(160, '例'));
  fs.writeFileSync(state, JSON.stringify({ version: 1, seen }));
  const result = await run({ now: now + 72 * 3600_000 });
  assert.match(section(result.report, '前回から残っている未登録'), /Muse .*例/);
  assert.doesNotMatch(result.report, /rules\.invalid/);
});

test('続きは件数だけ。対象のある短文や同じ文中の別件は本人の依頼に残す', async t => {
  const replies = ['送って', '進めて。', 'この文面で送って', '２は承認して', '1は全部AI側でやって', '<p>それで進めてください</p>'];
  const own = ['電気代を調べて', '資料を送って', '試作を進めて', '2月の注文は承認して', '進めて。次の図を作って'];
  const { run, state } = fixture(t, [...replies, ...own].map((text, i) => msg(i, text)));
  for (const text of replies) assert.equal(isRequest(text), false, text);
  for (const text of own) assert.equal(isRequest(text), true, text);
  const result = await run();
  assert.equal(section(result.report, '続きの指示'), replies.length + '件');
  assert.equal(Object.keys(result.seen).length, own.length);
  for (const text of own) assert.ok(section(result.report, '未登録').includes(text));
  assert.doesNotMatch(result.report + fs.readFileSync(state, 'utf8'), /この文面|2は承認|全部AI側|それで/);
});

test('AI の定型と本人の言及を区別する。相手側の取り次ぎは集計しない', async t => {
  const relays = ['【ふわからの連絡】資料を確認して', '【依頼：架空の点検】一覧を作って', 'ふわからの依頼です。見本を作って',
    'AI廃人部の取り込み\n見本を確認してください', '正本 サンプルを１行で答えてください', '<p>【Claudeからの依頼】</p>進めて',
    '【AI廃人部の取り込み】確認して'];
  const own = ['ふわからの依頼を探して', 'AI廃人部の取り込みを調べて', 'Claudeの回答を見て', '正本の場所を教えて',
    '「【依頼：見本】」という見出しを直して', 'ふわに資料を送って', '【ふわからの連絡】という見出しを直して',
    '【依頼：見本】の文面を調べて', '正本の保存先を1行で答えてください'];
  const { run } = fixture(t, [...relays, ...own].map((text, i) => msg(i, text)),
    [{ ...msg('other', '【ふわからの連絡】返信して'), isSender: false }]);
  const result = await run();
  for (const text of relays) assert.equal(isRequest(text), false, text);
  for (const text of own) assert.equal(isRequest(text), true, text);
  assert.equal(section(result.report, 'AIからの取り次ぎ').split('\n').length, relays.length);
  assert.equal(section(result.report, '未登録').split('\n').length, own.length);
  assert.equal(Object.keys(result.seen).length, own.length);
  assert.doesNotMatch(result.report, /返信して/);
});

test('期間外の残件も再照合し、台帳・受付への後日登録と一時障害を区別する', async t => {
  const { run, state } = fixture(t, [msg('sample-first', '電気代を調べて'), msg('sample-second', '図表を作って'),
    { ...msg('sample-third', '予定を確認して'), receiptId: 'sample-receipt' }]);
  const first = await run();
  assert.match(first.output, /^未登録3件/);
  assert.doesNotMatch(fs.readFileSync(state, 'utf8'), /sample-/);
  const later = { now: now + 72 * 3600_000 };
  const carry = await run(later);
  assert.match(carry.output, /^未登録0件/);
  assert.equal(section(carry.report, '前回から残っている未登録').split('\n').length, 3);
  const ledger = async () => [{ id: 'mock', task: '別の文', channel: 'beeper', chatId: 'one', messageId: 'sample-first' }];
  const partial = await run({ ...later, ledger, tickets: failed });
  assert.equal(partial.code, 2);
  assert.doesNotMatch(partial.report, /電気代/);
  assert.match(section(partial.report, '照合未確認'), /図表を作って/);
  assert.doesNotMatch(section(partial.report, '前回から残っている未登録'), /図表|予定/);
  const restored = await run({ ...later, ledger });
  assert.equal(section(restored.report, '前回から残っている未登録').split('\n').length, 2);
  const tickets = async () => [
    { id: 'sample-receipt', task: '別の文' },
    { id: 'mock', task: '別の文', requestSource: { service: 'Muse', chatID: 'one', messageID: 'sample-second' } },
  ];
  const done = await run({ ...later, ledger, tickets });
  assert.equal(section(done.report, '前回から残っている未登録'), 'なし');
  assert.doesNotMatch(done.report, /電気代|図表|予定/);
  assert.deepEqual(JSON.parse(fs.readFileSync(state)).pending, {});
  assert.deepEqual(done.seen, first.seen);
});

test('旧 state も発言ハッシュで再照合し、本文だけの一致は候補にとどめる', async t => {
  const { run, state } = fixture(t, [msg('old', '予算を確認して')]);
  const { seen } = await run();
  fs.writeFileSync(state, JSON.stringify({ version: 1, seen }));
  const later = { now: now + 72 * 3600_000 };
  const similar = await run({ ...later, ledger: async () => [{ id: 'mock', task: '予算を確認して' }] });
  assert.match(section(similar.report, '候補'), /予算を確認して/);
  assert.equal(section(similar.report, '前回から残っている未登録'), 'なし');
  assert.match(section((await run(later)).report, '前回から残っている未登録'), /予算を確認して/);
  const registered = await run({ ...later, tickets: async () => [
    { id: 'mock', task: '別の文', service: 'beeper', chatId: 'one', messageId: 'old' },
  ] });
  assert.doesNotMatch(registered.report, /予算を確認して/);
});

test('旧 state の期間外の発言も、登録元のネットワーク名が一致した場合だけ外す', async t => {
  const { run, state } = fixture(t, [msg('older', '図面を確認して')]);
  const { seen } = await run();
  fs.writeFileSync(state, JSON.stringify({ version: 1, seen }));
  const later = now + 72 * 3600_000;
  const lookup = service => run({ now: later, tickets: async () => [
    { id: 'mock', task: '別の文', requestSource: { service, chatId: 'one', messageId: 'older' } },
  ] });
  assert.match(section((await lookup('Grok Bot')).report, '前回から残っている未登録'), /図面を確認して/);
  assert.doesNotMatch((await lookup('Muse')).report, /図面を確認して/);
});
