import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from './claude-auth-sweep.mjs';

const now = Date.parse('2027-01-02T00:00:00Z');
const after = hours => now + hours * 3600000;
const status = hours => ({ status: 0, stdout: JSON.stringify({ loggedIn: true, loginExpiresAt: after(hours) }) });

function fixture(t, results) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const checked = [], renewed = [], sent = [], output = [];
  const deps = {
    home, now: () => now, print: text => output.push(text),
    launch(file, args, { env }) {
      checked.push([file, args, env.CLAUDE_CONFIG_DIR]);
      return results.shift();
    },
    async renewLogin({ env }) {
      renewed.push(env.CLAUDE_CONFIG_DIR);
      return { state: 'needs-login', detail: '非公開の出力' };
    },
    async send(args) {
      sent.push({ args, body: fs.readFileSync(args[4], 'utf8') });
      return { id: 'request-1', status: 'relayed', reply: '非公開の出力' };
    },
  };
  return { deps, home, checked, renewed, sent, output };
}

test('ふわVM全4件：200hはそのまま、100hと境界120hは更新し、依頼は送らない', async t => {
  const f = fixture(t, [status(200), status(100), status(120), status(121)]);
  const result = await main(['--json'], f.deps);
  assert.deepEqual(result.rows.map(r => r.label), ['kim', 'seisaku-team', 'cr', 'staff']);
  const dirs = ['.claude', '.claude-seisaku', '.claude-cr', '.claude-社員'].map(d => path.join(f.home, d));
  assert.deepEqual(f.checked, dirs.map(dir => ['claude', ['auth', 'status', '--json'], dir]));
  assert.deepEqual(f.renewed, dirs.slice(1, 3));
  assert.deepEqual(result.rows.map(r => r.state), ['期限内', '依頼文作成', '依頼文作成', '期限内']);
  assert.match(result.rows[1].body, /グロボ|承認ボタン/);
  assert.equal(f.sent.length, 0);
  assert.deepEqual(JSON.parse(f.output[0]), result);
  const report = fs.readFileSync(path.join(f.home, 'gb-reports/latest-claude-auth-sweep.md'), 'utf8');
  assert.match(report, /seisaku-team.*SR-006.*依頼文作成/);
  assert.doesNotMatch(report + f.output[0], /非公開の出力|https?:/);
});

test('取得失敗を明示し、後続の正常なアカウントも確認する', async t => {
  const f = fixture(t, [{ status: 2, stdout: '非公開の出力' }, { status: 0, stdout: '{' },
    { status: 0, stdout: '{"loggedIn":true}' }, status(200)]);
  const result = await main(['--dispatch'], f.deps);
  assert.equal(result.failed, 3);
  assert.deepEqual(result.rows.map(r => r.state), ['取得失敗', '取得失敗', '取得失敗', '期限内']);
  assert.match(f.output[0], /取得失敗/);
  assert.doesNotMatch(f.output[0], /非公開の出力/);
  assert.deepEqual(f.renewed, []);
  assert.deepEqual(f.sent, []);
});

test('--accounts・--hours・--out と明示的な --dispatch。中継を完了扱いにしない', async t => {
  const f = fixture(t, [status(140)]);
  const file = path.join(f.home, 'accounts.json');
  fs.writeFileSync(file, JSON.stringify({ accounts: [
    { label: 'test', configDir: '~/test', host: 'fuwa-vm', owner: 'ふわ', route: 'SR-006' },
  ] }));
  const result = await main(['--accounts', file, '--hours', '168', '--out', f.home, '--dispatch'], f.deps);
  assert.equal(f.sent.length, 1);
  assert.deepEqual(f.sent[0].args.slice(0, 4), ['--send', '--case', 'relogin-fuwa-vm-test', '--body-file']);
  assert.equal(f.sent[0].body, result.rows[0].body);
  assert.match(f.sent[0].body, /入力欄・アカウント選択・不一致・不明/);
  assert.equal(result.rows[0].state, 'relayed');
  assert.match(fs.readFileSync(path.join(f.home, 'latest-claude-auth-sweep.md'), 'utf8'), /relayed.*request-1/);
  assert.doesNotMatch(f.output[0], /非公開の出力/);
});

test('ログアウトと期限切れは更新し、失敗と延長未確認を成功扱いにしない', async t => {
  const f = fixture(t, [{ status: 1, stdout: '{"loggedIn":false}' }, status(-1), status(50), status(100)]);
  const replies = [{ state: 'fixed', loginExpiresAt: after(240) }, null,
    { state: 'fixed', loginExpiresAt: after(50) }, { state: 'needs-login' }];
  f.deps.renewLogin = async () => { const r = replies.shift(); if (!r) throw Error(); return r; };
  f.deps.send = async () => { throw Error('非公開の出力'); };
  const result = await main(['--dispatch'], f.deps);
  assert.deepEqual(result.rows.map(r => r.state), ['更新済み', '更新失敗', '更新失敗', '依頼失敗']);
  assert.equal(result.rows[0].expiresAt, new Date(after(240)).toISOString());
  assert.equal(result.failed, 3);
  assert.doesNotMatch(f.output[0], /非公開の出力/);
});
