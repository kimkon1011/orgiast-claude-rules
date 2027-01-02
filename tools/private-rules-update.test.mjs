import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { updatePrivateRules } from './private-rules-update.mjs';
import { main as register } from './register-private-rules-update.mjs';
import { privateRepo, readRule } from './lib/rules-source.mjs';
import { looksLikeApprovalRequest } from './lib/kim-inbox-kind.mjs';
import { networkKind, processKind } from './lib/private-rules-failure.mjs';
import { origin } from './lib/private-rules-fetch.mjs';

const { join } = path;
const secret = 'fixture-only-sensitive-string';
const read = file => fs.readFileSync(file, 'utf8');
const json = file => JSON.parse(read(file));
function put(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
}
const row = n => ['R-' + String(n).padStart(3, '0'), 'example', 'fictional-' + n, '', '', ''];

// 一覧の終了値と形式、初回と2回目以降の差、取下げも反映対象に入る点を再現する。
const importer = String.raw`
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const read = name => JSON.parse(fs.readFileSync(name));
const write = (name, data) => fs.writeFileSync(name, JSON.stringify(data));
const hash = text => createHash('sha256').update(text).digest('hex');
const initial = 'sources/board/決まり.json';
const state = 'config/import-state.json';
const seed = process.argv.includes('--seed');
const before = fs.existsSync(state) ? read(state).rows : read(initial).slice(2);
const rows = read(seed ? initial : join(process.argv[process.argv.indexOf('--board') + 1], '決まり.json')).slice(2);
if (rows.length * 10 <= before.length * 9) {
  console.error('番号が1割以上減少（例）');
  process.exit(1);
}
const old = new Map(before.map(row => [row[0], JSON.stringify(row)]));
const added = [], changed = [], withdrawn = [], review = [], accept = [];
for (const row of rows) {
  const [id, , , , , source] = row;
  if (old.get(id) === JSON.stringify(row)) continue;
  (source === '取下げ' ? withdrawn : old.has(id) ? changed : added).push(id);
  (source === '保護' ? review : accept).push(id);
}
console.log('ボード fixture 取得');
console.log('一覧のみ（書き込みなし）');
for (const [key, ids] of Object.entries({ 増えた: added, 変わった: changed, 取下げ: withdrawn,
  消えた: [], 空欄: [], 公開側のみ: [], 反映対象: accept })) console.log(key, ids.length, ids.join(' '));
console.log('要判断', review.length);
for (const id of review) console.log(id, '確認用の架空データ');
if (seed || process.argv.includes('--write')) {
  const files = {}, bodies = {};
  for (const folder of ['rules', 'reserved']) {
    fs.rmSync(folder, { recursive: true, force: true });
    fs.mkdirSync(folder);
  }
  for (const [id, title, body, , , source] of rows) {
    const name = (source === '予約' ? 'reserved/' : 'rules/') + id + '.md';
    const text = title + ' ' + body;
    fs.writeFileSync(name, text);
    files[name] = hash(text);
    bodies[id] = hash(body);
  }
  fs.writeFileSync('INDEX.md', 'index');
  files['INDEX.md'] = hash('index');
  write('manifest.json', { files, version: 'v-' + hash(JSON.stringify(files)).slice(0,12), algorithm:'SHA-256' });
  if (!seed) write(state, { bodies, rows });
}
`;

