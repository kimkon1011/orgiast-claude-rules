import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main } from './reality-ledger.mjs';
import { summaryLine, planPush } from './lib/reality-ledger-core.mjs';
import { readMobilePushQueue } from './lib/mobile-push-queue.mjs';
import { knownIds } from './order-append.mjs';

const now = Date.parse('2027-01-02T21:00:00+09:00');
const iso = minutesAgo => new Date(now - minutesAgo * 60000).toISOString();
function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const reports = path.join(home, 'gb-reports');
  const dir = path.join(reports, 'reality-ledger');
  const deps = { home, reports, now, seat: '011', env: {}, run: async () => ({ stdout: '期限 2027-01-04\n' }),
    fetchImpl: async () => new Response('<p>トップページ</p>') };
  async function call(argv, expected = 0) {
    const lines = [];
    const code = await main(argv, { ...deps, out: line => lines.push(line) });
    assert.equal(code, expected, lines.join('\n'));
    return argv[0] === 'warn' || argv[0] === 'summary-line' ? lines[0] : JSON.parse(lines[0]);
  }
  const next = { '再ログイン': 'グロボに再ログインを依頼し期限を再測定', 'ダッシュボード': 'トップページにAI使用量を表示し読み戻す',
    '前田建設': '銀行アプリで24,200円の着金を照合' };
  const warn = (more = [], title = '再ログイン', owner = '011', kind = 'command',
    probe = 'auth status', done = '期限 2027-01-31') => call(['warn', '--title', title, '--owner', owner,
    '--probe-kind', kind, '--probe', probe, '--done', done, '--next', next[title] ?? '状態を再確認', ...more]);
  const manual = (more = []) => warn(more, '前田建設', '011', 'manual-evidence', '着金', '24,200円');
  const file = ref => path.join(dir, ref.slice(3) + '.json');
  const read = ref => JSON.parse(fs.readFileSync(file(ref), 'utf8'));
  const tick = (more = [], code = 0) => call(['tick', '--now', iso(0), ...more], code);
  const request = (status = 'stopped') => {
    const root = path.join(reports, 'grobo-requests');
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, 'gr1.json'), JSON.stringify({ id: 'gr1', status }));
  };
  return { home, reports, deps, call, warn, manual, file, read, tick, request };
}
const readyArgs = ['--human-step', '--grobo-request', 'gr1', '--place', '銀行アプリ', '--step', '入出金を開く',
  '--step', '着金を照合', '--prepared-at', iso(10), '--verify-probe', '入金明細の受付番号'];

test('①同じ title+owner は更新。自席だけを測り、別席は独立', async t => {
  const { warn, read, tick, call } = fixture(t);
  const id = await warn();
  assert.match(id, /^RL-[0-9a-f]+$/);
  assert.equal(await warn(), id);
  const other = await warn([], '再ログイン', '000');
  assert.notEqual(other, id);
  assert.equal(read(id).warnCount, 2);
  assert.deepEqual((await tick()).map(r => r.id), [id]);
  assert.equal((await call(['list', '--open', '--json'])).length, 2);
});

test('②基準値→差分なし2回で別席へ。指示は読み戻せて重複しない', async t => {
  const { warn, tick, reports, read } = fixture(t);
  const id = await warn();
  const [initial] = await tick();
  assert.equal(initial.baseline, true);
  assert.equal(initial.order, undefined);
  assert.equal(fs.existsSync(path.join(reports, 'order-011.md')), false);
  const [first] = await tick();
  assert.equal(first.stage, 'owner');
  assert.ok(first.order.body.includes(id));
  const [second] = await tick();
  assert.equal(second.stage, 'other-seat');
  assert.match(second.order.body, /-to014-r1/);
  assert.equal((await tick())[0].existingOrder, second.order.id);
  for (const seat of ['011', '014']) {
    assert.equal(knownIds(fs.readFileSync(path.join(reports, 'order-' + seat + '.md'), 'utf8')).length, 1);
  }
  assert.equal(read(id).routesTried.length, 2);
});

test('③再ログインの再試験。期限7日未満、差分なし2回で grobo-request、dry-run は無変更', async t => {
  const { warn, tick, read, deps } = fixture(t);
  const id = await warn(['--deadline', '2027-01-04']);
  deps.run = async (file, args, opts) => {
    assert.equal(file, 'auth');
    assert.deepEqual(args, ['status']);
    assert.equal(opts.timeout, 60000);
    assert.equal(opts.shell, false);
    return { stdout: '期限 2027-01-04' };
  };
  await tick();
  assert.equal((await tick())[0].stage, 'other-seat');
  const before = read(id);
  const [result] = await tick(['--dry-run']);
  assert.equal(result.unchanged, 2);
  assert.equal(result.stage, 'grobo-request');
  assert.match(result.next, /再ログイン/);
  assert.deepEqual(read(id), before);
  t.diagnostic(JSON.stringify(result));
  await tick();
  assert.equal((await tick())[0].stage, 'grobo-request'); // no stopped request
  assert.equal((await tick())[0].readiness.ready, false);
});

