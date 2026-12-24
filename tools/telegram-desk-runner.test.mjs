import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { deskPc, startRunner } from './telegram-desk-runner-start.mjs';
import { convergeTelegramDeskRunner } from './setup-telegram-desk-runner.mjs';

const settings = JSON.parse(fs.readFileSync(new URL('../config/telegram-desk-runner.json', import.meta.url)));
const workerUrl = 'https://desk.example.invalid/api/worker';
const email = 'viewer@example.invalid';
const folder = 'folder-id-example';
const sha = value => createHash('sha256').update(value).digest('hex');
function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}
function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'repo');
  const base = path.join(home, '.claude/telegram-desk-runner');
  const app = path.join(base, 'app');
  const source = path.join(repo, 'telegram-desk-runner');
  const exe = path.join(home, '.local/bin/claude.exe');
  const lock = path.join(base, 'runner.lock');
  const log = path.join(base, 'run.log');
  const config = pcs => write(path.join(repo, 'config/telegram-desk-runner.json'), JSON.stringify({ pcs }));
  const publish = commit => {
    const files = { 'runner/run.mjs': sha(commit), 'config/routing.json': sha('{}\n') };
    write(path.join(source, 'VERSION.json'), JSON.stringify({ commit, files }));
    write(path.join(source, 'runner/run.mjs'), commit);
    write(path.join(source, 'config/routing.json'), '{}\r\n');
    write(path.join(source, 'package.json'), '{}');
  };
  const secret = randomUUID();
  config(['000', '008']);
  publish('first');
  const setEnv = entries => write(base + '.env', ['RUNNER_SECRET=' + secret, ...entries].join('\n'));
  setEnv(['WORKER_URL=' + workerUrl, 'DRIVE_VIEWER_EMAIL=' + email, 'RUNNER_SHARE_FOLDER_ID=' + folder]);
  write(exe, '');
  const children = [];
  let check, busy = false, stops = 0, time = Date.now();
  const options = {
    repo, home, env: { COMPUTERNAME: '008XPS8300', PATH: '' }, nodeVersion: '24.2.0',
    now: () => new Date(time), isAlive: () => true, listChildren: () => busy ? ['worker.exe'] : [],
    watch(io, file, callback) { check = callback; return () => { check = null; }; },
    launch(node, args, opts) {
      const child = Object.assign(new EventEmitter(), {
        pid: children.length + 1, stdout: new PassThrough(), stderr: new PassThrough(), node, args, ...opts,
      });
      children.push(child);
      return child;
    },
    stop(pid) { stops++; children[pid - 1].emit('close', null); },
  };
  return { home, base, app, source, exe, log, lock, config, publish, setEnv, children, options, secret,
    advance(ms) { time += ms; }, start: () => startRunner(options), tick(value) { busy = value; check(); }, stopped: () => stops,
    readLog: () => fs.readFileSync(log, 'utf8') };
}

test('対象外、番号不明、明示的に含めた000で起動しない', async t => {
  const f = fixture(t);
  for (const hostname of ['011CAFE', 'unknown-host', '000KimPC', 'DESKTOP-2D0R4LI']) {
    f.options.env.COMPUTERNAME = hostname;
    assert.equal(await f.start(), 0);
  }
  assert.equal(fs.existsSync(f.base), false);
  write(path.join(f.home, '.claude/cost-reporter.env'), 'REPORTER_LABEL=作業用008');
  assert.equal(deskPc({ COMPUTERNAME: 'unknown-host' }, f.home), '008');
});

test('鍵ファイルなし・項目なしは値を出さず1行ずつ記録', async t => {
  const f = fixture(t);
  fs.unlinkSync(f.base + '.env');
  assert.equal(await f.start(), 0);
  write(f.base + '.env', 'OTHER=' + f.secret);
  assert.equal(await f.start(), 0);
  assert.equal(f.readLog().includes(f.secret), false);
  assert.equal(f.readLog().trim().split('\n').length, 2);
  assert.match(f.readLog(), /鍵がまだ届いていません/);
  assert.equal(f.children.length, 0);
});

test('公開設定は対象PCだけ', () => {
  assert.deepEqual(settings, { pcs: ['008', '011', '018'] });
  assert.equal(settings.pcs.includes('014'), false);
  assert.equal(settings.pcs.includes('000'), false);
});

test('窓口のURLが未配布または不正なら値を記録せず正常終了', async t => {
  const f = fixture(t);
  f.options.env.WORKER_URL = workerUrl;
  for (const url of [undefined, '', 'http://desk.example.invalid/api/worker', workerUrl + '/', 'https://bad host/api/worker']) {
    f.setEnv(url === undefined ? [] : ['WORKER_URL=' + url]);
    assert.equal(await f.start(), 0);
    assert.equal(f.children.length, 0);
    assert.match(f.readLog().trim().split('\n').at(-1), /^\S+ 窓口のURLがまだ届いていません$/);
  }
});