function fixture(t, size = 2) {
  const home = fs.mkdtempSync(join(os.tmpdir(), 'board update '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const repo = join(home, '.claude/nightly-repo'), seed = join(home, 'seed'), bare = join(home, 'private.git');
  const base = join(home, '.claude/orgiast-rules-copy'), work = join(home, '.claude/orgiast-rules-update');
  const cache = join(home, 'cache'), status = join(base, 'update-status.json');
  const env = { ...process.env, HOME: home, USERPROFILE: home, ORGIAST_HOME: home, BOARD_CACHE_DIR: cache,
    GH_TOKEN: secret, ORGIAST_PC_NUMBER: '000', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  for (const name of ['NODE_TEST_CONTEXT', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_CONFIG_COUNT']) delete env[name];
  const rows = Array.from({ length: size }, (_, i) => row(i + 1));
  const tab = () => [['版: test（例）'], ['R番号', '見出し', '本文'], ...rows];
  put(join(repo, 'config/rules-source.json'), { pcs: ['000'], repo: privateRepo });
  put(join(seed, 'tools/import-board.mjs'), importer);
  put(join(seed, 'tools/check.mjs'), 'if (process.env.FAIL === "check") process.exit(1);');
  put(join(seed, 'test/update.test.mjs'), 'if (process.env.FAIL === "test") process.exit(1);');
  put(join(seed, 'config/example.json'), {});
  put(join(seed, 'sources/board/決まり.json'), tab());
  const exec = (cwd, cmd, args) => execFileSync(cmd, args, { cwd, env, windowsHide: true, encoding: 'utf8' }).trim();
  const git = (cwd, ...args) => exec(cwd, 'git', ['-c', 'user.name=fixture', '-c', 'user.email=test@localhost', ...args]);
  exec(seed, process.execPath, ['tools/import-board.mjs', '--seed']);
  git(seed, 'init', '-q', '-b', 'main', '--template=');
  git(seed, 'add', '.');
  git(seed, 'commit', '-qm', 'fixture');
  git(home, 'clone', '--bare', '-q', seed, bare);
  const head = () => git(bare, 'rev-parse', 'main');
  const start = head();
  const events = [], notices = [], calls = [];
  const mode = {}, waits = [];
  const deps = {
    sleep(ms) { waits.push({ ms, status: fs.existsSync(status) && json(status) }); },
    async fetch(url, opts) {
      calls.push(url);
      if (mode.offline) throw Error(secret);
      assert.equal(opts.redirect, 'error');
      if (url.endsWith('/git/ref/heads/main')) return Response.json({
        ref: 'refs/heads/main', object: { type: 'commit', sha: head() },
      });
      return Response.json({ full_name: privateRepo, clone_url: origin,
        private: !mode.public, visibility: mode.public ? 'public' : 'private' });
    },
    async read(_, range) {
      events.push('read');
      if (mode.boardFail) throw Error(secret);
      return range.includes('!') ? [['版: test']] : range === "'決まり'" ? tab() : [['example']];
    },
    notify(...args) { notices.push(args); },
    spawnSync(command, args, opts) {
      calls.push({ args, globalConfig: opts.env.GIT_CONFIG_GLOBAL, hidden: opts.windowsHide, prompt: opts.env.GIT_TERMINAL_PROMPT,
        keys: Object.keys(opts.env).filter(k => ['GH_TOKEN', 'GITHUB_TOKEN', 'GIT_TRACE'].includes(k)),
        auth: Boolean(opts.env.GIT_CONFIG_VALUE_0) });
      if (command === 'git') {
        // 実際の git を使い、通信するコマンドだけ一時 bare へ向ける。写しの取得も同じ。
        if (args.includes('fetch') || args.includes('push')) {
          const push = args.includes('push');
          events.push(push ? 'push' : 'fetch');
          if (push) mode.atPush?.();
          const i = args.findIndex(v => v === 'origin' || v === origin);
          if (i === -1) throw Error('unexpected remote');
          args = args.with(i, bare);
        }
      } else {
        events.push(args.includes('--write') ? 'write' : args[0]);
        if (mode.badReport && args[0] === 'tools/import-board.mjs') return { status: 0, stdout: secret };
        if (args.includes('--test')) mode.duringTest?.();
      }
      const result = spawnSync(command, args, opts);
      if (result.status !== 0) events.push('failed-' + command);
      return result;
    },
  };
  const opts = { repo, home, env, deps };
  const run = (extra = {}) => updatePrivateRules({ ...opts, ...extra });
  function expire() {
    const file = join(cache, 'meta.json');
    put(file, { ...json(file), lastCheckAt: new Date(0).toISOString() });
  }
  function advance() {
    git(seed, 'commit', '--allow-empty', '-qm', 'competing revision');
    git(seed, 'push', '-q', bare, 'main');
  }
  return { run, rows, env, deps, opts, base, cache, work, home, status, git, head, start, events,
    mode, notices, calls, expire, advance, bare, waits };
}

test('差なしでも検証済みの写しを作成。取得直後のキャッシュは再利用する', async t => {
  const f = fixture(t);
  const first = await f.run();
  assert.equal(first.reason, '変更なし');
  assert.deepEqual(json(f.status), first);
  assert.equal(first.at, first.lastSuccessAt);
  assert.match(readRule('R-001', f.opts), /fictional-1/);
  f.events.length = 0;
  assert.equal((await f.run()).result, '成功');
  assert.deepEqual(f.events, ['fetch', 'tools/import-board.mjs']);
  assert.equal(f.start, f.head());
});

test('追加・本文変更を両検査後に反映し、次回は更新済みの状態を使う。鍵・本文を記録しない', async t => {
  const f = fixture(t);
  f.rows[0][2] = 'fictional-change';
  f.rows.push(row(3));
  const result = await f.run();
  assert.equal(result.result, '成功', JSON.stringify({ result, events: f.events }));
  assert.deepEqual(result.numbers, ['R-001', 'R-003']);
  assert.deepEqual(f.events.filter(e => e !== 'read'), [
    'fetch', 'tools/import-board.mjs', 'write', 'tools/check.mjs', '--test', 'push', 'fetch',
  ]);
  assert.notEqual(f.start, f.head());
  assert.equal(f.git(f.bare, 'rev-parse', 'main^'), f.start);
  assert.match(readRule('R-003', f.opts), /fictional-3/);
  assert.equal((await f.run()).reason, '変更なし');
  assert.doesNotMatch(JSON.stringify(f.calls) + read(f.status) + read(join(f.work, '.git/config')), /fixture-only|fictional-/);
  for (const call of f.calls.filter(c => c.args)) {
    assert.equal(call.hidden, true);
    assert.equal(call.globalConfig, '/dev/null');
    assert.equal(call.prompt, '0');
    assert.deepEqual(call.keys, []);
    assert.equal(call.auth, call.args.includes('push') || call.args.includes('fetch'));
    if (call.args.includes('push')) assert.ok(!call.args.some(arg => /^\+|^-f|^--force/.test(arg)));
  }
});

test('保護番号と通常の追加が混在、または取下げのみでも書かず、同じ理由の通知は1回', async t => {
  for (const kind of ['保護', '取下げ']) {
    const f = fixture(t);
    f.rows[0][5] = kind;
    if (kind === '保護') f.rows.push(row(3));
    for (let n = 0; n < 2; n++) assert.equal((await f.run()).result, '停止');
    assert.equal(f.notices.length, 1);
    const message = f.notices[0][1];
    assert.equal(looksLikeApprovalRequest(message), false);
    assert.equal(message.split('\n').length, 2);
    assert.match(message, /R-001/);
    assert.equal(f.head(), f.start);
    assert.equal(f.events.includes('write'), false);
    assert.deepEqual(json(f.status).numbers, kind === '保護' ? ['R-001', 'R-003'] : ['R-001']);
    assert.doesNotMatch(read(f.status), /確認用|fictional/);
    assert.ok(!fs.existsSync(join(f.base, 'current.json')));
  }
});

test('検査失敗と想定外ファイルは送らない。中断した変更と古い印を回収し、別の clone は維持', async t => {
  const f = fixture(t);
  const local = join(f.home, '.claude/orgiast-rules/original');
  put(local, 'keep');
  f.rows.push(row(3));
  for (const fail of ['check', 'test']) {
    f.env.FAIL = fail;
    assert.equal((await f.run()).reason, '取り込み後の検査に失敗しました');
    assert.deepEqual(json(f.status).detail, { stage: fail, kind: 'exit-1' });
    assert.equal(f.head(), f.start);
  }
  delete f.env.FAIL;
  f.mode.duringTest = () => put(join(f.work, 'tools/unexpected.mjs'), 'unwanted');
  assert.equal((await f.run()).reason, '予定外の変更があります');
  assert.equal(f.head(), f.start);
  delete f.mode.duringTest;
  put(join(f.work, '.git/index.lock'), '');
  put(join(f.work, 'config/.import-board.lock'), '0');
  put(join(f.work, '.update-board-stale/決まり.json'), []);
  put(join(f.work, 'rules/R-001.md'), 'interrupted');
  const lock = join(f.base, '.update.lock');
  put(lock, '');
  fs.utimesSync(lock, 0, 0);
  assert.equal((await f.run()).result, '成功');
  assert.equal(read(local), 'keep');
  assert.ok(!fs.existsSync(join(f.work, 'tools/unexpected.mjs')));
  assert.ok(!fs.readdirSync(f.work).some(name => name.startsWith('.update-board-')));
  assert.match(readRule('R-001', f.opts), /fictional-1/);
});

for (const [count, reserved, stops] of [[50, 0, false], [51, 0, true], [0, 4, false], [0, 5, true]]) {
  test('安全弁の境目 本文' + count + '件、有効番号' + reserved + '件減', async t => {
    const f = fixture(t, 52);
    for (const row of f.rows.slice(0, count)) row[2] += '-changed';
    for (const row of f.rows.slice(0, reserved)) row[5] = '予約';
    if (count) f.rows.at(-1)[1] += '-title-only';
    const result = await f.run();
    assert.equal(result.result, stops ? '停止' : '成功');
    assert.equal(f.notices.length, stops ? 1 : 0);
    assert.equal(f.start === f.head(), stops);
    assert.equal(f.events.includes('write'), !stops);
    if (stops) assert.match(result.reason, count ? /本文/ : /有効/);
  });
}

test('送信前または送信と同時に先行されたら相手を残し、次回はその続きから反映する', async t => {
  for (const trigger of ['duringTest', 'atPush']) {
    const f = fixture(t);
    f.rows.push(row(3));
    let advanced;
    f.mode[trigger] = () => { f.advance(); advanced = f.head(); };
    assert.equal((await f.run()).reason, '先に別の更新がありました');
    assert.equal(f.head(), advanced);
    assert.equal(f.events.includes('push'), trigger === 'atPush');
    assert.ok(!fs.existsSync(join(f.base, 'current.json')));
    delete f.mode[trigger];
    assert.equal((await f.run()).result, '成功');
    assert.equal(f.git(f.bare, 'rev-parse', 'main^'), advanced);
  }
});

test('初回と送信直前の公開化、origin 差替え、複数の送信先を拒む', async t => {
  const f = fixture(t);
  f.mode.public = true;
  assert.equal((await f.run()).result, '未確認');
  assert.ok(!fs.existsSync(f.work));
  f.mode.public = false;
  f.rows.push(row(3));
  f.mode.duringTest = () => { f.mode.public = true; };
  assert.equal((await f.run()).result, '未確認');
  f.mode.public = false;
  f.mode.duringTest = () => {
    for (const url of [origin, 'https://example.invalid/foreign']) f.git(f.work, 'remote', 'set-url', '--add', '--push', 'origin', url);
  };
  assert.equal((await f.run()).result, '未確認');
  f.git(f.work, 'config', '--unset-all', 'remote.origin.pushurl');
  f.git(f.work, 'remote', 'set-url', 'origin', 'https://example.invalid/other');
  put(join(f.work, 'keep'), 'untouched');
  assert.equal((await f.run()).result, '未確認');
  assert.equal(read(join(f.work, 'keep')), 'untouched');
  assert.equal(f.events.includes('push'), false);
  assert.deepEqual(f.waits, []);
  assert.equal(f.start, f.head());
});

test('取得失敗は古いタブを使わず未確認。同じ理由で連続3回だけ通知し、成功で解除', async t => {
  const f = fixture(t);
  const first = await f.run();
  const pointer = join(f.base, 'current.json');
  const initial = read(pointer);
  f.expire();
  f.mode.boardFail = true;
  f.events.length = 0;
  for (let n = 1; n <= 4; n++) {
    const status = await f.run();
    assert.equal(status.result, '未確認');
    assert.equal(status.lastSuccessAt, first.at);
    assert.equal(f.notices.length, n < 3 ? 0 : 1);
  }
  assert.deepEqual(Object.keys(json(f.status)).sort(), ['at', 'detail', 'lastSuccessAt', 'numbers', 'reason', 'result']);
  assert.deepEqual(json(f.status).detail, { stage: 'board', kind: 'other' });
  assert.equal(read(pointer), initial);
  assert.ok(!f.events.includes('tools/import-board.mjs'));
  assert.doesNotMatch(read(f.status) + read(join(f.cache, 'meta.json')) + JSON.stringify(f.notices), /fixture-only-sensitive-string/);
  f.mode.boardFail = false;
  assert.equal((await f.run()).result, '成功');
  f.expire();
  f.mode.boardFail = true;
  for (let i = 0; i < 3; i++) await f.run();
  assert.equal(f.notices.length, 2);
  assert.notEqual(f.notices[0][2], f.notices[1][2]);
  f.mode.offline = true;
  assert.equal((await f.run()).result, '未確認');
  assert.doesNotMatch(read(f.status) + read(join(f.base, '.update-notify.json')), /fixture-only-sensitive-string/);
});

test('同版で24時間経過したら全体を更新。確認時と反映時の間にキャッシュが変わっても同じ版を使う', async t => {
  const f = fixture(t);
  await f.run();
  const meta = join(f.cache, 'meta.json');
  put(meta, { ...json(meta), fetchedAt: new Date(0).toISOString() });
  f.events.length = 0;
  assert.equal((await f.run()).result, '成功');
  assert.ok(f.events.filter(e => e === 'read').length > 3);
  f.expire();
  f.rows.push(row(3));
  const spawn = f.deps.spawnSync;
  f.deps.spawnSync = (cmd, args, opts) => {
    if (args.includes('--write')) put(join(f.cache, '決まり.json'), []);
    return spawn(cmd, args, opts);
  };
  assert.equal((await f.run()).result, '成功');
  assert.match(readRule('R-003', f.opts), /fictional-3/);
});

test('対象外、二重起動、試行は送信・写しの更新・通知なし。不明な出力を差なし扱いしない', async t => {
  const f = fixture(t);
  f.env.ORGIAST_PC_NUMBER = '001';
  assert.equal((await f.run()).result, '対象外');
  assert.equal(f.calls.length, 0);
  assert.ok(!fs.existsSync(f.base));
  f.env.ORGIAST_PC_NUMBER = '000';
  f.rows.push(row(3));
  const running = f.run({ dryRun: true });
  assert.equal((await f.run()).result, '実行中');
  assert.equal((await running).reason, '変更あり');
  assert.ok(!fs.existsSync(f.status));
  f.mode.badReport = true;
  assert.equal((await f.run()).result, '未確認');
  assert.doesNotMatch(read(f.status), /fixture-only-sensitive-string/);
  f.mode.badReport = false;
  f.expire();
  f.rows[0][5] = '取下げ';
  assert.equal((await f.run({ dryRun: true })).result, '停止');
  assert.equal(f.notices.length, 0);
  assert.ok(!fs.existsSync(join(f.base, 'current.json')));
  assert.equal(f.events.includes('write'), false);
  assert.equal(f.start, f.head());
});

test('専用の場所が既存の clone へのリンクならその中に何も作らない', async t => {
  const f = fixture(t);
  const other = join(f.home, '.claude/orgiast-rules');
  put(join(other, 'keep'), 'safe');
  fs.symlinkSync(other, f.work, 'junction');
  assert.equal((await f.run()).result, '未確認');
  assert.deepEqual(fs.readdirSync(other), ['keep']);
});

test('000 の Windows だけで非表示の30分タスクを登録する。実登録はスタブで置換', () => {
  const calls = [];
  const spawnImpl = (...args) => { calls.push(args); return { status: 0, stdout: 'stub' }; };
  for (const [label, platform] of [['other', 'win32'], ['kim-PC', 'linux'], ['kim-PC', 'win32']]) {
    assert.equal(register({ label, platform, spawnImpl }), 0);
    assert.equal(register({ label, platform, check: true, spawnImpl }), label === 'kim-PC' ? 0 : 2);
  }
  assert.equal(calls.length, 1);
  assert.equal(calls[0][2].windowsHide, true);
  const script = calls[0][1].at(-1);
  assert.match(script, /register-private-rules-update\.ps1$/);
  const source = read(script);
  assert.match(source, /--is-controller[\s\S]*LASTEXITCODE -eq 2/);
  assert.match(source, /Resolve-RegisterToolsDir.*private-rules-update\.mjs/);
  assert.match(source, /New-HiddenScheduledTaskAction.*--json/);
  assert.match(source, /RepetitionInterval \(New-TimeSpan -Minutes 30\)/);
  assert.match(source, /-MultipleInstances IgnoreNew/);
  const item = json(join(import.meta.dirname, 'setup-manifest.json')).items.find(i => i.id === 'task:private-rules-update');
  assert.equal(item.scope, 'kim-only');
  assert.equal(item.spec.name, 'OrgiastPrivateRulesUpdate');
  assert.deepEqual(item.repair, ['register-private-rules-update.mjs']);
  assert.ok(source.includes("'" + item.spec.name + "'"));
  const entries = json(join(import.meta.dirname, 'fleet-scope.json')).entries.filter(e => e.step === item.id);
  assert.ok(entries.every(e => e.scope === 'kim-only'));
  assert.deepEqual(entries.map(e => e.path).sort(), ['tools/lib/private-rules-worktree.mjs', 'tools/private-rules-update.mjs',
    'tools/register-private-rules-update.mjs', 'tools/register-private-rules-update.ps1']);
});

test('公開ツリー内への保存を防ぎ、通常の nightly-repo の隣なら更新する', async t => {
  const f = fixture(t);
  assert.equal((await f.run({ home: f.opts.repo })).result, '未確認');
  assert.equal(f.calls.length, 0);
  f.env.BOARD_CACHE_DIR = join(f.opts.repo, 'cache');
  assert.equal((await f.run()).result, '未確認');
  assert.ok(!f.events.includes('read'));
  assert.deepEqual(fs.readdirSync(f.env.BOARD_CACHE_DIR), []);
  f.env.BOARD_CACHE_DIR = f.cache;
  assert.equal((await f.run()).result, '成功');
});

test('別の失敗を挟んだら3回を数え直す。通知失敗時は次回同じキーで再試行', async t => {
  const f = fixture(t);
  f.mode.offline = true;
  await f.run();
  await f.run();
  f.mode.offline = false;
  f.mode.boardFail = true;
  await f.run();
  f.mode.offline = true;
  await f.run();
  await f.run();
  assert.equal(f.notices.length, 0);
  const keys = [];
  f.deps.notify = (base, message, key) => {
    keys.push(key);
    if (keys.length === 1) throw Error(secret);
  };
  const status = await f.run();
  assert.deepEqual(json(f.status), status);
  await f.run();
  await f.run();
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  assert.doesNotMatch(read(f.status), /fixture-only-sensitive-string/);
});

test('一覧より先に全件停止する1割減でも、消えた番号を残してすぐ通知する', async t => {
  const f = fixture(t, 10);
  f.rows.pop();
  const status = await f.run();
  assert.equal(status.result, '停止');
  assert.deepEqual(status.numbers, ['R-010']);
  assert.equal(f.notices.length, 1);
  assert.ok(!f.events.includes('write'));
  assert.equal(f.start, f.head());
});

test('Git の通信失敗・拒否・終了値と子プロセスの中断を固定語に分類する', () => {
  for (const [message, kind] of [
    ['Operation timed out', 'timeout'], ['Could not resolve host: example.invalid', 'dns'],
    ['Failed to connect to example.invalid port 443', 'connect'], ['Recv failure: Connection reset by peer', 'reset'],
    ['schannel: failed to receive handshake', 'tls'], ['SSL certificate problem', 'tls'],
    ['The requested URL returned error: 403', 'http-403'], ['RPC failed; HTTP 502 curl 22', 'http-502'],
    ['! [rejected] main -> main (fetch first)', 'rejected'], ['! [remote rejected] (hook declined)', 'rejected'],
    ['Permission to example denied: connection reset', 'rejected'], ['Authentication failed: timed out', 'rejected'],
    ['failed to push some refs', 'exit-128'], ['https://tls.invalid/timeout', 'exit-128'],
  ]) {
    const stderr = Buffer.from(message + ' https://example.invalid/' + secret);
    assert.equal(processKind({ status: 128, stderr }, true), kind, message);
    assert.equal(processKind({ status: 128, stderr }), 'exit-128');
  }
  assert.equal(processKind({ error: { code: 'ETIMEDOUT' }, signal: 'SIGTERM' }), 'timeout');
  assert.equal(processKind({ signal: 'SIGTERM' }), 'SIGTERM');
  assert.equal(processKind({ status: null, signal: 'SIG' + secret, error: { code: secret } }), 'other');
  assert.equal(processKind({ status: secret, stderr: secret }, true), 'other');
  for (const [code, kind] of [['ETIMEDOUT', 'timeout'], ['UND_ERR_CONNECT_TIMEOUT', 'timeout'],
    ['ENOTFOUND', 'dns'], ['EAI_AGAIN', 'dns'], ['ECONNREFUSED', 'connect'], ['ECONNRESET', 'reset'],
    ['UND_ERR_SOCKET', 'reset'], ['ERR_TLS_CERT_ALTNAME_INVALID', 'tls'], [secret, 'other']]) {
    assert.equal(networkKind(new TypeError(secret, { cause: { code } })), kind);
  }
});

test('GitHub API は失敗した読み取りだけを再試行し、認証・権限・不明な失敗は繰り返さない', async t => {
  const f = fixture(t);
  const fetch = f.deps.fetch;
  let refs = 0, meta = 0;
  f.deps.fetch = async (url, options) => {
    if (url.endsWith('/main')) {
      if (++refs === 1) throw new TypeError(secret, { cause: { code: 'EAI_AGAIN' } });
    } else meta++;
    return fetch(url, options);
  };
  assert.equal((await f.run({ dryRun: true })).result, '確認済み');
  assert.deepEqual([meta, refs, f.waits.length], [1, 2, 1]);
  assert.ok(!fs.existsSync(f.status));
  for (const [code, kind, attempts] of [[503, 'http-503', 2], [401, 'http-401', 1], [403, 'http-403', 1],
    [429, 'http-429', 1], [0, 'other', 1], ['timeout', 'timeout', 2]]) {
    let calls = 0;
    f.waits.length = 0;
    f.deps.fetch = async () => {
      calls++;
      if (code === 'timeout') throw new DOMException(secret, 'TimeoutError');
      if (!code) throw Object.assign(Error(secret + f.home), { name: secret, code: secret });
      return new Response(secret, { status: code });
    };
    const result = await f.run();
    assert.deepEqual(result.detail, { stage: 'github-api', kind });
    assert.equal(calls, attempts);
    assert.equal(f.waits.length, attempts - 1);
    assert.deepEqual(json(f.status), result);
    assert.ok(!read(f.status).includes(f.home));
  }
  assert.equal(f.notices.length, 1);
  assert.doesNotMatch(read(f.status) + JSON.stringify(f.notices) + read(join(f.base, '.update-notify.json')), /fixture-only|https?:|fictional/);
});

test('写しを切り替えられないときは両方の状態に段階とコードだけを残し、次回の成功で消す', async t => {
  const f = fixture(t);
  let attempts = 0;
  f.deps.sleepSync = () => {};
  f.deps.renameCurrent = () => {
    attempts++;
    throw Object.assign(Error(secret + f.home), { code: 'EACCES' });
  };
  const result = await f.run();
  assert.equal(result.reason, '手元の写しを更新できません');
  assert.equal(attempts, 8);
  assert.deepEqual(result.detail, { stage: 'current', kind: 'EACCES' });
  assert.deepEqual(json(f.status), result);
  const copyStatus = join(f.base, 'status.json');
  assert.deepEqual(json(copyStatus).detail, result.detail);
  assert.doesNotMatch(read(f.status) + read(copyStatus), /fixture-only|fictional|orgiast-rules-copy/);
  assert.equal(json(join(f.base, '.update-notify.json')).count, 1);
  delete f.deps.renameCurrent;
  assert.equal((await f.run()).result, '成功');
  assert.equal(json(f.status).detail, undefined);
  assert.equal(json(copyStatus).detail, undefined);
});

test('作業用と写し用の fetch は各1回だけ再試行し、待機前に記録する', async t => {
  const f = fixture(t);
  const spawn = f.deps.spawnSync;
  const count = { work: 0, copy: 0 };
  f.deps.spawnSync = (cmd, args, opts) => {
    if (args.includes('fetch')) {
      const target = args.includes('--depth=1') ? 'copy' : 'work';
      if (++count[target] === 1 || target === 'copy') {
        return { status: 128, stderr: 'Failed to connect to https://example.invalid/' + secret + f.home };
      }
    }
    return spawn(cmd, args, opts);
  };
  const result = await f.run();
  assert.equal(result.reason, '手元の写しを更新できません');
  assert.deepEqual(count, { work: 2, copy: 2 });
  const detail = { stage: 'git-fetch', kind: 'connect' };
  assert.deepEqual(result.detail, detail);
  assert.deepEqual(f.waits.map(w => [w.ms, w.status.detail]), [[3000, detail], [3000, detail]]);
  assert.equal(json(join(f.base, '.update-notify.json')).count, 1);
  assert.doesNotMatch(read(f.status) + JSON.stringify(f.waits), /https?:|fixture-only|fictional/);
});

test('取り込み・検査の中断は再試行せず、detail が変わっても同じ理由の3回目だけ通知する', async t => {
  const f = fixture(t);
  f.rows.push(row(3));
  const spawn = f.deps.spawnSync;
  const remove = fs.rmSync;
  let beforeCleanup;
  t.mock.method(fs, 'rmSync', (dir, options) => {
    if (path.basename(dir).startsWith('.update-board-') && !beforeCleanup) beforeCleanup = json(f.status);
    return remove(dir, options);
  });
  for (const [i, [arg, stage, kind]] of [
    ['--write', 'import', 'SIGTERM'], ['tools/check.mjs', 'check', 'timeout'],
    ['--test', 'test', 'SIGTERM'], ['tools/check.mjs', 'check', 'exit-7'],
  ].entries()) {
    let calls = 0;
    f.deps.spawnSync = (cmd, args, opts) => {
      if (!args.includes(arg)) return spawn(cmd, args, opts);
      calls++;
      const stderr = 'Connection reset ' + secret + f.work;
      return kind === 'exit-7' ? { status: 7, stderr } : {
        status: null, signal: 'SIGTERM', error: kind === 'timeout' ? { code: 'ETIMEDOUT' } : undefined, stderr,
      };
    };
    const status = await f.run();
    assert.deepEqual(status.detail, { stage, kind });
    if (i === 0) assert.deepEqual(beforeCleanup.detail, status.detail);
    assert.deepEqual(json(f.status), status);
    assert.equal(calls, 1);
    assert.equal(f.notices.length, i === 3 ? 1 : 0);
    assert.doesNotMatch(read(f.status) + JSON.stringify(f.notices), /fixture-only|fictional|Connection reset/);
  }
  assert.deepEqual(f.waits, []);
  assert.equal(f.start, f.head());
});

for (const scenario of ['再送成功', '2回失敗', '到達済み', '再送も到達済み', '先行更新', '公開化', 'origin変更', '照合不能']) {
  test('push の応答が途絶えた後の照合 ' + scenario, async t => {
    const f = fixture(t);
    f.rows.push(row(3));
    const spawn = f.deps.spawnSync;
    const pushes = [];
    f.deps.spawnSync = (cmd, args, opts) => {
      if (!args.includes('push')) return spawn(cmd, args, opts);
      pushes.push(args);
      if (scenario === '再送成功' && pushes.length === 2) return spawn(cmd, args, opts);
      if (scenario === '到達済み' || (scenario === '再送も到達済み' && pushes.length === 2)) spawn(cmd, args, opts);
      return { status: 128, stderr: 'Connection reset by peer ' + secret + f.work };
    };
    const sleep = f.deps.sleep;
    f.deps.sleep = ms => {
      sleep(ms);
      if (scenario === '先行更新') f.advance();
      if (scenario === '照合不能') f.mode.offline = true;
      if (scenario === '公開化') f.mode.public = true;
      if (scenario === 'origin変更') f.git(f.work, 'remote', 'set-url', 'origin', 'https://example.invalid/other');
    };
    const result = await f.run();
    assert.equal(f.waits.length, 1);
    assert.deepEqual(f.waits[0].status.detail, { stage: 'git-push', kind: 'reset' });
    assert.equal(pushes.length, ['再送成功', '2回失敗', '再送も到達済み'].includes(scenario) ? 2 : 1);
    assert.deepEqual(pushes[0], pushes.at(-1));
    assert.equal(f.events.filter(e => e === 'write').length, 1);
    assert.equal(f.events.filter(e => e === '--test').length, 1);
    if (['再送成功', '到達済み', '再送も到達済み'].includes(scenario)) {
      assert.equal(result.result, '成功');
      assert.equal(result.detail, undefined);
      assert.match(readRule('R-003', f.opts), /fictional-3/);
      assert.ok(!fs.existsSync(join(f.base, '.update-notify.json')));
    } else {
      assert.equal(result.reason, {
        '2回失敗': '非公開の保存先へ反映できません', '先行更新': '先に別の更新がありました',
        '公開化': '保存先が非公開ではありません', 'origin変更': '保存先が予定と違います',
        '照合不能': '非公開の保存先へ反映できません',
      }[scenario]);
      assert.equal(json(join(f.base, '.update-notify.json')).count, 1);
      if (scenario === '照合不能') assert.deepEqual(result.detail, { stage: 'github-api', kind: 'other' });
      if (scenario === '2回失敗') assert.deepEqual(result.detail, { stage: 'git-push', kind: 'reset' });
      assert.ok(!fs.existsSync(join(f.base, 'current.json')));
    }
    assert.deepEqual(json(f.status), result);
    assert.doesNotMatch(read(f.status) + JSON.stringify(f.waits), /fixture-only|fictional|Connection reset/);
  });
}

test('push の認証・権限・拒否・不明な終了値で再送しない', async t => {
  const f = fixture(t);
  f.rows.push(row(3));
  const spawn = f.deps.spawnSync;
  for (const [message, kind] of [['Authentication failed', 'rejected'], ['HTTP 403', 'http-403'],
    ['[remote rejected] permission denied', 'rejected'], [secret, 'exit-128']]) {
    let pushes = 0;
    f.deps.spawnSync = (cmd, args, opts) => {
      if (!args.includes('push')) return spawn(cmd, args, opts);
      pushes++;
      return { status: 128, stderr: message + ' https://example.invalid/' + secret };
    };
    assert.deepEqual((await f.run()).detail, { stage: 'git-push', kind });
    assert.equal(pushes, 1);
    assert.doesNotMatch(read(f.status) + JSON.stringify(f.notices), /https?:|fixture-only/);
  }
  assert.deepEqual(f.waits, []);
  assert.equal(f.head(), f.start);
});

test('fetch は HTTP 5xx からの復旧を許し、認証拒否では直前の成功日時を保って止まる', async t => {
  const f = fixture(t);
  const spawn = f.deps.spawnSync;
  let attempts = 0, code = 502;
  f.deps.spawnSync = (cmd, args, opts) => {
    if (args.includes('fetch') && !args.includes('--depth=1') && ++attempts === 1) {
      return { status: 128, stderr: 'fatal: unable to access https://example.invalid/' + secret +
        ': The requested URL returned error: ' + code };
    }
    return spawn(cmd, args, opts);
  };
  const success = await f.run();
  assert.equal(success.result, '成功');
  assert.equal(attempts, 2);
  assert.deepEqual(f.waits.map(w => w.status.detail), [{ stage: 'git-fetch', kind: 'http-502' }]);
  assert.equal(json(f.status).detail, undefined);
  code = 401;
  attempts = 0;
  const failure = await f.run();
  assert.equal(attempts, 1);
  assert.equal(f.waits.length, 1);
  assert.equal(failure.lastSuccessAt, success.at);
  assert.deepEqual(failure.detail, { stage: 'git-fetch', kind: 'http-401' });
  assert.equal(json(join(f.base, '.update-notify.json')).count, 1);
  assert.doesNotMatch(read(f.status) + JSON.stringify(f.waits), /https?:|fixture-only/);
});