test('ダッシュボードの再試験。未表示かつ000のポーラー停止で別席へ、認証値とHTMLは保存しない', async t => {
  const { warn, tick, reports, read, deps } = fixture(t);
  deps.seat = '000';
  deps.env.AUTH_COOKIE = 'sensitive-fixture';
  deps.fetchImpl = async (url, opts) => {
    assert.equal(opts.headers.Cookie, deps.env.AUTH_COOKIE);
    assert.equal(opts.redirect, 'error');
    return new Response('<p>非公開のテスト用本文</p>');
  };
  const id = await warn(['--auth-env', 'AUTH_COOKIE'], 'ダッシュボード', '000', 'url-contains',
    'https://example.test/|AI使用量', 'true');
  const poll = path.join(reports, 'latest-order-poll-000.md');
  fs.writeFileSync(poll, '');
  fs.utimesSync(poll, new Date(iso(60)), new Date(iso(60)));
  const [result] = await tick(['--owner', '000', '--dry-run']);
  assert.equal(result.value, false);
  assert.equal(result.stage, 'other-seat');
  assert.equal(result.target, '011');
  assert.match(result.order.body, /AI使用量を表示/);
  assert.equal(fs.existsSync(path.join(reports, 'order-011.md')), false);
  t.diagnostic(JSON.stringify(result));
  await tick();
  assert.doesNotMatch(JSON.stringify([read(id), result]), /sensitive-fixture|非公開のテスト用本文/);
  deps.fetchImpl = async () => new Response('AI使用量');
  assert.equal((await tick())[0].stage, 'closed');
});

test('④⑤前田建設の再試験。グロボの停止記録と5条件、30分境界、40分前は不合格', async t => {
  const { manual, tick, request, call } = fixture(t);
  const id = await manual(['--human-step']);
  assert.equal((await call(['ready-check', id], 1)).missing.length, 5);
  await manual(readyArgs);
  for (const status of ['sent', 'relayed', 'replied', 'done']) {
    request(status);
    assert.equal((await call(['push', id, '--dry-run'], 1)).ready, false);
  }
  request();
  assert.equal((await call(['ready-check', id])).ready, true);
  const [result] = await tick(['--dry-run']);
  assert.equal(result.stage, 'human-push');
  assert.match(result.next, /24,200円/);
  t.diagnostic(JSON.stringify(result));
  await manual(['--prepared-at', iso(30)]);
  assert.equal((await call(['ready-check', id])).ready, true);
  await manual(['--prepared-at', iso(40)]);
  const stale = await call(['ready-check', id], 1);
  t.diagnostic(JSON.stringify(stale));
  assert.deepEqual(stale.missing, ['preparedAt (30分以内)']);
  assert.equal((await tick(['--dry-run']))[0].stage, 'grobo-request');
  await manual(['--prepared-at', iso(-1), ...['1','2','3','4'].flatMap(s => ['--step', s])]);
  assert.equal((await call(['ready-check', id], 1)).missing.length, 2);
});

test('⑥一時HOMEでキュー1回、残りは別文の依頼案のみ。dry-run はキュー・台帳とも無変更', async t => {
  const { manual, request, read, home, call } = fixture(t);
  const id = await manual(readyArgs);
  request();
  const preview = await call(['push', id, '--dry-run']);
  assert.equal(readMobilePushQueue(home).length, 0);
  assert.deepEqual(read(id).pushes, []);
  assert.ok(planPush({ ...read(id), pushes: [{ bodyHash: preview.bodyHash }] }).skipped);
  const results = [];
  for (let i = 0; i < 3; i++) results.push(await call(['push', id]));
  assert.deepEqual(results.map(r => r.method), ['mobile-push', 'chat-via-fuwa', 'calendar-15min']);
  assert.deepEqual(results.map(r => r.status), ['queued', 'draft', 'draft']);
  assert.equal(new Set(results.map(r => r.bodyHash)).size, 3);
  assert.ok((await call(['push', id])).skipped);
  assert.equal(readMobilePushQueue(home).length, 1);
  assert.equal(read(id).pushes.length, 3);
});

test('⑨報告では閉じず、実測値で閉じる。manual-evidence は証拠必須', async t => {
  const { warn, tick, deps, read, call, manual } = fixture(t);
  const id = await warn();
  deps.run = async () => ({ stdout: '報告した' });
  await tick();
  assert.equal(read(id).status, 'open');
  await assert.rejects(call(['close', id, '--evidence', '報告した']));
  deps.run = async () => ({ stdout: '期限 2027-01-31' });
  await tick();
  assert.equal(read(id).status, 'closed');
  assert.equal(read(id).value, '期限 2027-01-31');
  const m = await manual();
  await assert.rejects(call(['close', m, '--evidence', '報告しました']));
  await call(['close', m, '--evidence', '入金明細 24,200円 受付番号A1']);
  assert.equal(read(m).status, 'closed');
  assert.deepEqual(await call(['list', '--open', '--json']), []);
});