test('Nodeの版と実行ファイルを検査する', async t => {
  const f = fixture(t);
  for (const old of ['22.17.9', '23.9.0', '24.1.0']) {
    f.options.nodeVersion = old;
    assert.equal(await f.start(), 1, old);
  }
  f.options.nodeVersion = '24.2.0';
  fs.unlinkSync(f.exe);
  assert.equal(await f.start(), 1);
  assert.match(f.readLog(), /24\.2 以上[\s\S]+いまの版: 24\.1\.0[\s\S]+claude\.exe/);
  assert.equal(f.children.length, 0);
});

test('配布対象を限定し、古いファイルだけを除去して状態を残す', async t => {
  const f = fixture(t);
  const keep = ['.desk-runner/pending', 'other/file', 'memo'];
  const stale = ['runner/old.js', 'config/old.json', 'src/sub/old.mjs'];
  for (const name of [...keep, ...stale]) write(path.join(f.app, name), 'saved');
  write(path.join(f.source, 'runner/unlisted.mjs'), '');
  const done = f.start();
  const [child] = f.children;
  assert.equal(child.cwd, f.app);
  assert.deepEqual(child.args, ['runner/run.mjs']);
  for (const name of keep) assert.equal(fs.readFileSync(path.join(f.app, name), 'utf8'), 'saved');
  for (const name of [...stale, 'runner/unlisted.mjs']) assert.equal(fs.existsSync(path.join(f.app, name)), false);
  assert.equal(fs.readFileSync(path.join(f.app, 'config/routing.json'), 'utf8'), '{}\n');
  assert.equal(fs.existsSync(path.join(f.app, 'package.json')), true);
  child.emit('close', 7);
  assert.equal(await done, 7);
  assert.match(f.readLog(), /code=7/);
  assert.equal(fs.existsSync(f.lock), false);
});

test('コピー前後のハッシュ不一致を拒否', async t => {
  const f = fixture(t);
  write(path.join(f.source, 'runner/run.mjs'), 'changed');
  assert.equal(await f.start(), 1);
  f.publish('second');
  f.options.io = { ...fs, writeFileSync(file, bytes, opts) {
    fs.writeFileSync(file, file === path.join(f.app, 'runner/run.mjs') ? 'changed' : bytes, opts);
  } };
  assert.equal(await f.start(), 1);
  assert.equal(f.children.length, 0);
  assert.match(f.readLog(), /SHA-256/);
});

test('一覧から状態フォルダへの書き込みを拒否', async t => {
  const f = fixture(t);
  const file = path.join(f.source, 'VERSION.json');
  const version = JSON.parse(fs.readFileSync(file));
  version.files['runner/../.desk-runner/state'] = sha('');
  write(file, JSON.stringify(version));
  assert.equal(await f.start(), 1);
  assert.equal(f.children.length, 0);
});