test('file-regex は gb-reports 内だけ。失敗で偽の変化・完了を作らず他の行を測る', async t => {
  const { warn, tick, reports, read, deps } = fixture(t);
  const file = await warn([], '受付', '011', 'file-regex', 'receipt.txt|受付番号\\d+', 'true');
  const id = await warn();
  deps.run = async () => ({ stdout: 'Cookie: private-cookie' });
  await tick([], 1);
  assert.equal(read(file).value, false);
  fs.writeFileSync(path.join(reports, 'receipt.txt'), '受付番号123');
  await tick([], 1);
  assert.equal(read(file).status, 'closed');
  assert.doesNotMatch(JSON.stringify(read(id)), /private-cookie/);
  assert.equal(read(id).value, undefined);
  await warn([], '外部', '011', 'file-regex', '../file|test', 'true');
  assert.equal((await tick([], 1)).filter(r => r.stage === 'error').length, 2);
});

test('共有ファイル改変によるコマンド差し替えとURL内の秘密を拒否', async t => {
  const { warn, tick, read, file, deps } = fixture(t);
  const id = await warn();
  const row = read(id);
  row.probe.argv = ['unexpected'];
  fs.writeFileSync(file(id), JSON.stringify(row));
  let invoked = false;
  deps.run = async () => { invoked = true; };
  await tick(['--dry-run'], 1);
  assert.equal(invoked, false);
  await assert.rejects(warn([], 'URL', '011', 'url-contains', 'https://example.test/?token=private|ok', 'true'));
  await assert.rejects(warn([], 'URL', '011', 'url-contains', 'https://example.test/?%74oken=private|ok', 'true'));
  await assert.rejects(warn([], 'argv', '011', 'command', '["cmd","--token","private"]'));
  await assert.rejects(warn([], 'argv', '011', 'command', 'cmd', 'contains:'));
  await assert.rejects(warn([], 'argv', '011', 'command', 'cmd', 'regex:['));
});

test('期限ちょうど7日では通常の段。途中の実測変化で連続回数を戻す', async t => {
  const { warn, tick, deps, read } = fixture(t);
  const id = await warn(['--deadline', iso(-7 * 24 * 60)]);
  await tick();
  assert.equal((await tick())[0].stage, 'owner');
  deps.run = async () => ({ stdout: '期限 2027-01-15' });
  const [progress] = await tick();
  assert.equal(progress.stage, 'progress');
  assert.equal(progress.unchanged, 0);
  assert.equal((await tick())[0].stage, 'owner');
  assert.equal(read(id).routesTried.length, 2);
});

test('本人への準備は別の物差しへ引き継がず、閉じた件を再登録しても過去の証拠で閉じない', async t => {
  const { manual, warn, request, call, tick, read } = fixture(t);
  const id = await manual(readyArgs);
  request();
  await call(['close', id, '--evidence', '着金明細 24,200円']);
  await manual();
  assert.equal((await call(['ready-check', id], 1)).missing.length, 5);
  assert.equal((await tick())[0].stage, 'baseline');
  await manual(readyArgs);
  await warn([], '前田建設', '011', 'file-regex', 'receipt.txt|受付番号', 'true');
  assert.equal(read(id).humanStep, undefined);
  assert.equal((await call(['ready-check', id], 1)).missing.length, 5);
});

test('日次の指摘・実測と警告だけを件別に集計。金さん待ちの未取得と0件を区別', async t => {
  const { call, warn, manual, deps, tick, read } = fixture(t);
  const id = await warn(['--prompted']);
  await manual();
  await tick();
  deps.run = async () => ({ stdout: '期限 2027-01-31' });
  await tick();
  deps.awaiting = async () => [{ waitingSince: iso(3) }, { waitingSince: iso(70) }];
  const line = await call(['summary-line']);
  assert.match(line, /動いた 1件／警告だけ 1件／指摘で初めて動いた 1件／金さん待ちの総量 2件/);
  assert.ok(line.includes(iso(70)));
  assert.match(summaryLine([], null, now), /総量 未取得/);
  assert.match(summaryLine([read(id)], [], now + 86400000), /動いた 0件.*総量 0件/);
});

test('実CLIとexecFile。シェルを介さず引数を渡し、ready-check は不足を exit 1 で返す', t => {
  const { home, reports } = fixture(t);
  const cli = fileURLToPath(new URL('./reality-ledger.mjs', import.meta.url));
  const run = args => spawnSync(process.execPath, [cli, ...args, '--reports-dir', reports], {
    encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home }, windowsHide: true,
  });
  const result = run(['warn', '--title', 'exec', '--owner', '011', '--probe-kind', 'command',
    '--probe', JSON.stringify([process.execPath, '-p', '6 * 7']), '--done', '42', '--next', '再測定']);
  assert.equal(result.status, 0, result.stderr);
  const check = run(['ready-check', result.stdout.trim()]);
  assert.equal(check.status, 1);
  assert.equal(JSON.parse(check.stdout).missing.length, 5);
  const tick = run(['tick', '--owner', '011', '--dry-run']);
  assert.equal(tick.status, 0, tick.stderr);
  assert.equal(JSON.parse(tick.stdout)[0].stage, 'closed');
});