test('環境を絞り、両ストリームの分割された鍵も伏せ、ログを回す', async t => {
  const f = fixture(t);
  write(f.log, Buffer.alloc(2 * 1024 * 1024 + 1));
  const blocked = ['Worker_Secret', 'WORKER_SECRET', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'];
  for (const key of blocked) f.options.env[key] = randomUUID();
  const done = f.start();
  const [child] = f.children;
  for (const key of blocked) assert.equal(Object.hasOwn(child.env, key), false);
  assert.ok(child.env.RUNNER_SECRET === f.secret);
  assert.equal(child.env.RUNNER_EXECUTABLE, f.exe);
  assert.equal(child.env.RUNNER_PC, '008');
  assert.equal(child.env.FOLLOWUP_PC, '008');
  assert.equal(child.env.WORKER_URL, workerUrl);
  assert.equal(child.env.DRIVE_VIEWER_EMAIL, email);
  child.stdout.write('out ' + f.secret.slice(0, 10));
  child.stdout.end(f.secret.slice(10) + '\n');
  child.stderr.write('err ' + f.options.env.WORKER_SECRET + ' ' + workerUrl.slice(0, 12));
  child.stderr.end(workerUrl.slice(12) + ' ' + email + ' ' + folder);
  await new Promise(resolve => setImmediate(resolve));
  child.emit('close', 0);
  assert.equal(await done, 0);
  assert.equal(fs.existsSync(f.log + '.1'), true);
  assert.match(f.readLog(), /out \[REDACTED\]\nerr \[REDACTED\]/);
  for (const key of [f.secret, f.options.env.WORKER_SECRET, workerUrl, email, folder]) assert.ok(!f.readLog().includes(key));
});

test('生きたロックでは再起動せず、古いロックは回収しPATHから起動', async t => {
  const f = fixture(t);
  fs.unlinkSync(f.exe);
  f.options.env.PATH = f.home;
  write(path.join(f.home, 'claude.exe'), '');
  write(f.lock, JSON.stringify({ pid: 42, startedAt: new Date(0) }));
  f.options.isAlive = () => false;
  const done = f.start();
  f.options.isAlive = () => true;
  assert.equal(await f.start(), 0);
  assert.equal(f.children.length, 1);
  assert.equal(f.children[0].env.RUNNER_EXECUTABLE, path.join(f.home, 'claude.exe'));
  f.children[0].emit('close', 0);
  await done;
});

test('生存PIDでも20分を超えたロックを引き取り、20分ちょうどなら待つ', async t => {
  const f = fixture(t);
  write(f.lock, JSON.stringify({ pid: 42 }));
  const time = new Date(1_800_000_000_000);
  fs.utimesSync(f.lock, time, time);
  let age = 20 * 60_000;
  f.options.now = () => new Date(time.getTime() + age);
  assert.equal(await f.start(), 0);
  assert.equal(f.children.length, 0);
  age++;
  const done = f.start();
  assert.equal(f.children.length, 1);
  assert.match(f.readLog(), /古いロックを引き取りました .*42/);
  assert.equal(f.readLog().trim().split('\n').length, 1);
  f.children[0].emit('close', 0);
  assert.equal(await done, 0);
});

test('書きかけのロックと回収用ディレクトリが古ければ再起動できる', async t => {
  const f = fixture(t);
  write(f.lock, '{');
  fs.mkdirSync(f.lock + '.recover');
  assert.equal(await f.start(), 0);
  f.advance(21 * 60_000);
  const done = f.start();
  assert.equal(f.children.length, 1);
  assert.equal(fs.existsSync(f.lock + '.recover'), false);
  assert.match(f.readLog(), /古いロックを引き取りました/);
  f.children[0].emit('close', 0);
  assert.equal(await done, 0);
});

test('版が同じときも作業中も確認ごとにロックを更新する', async t => {
  const f = fixture(t);
  const done = f.start();
  let previous = fs.statSync(f.lock).mtimeMs;
  for (const busy of [false, true]) {
    if (busy) f.publish('second');
    f.advance(300_000);
    f.tick(busy);
    const current = fs.statSync(f.lock).mtimeMs;
    assert.ok(current > previous);
    assert.ok(Math.abs(current - f.options.now().getTime()) < 1);
    previous = current;
  }
  f.children[0].emit('close', 0);
  assert.equal(await done, 0);
});

test('別の起動役はロックを触らずpokeで早めの確認を促す', async t => {
  const f = fixture(t);
  const poke = path.join(f.base, 'runner.poke');
  let notify;
  delete f.options.watch;
  f.options.io = { ...fs, watch(file, callback) {
    assert.equal(file, poke);
    assert.ok(fs.existsSync(file));
    notify = callback;
    return Object.assign(new EventEmitter(), { close() {} });
  } };
  const done = f.start();
  try {
    const before = fs.statSync(f.lock).mtimeMs;
    f.advance(10_000);
    f.publish('second');
    assert.equal(await f.start(), 0);
    assert.equal(fs.statSync(f.lock).mtimeMs, before);
    assert.equal(fs.readFileSync(poke, 'utf8'), f.options.now().toISOString());
    assert.equal(f.stopped(), 0);
    notify();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.children.length, 2);
    assert.equal(f.stopped(), 1);
  } finally {
    f.children.at(-1)?.emit('close', 0);
    await done;
  }
});

test('conhost.exe以外の子がいる間は初回と1時間ごとに記録し、conhost.exeだけなら更新', async t => {
  const f = fixture(t);
  const names = ['ConHost.EXE', 'worker.exe'];
  f.options.listChildren = pid => { assert.equal(pid, 1); return names; };
  const done = f.start();
  f.publish('second');
  f.tick();
  f.advance(3_599_999);
  f.tick();
  assert.equal(f.readLog().trim().split('\n').length, 1);
  f.advance(1);
  f.tick();
  f.tick();
  assert.equal(f.stopped(), 0);
  assert.equal(f.readLog().trim().split('\n').length, 2);
  assert.match(f.readLog(), /更新を見送り（0分経過）.*\n.*更新を見送り（60分経過）/);
  names.pop();
  f.tick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.children.length, 2);
  f.children[1].emit('close', 0);
  assert.equal(await done, 0);
});

test('閲覧者と共有先はenvファイルの値だけを個別に渡す', async t => {
  const f = fixture(t);
  const keys = ['DRIVE_VIEWER_EMAIL', 'RUNNER_SHARE_FOLDER_ID'];
  for (const key of keys) {
    f.options.env[key] = 'parent';
    f.options.env[key.toLowerCase()] = 'other';
  }
  for (const [viewer, id] of [[email, folder], [email], [undefined, folder], [], ['', '']]) {
    const entries = ['WORKER_URL=' + workerUrl];
    if (viewer !== undefined) entries.push('DRIVE_VIEWER_EMAIL=' + viewer);
    if (id !== undefined) entries.push('RUNNER_SHARE_FOLDER_ID=' + id);
    f.setEnv(entries);
    const done = f.start();
    const child = f.children.at(-1);
    const actual = Object.keys(child.env).filter(k => keys.includes(k.toUpperCase()));
    assert.deepEqual(actual, keys.filter((_, i) => [viewer, id][i]));
    assert.equal(child.env.DRIVE_VIEWER_EMAIL, viewer || undefined);
    assert.equal(child.env.RUNNER_SHARE_FOLDER_ID, id || undefined);
    child.emit('close', 0);
    assert.equal(await done, 0);
  }
});

test('作業中・不完全な新版では待ち、空いた後に一度だけ更新', async t => {
  const f = fixture(t);
  const done = f.start();
  f.tick(false);
  f.publish('second');
  f.tick(true);
  write(path.join(f.source, 'runner/run.mjs'), 'broken');
  f.tick(false);
  assert.equal(f.stopped(), 0);
  assert.equal(fs.readFileSync(path.join(f.app, 'runner/run.mjs'), 'utf8'), 'first');
  f.publish('second');
  f.tick(false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.stopped(), 1);
  assert.equal(f.children.length, 2);
  assert.equal(fs.readFileSync(path.join(f.app, 'runner/run.mjs'), 'utf8'), 'second');
  f.config([]);
  f.tick(true);
  assert.equal(f.stopped(), 1);
  f.tick(false);
  assert.equal(await done, 0);
  assert.equal(f.stopped(), 2);
});

test('setup は Windows 以外・CI・dry-run で登録せず、対象外はNOTICE', () => {
  const calls = [];
  const opts = { platform: 'win32', ci: false, run: (...args) => { calls.push(args); return 'excluded: 000'; } };
  for (const extra of [{ platform: 'linux' }, { ci: true }, { dryRun: true }]) {
    assert.equal(convergeTelegramDeskRunner({ ...opts, ...extra }).status, 'NOTICE');
  }
  assert.equal(calls.length, 0);
  assert.equal(convergeTelegramDeskRunner(opts).reason, '対象外');
  assert.equal(calls[0][0], 'powershell.exe');
  assert.equal(calls[0][1].at(-1), '-Ensure');
  assert.equal(calls[0][2].windowsHide, true);
  assert.equal(convergeTelegramDeskRunner({ ...opts, run: () => 'registered: 008' }).status, 'OK');
  assert.equal(convergeTelegramDeskRunner({ ...opts, run() { throw Error(); } }).status, 'NG');
});

test('子プロセスの照会失敗時は止めずに再確認する', async t => {
  const f = fixture(t);
  let failed = true;
  f.options.listChildren = () => {
    if (failed) throw Error(f.secret);
    return [];
  };
  const done = f.start();
  f.publish('second');
  f.tick(false);
  assert.equal(f.stopped(), 0);
  assert.ok(!f.readLog().includes(f.secret));
  failed = false;
  f.tick(false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.stopped(), 1);
  f.children[1].emit('close', 0);
  assert.equal(await done, 0);
});

test('登録先は番号付きだけで、非表示の操作・間隔・電源・上限を読み戻す', () => {
  const ps = fs.readFileSync(new URL('./register-telegram-desk-runner.ps1', import.meta.url), 'utf8');
  assert.match(ps, /OrgiastTelegramDeskRunner\$pc/);
  assert.match(ps, /\$pc -eq '000'[\s\S]+Disable-ScheduledTask[\s\S]+exit 0/);
  assert.doesNotMatch(ps, /Unregister-ScheduledTask/);
  assert.match(ps, /New-HiddenScheduledTaskAction/);
  assert.match(ps, /REQUESTED-BY: kim 2026-12-22 Telegram窓口 段階1（担当PCで実行）/);
  assert.match(ps, /\$actual = Get-ScheduledTask[\s\S]+Test-RunnerTask \$actual/);
  for (const field of ['Execute', 'Arguments', 'WorkingDirectory', 'PT5M', 'IgnoreNew', 'PT0S',
    'DisallowStartIfOnBatteries', 'StopIfGoingOnBatteries']) assert.ok(ps.includes(field));
});
