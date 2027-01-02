import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { syncPrivateRules } from './private-rules-sync.mjs';
import { comparePrivateRules } from './private-rules-compare.mjs';
import { privateRepo, rulesRoot, readRule, sha256 } from './lib/rules-source.mjs';

const { join } = path;
const secret = 'fixture-token-do-not-print';
const api = 'https://api.github.com/repos/' + privateRepo;
const origin = 'https://github.com/' + privateRepo + '.git';
const read = file => fs.readFileSync(file, 'utf8');
const get = file => JSON.parse(read(file));
function put(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function bundle(version = 'v1', extra = {}) {
  const data = {
    'INDEX.md': 'fixture index', 'rules/R-001.md': 'fictional ' + version,
    'portable-knowhow/demo・例!.md': 'demo', 'protocols/test.md': 'test',
    'archive/R-010.md': 'old', 'reserved/R-011.md': 'held', ...extra,
  };
  const files = Object.fromEntries(Object.entries(data).map(([name, text]) => [name, sha256(text)]));
  return { ...data, 'manifest.json': JSON.stringify({ algorithm: 'SHA-256', version, files }) };
}

// API と Git のプロセス境界だけを置換。認証、取得先、バイト列の解析も実装を通す。
function fixture(t) {
  const home = fs.mkdtempSync(join(os.tmpdir(), 'private-rule-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const repo = join(home, 'repo'), base = join(home, '.claude/orgiast-rules-copy');
  const config = join(repo, 'config/rules-source.json');
  const settings = { enabled: false, pcs: ['KimPC'], repo: privateRepo };
  put(config, JSON.stringify(settings));
  put(join(repo, 'fleet-pc-map.json'), JSON.stringify({ desk: { hostname: 'test-host', titleLabel: 'KimPC' } }));
  put(join(repo, 'kimari/R-001.md'), 'public sample');
  const remote = {
    data: bundle(), commit: '1'.repeat(40),
    metadata: { private: true, visibility: 'private', full_name: privateRepo, clone_url: origin },
  };
  const calls = [], processes = [];
  const deps = {
    async fetch(url, opts) {
      calls.push({ url, opts });
      if (remote.offline) throw Error(secret);
      if (remote.status) return new Response(secret, { status: remote.status });
      if (url === api) return Response.json(remote.metadata);
      if (url !== api + '/git/ref/heads/main') throw Error('unexpected request');
      return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: remote.commit } });
    },
    execFile(cmd, args, opts, cb) {
      processes.push({ cmd, args, opts });
      cb(null, remote.gh ?? '');
    },
    spawnSync(cmd, args, opts) {
      processes.push({ cmd, args, opts });
      if (args.includes('credential')) return { status: 0, stdout: 'password=' + (remote.password ?? '') + '\n' };
      const blobs = Object.entries(remote.data).map(([name, text]) => ({
        name, id: createHash('sha1').update(text).digest('hex'), bytes: Buffer.from(text),
      }));
      const ok = value => ({ status: 0, stdout: Buffer.from(value) });
      switch (args[2]) {
        case 'init': return ok('');
        case 'fetch': return remote.gitFail ? { status: 1, stderr: secret } : ok('');
        case 'rev-parse': return ok(remote.head ?? remote.commit);
        case 'ls-tree': return ok(blobs.map(b => '100644 blob ' + b.id + '\t' + b.name + '\0').join(''));
        case 'cat-file': {
          const bytes = Buffer.concat(blobs.flatMap(b =>
            [Buffer.from(b.id + ' blob ' + b.bytes.length + '\n'), b.bytes, Buffer.from('\n')]));
          return ok(remote.cut ? bytes.subarray(0, -2) : bytes);
        }
        default: throw Error('unexpected command');
      }
    },
  };
  const opts = { home, repo, env: { GH_TOKEN: secret }, hostname: 'TEST-HOST', deps };
  return { base, repo, config, settings, remote, opts, calls, processes,
    pointer: join(base, 'current.json'), status: join(base, 'status.json'), sync: () => syncPrivateRules(opts) };
}

test('対象外は認証・通信・保存なし。未取得と無効化後は公開を使う', async t => {
  const f = fixture(t);
  assert.equal(readRule('R-001', f.opts), 'public sample');
  assert.throws(() => comparePrivateRules(f.opts));
  assert.throws(() => readRule('../R-001', f.opts));
  f.opts.env.ORGIAST_PC_NUMBER = '007';
  assert.deepEqual(await f.sync(), { skipped: true });
  assert.equal(f.calls.length + f.processes.length, 0);
  assert.ok(!fs.existsSync(f.base));
  put(f.config, JSON.stringify({ ...f.settings, pcs: [7] }));
  assert.equal((await f.sync()).ok, true);
  assert.equal(readRule('R-001', f.opts), 'fictional v1');
  put(f.config, JSON.stringify({ ...f.settings, pcs: [] }));
  assert.deepEqual(rulesRoot(f.opts), { root: join(f.repo, 'kimari'), source: 'public' });
  assert.equal((await f.sync()).skipped, true);
});

test('初回、更新なし、更新あり。旧版も保持し、本文と鍵は出力しない', async t => {
  const f = fixture(t);
  const first = await f.sync();
  assert.equal(first.ok, true);
  assert.equal(first.oldVersions, 0);
  assert.deepEqual(rulesRoot(f.opts), { root: join(f.base, 'v1/rules'), source: 'private' });
  assert.equal(readRule('R-002', f.opts), null);
  assert.equal(read(join(f.base, 'v1/portable-knowhow/demo・例!.md')), 'demo');
  const before = read(f.pointer), runs = f.processes.length;
  assert.equal((await f.sync()).changed, false);
  assert.equal(f.processes.length, runs);
  assert.equal(read(f.pointer), before);
  assert.equal(f.calls.length, 4);
  f.remote.commit = '2'.repeat(40);
  f.remote.data = bundle('第2版');
  const next = await f.sync();
  assert.equal(next.oldVersions, 1);
  assert.equal(readRule('R-001', f.opts), 'fictional 第2版');
  assert.equal(read(join(f.base, 'v1/rules/R-001.md')), 'fictional v1');
  assert.doesNotMatch(read(f.status) + read(f.pointer), /fixture-token|fictional/);
  assert.equal(f.calls[0].opts.redirect, 'error');
  assert.equal(f.calls[0].opts.headers.Authorization, 'Bearer ' + secret);
  for (const { cmd, args, opts } of f.processes) {
    assert.equal(cmd, 'git');
    assert.equal(opts.env.GIT_TERMINAL_PROMPT, '0');
    assert.equal(opts.env.GCM_INTERACTIVE, 'never');
    assert.ok(!args.join(' ').includes(secret));
    assert.ok(args.includes('http.followRedirects=false'));
    if (args.includes('fetch')) assert.equal(args.at(-2), origin);
  }
});

for (const gitFail of [false, true]) {
  test('取得後の削除がロックされても' + (gitFail ? '元の失敗理由を保つ' : '成功し、次回に回収する'), async t => {
    const f = fixture(t);
    f.remote.gitFail = gitFail;
    const remove = fs.rmSync;
    const locked = t.mock.method(fs, 'rmSync', (dir, options) => {
      if (!path.basename(dir).startsWith('.fetch-')) return remove(dir, options);
      throw Object.assign(Error(secret), { code: 'EBUSY' });
    });
    const result = await f.sync();
    locked.mock.restore();
    assert.equal(result.ok, !gitFail);
    assert.equal(result.reason, gitFail ? 'git-fetch-failed' : undefined);
    assert.deepEqual(get(f.status), result);
    assert.equal(locked.mock.callCount(), 1);
    const [dir, options] = locked.mock.calls[0].arguments;
    assert.ok(options.recursive && options.force && options.maxRetries > 0 && options.retryDelay > 0);
    assert.ok(fs.existsSync(dir));
    if (!gitFail) {
      assert.equal(readRule('R-001', f.opts), 'fictional v1');
      fs.utimesSync(dir, 0, 0);
      assert.equal((await f.sync()).changed, false);
      assert.ok(!fs.existsSync(dir));
    }
  });
}

test('認証前に1時間以上前の一時ディレクトリだけを回収し、リンクを辿らない', async t => {
  const f = fixture(t);
  const now = Math.floor(Date.now() / 1000) * 1000;
  t.mock.method(Date, 'now', () => now);
  const old = new Date(now - 3600_000);
  const outside = join(f.repo, 'outside');
  put(join(outside, 'keep'), 'safe');
  fs.utimesSync(outside, old, old);
  fs.mkdirSync(f.base, { recursive: true });
  const fetch = fs.mkdtempSync(join(f.base, '.fetch-'));
  const stage = fs.mkdtempSync(join(f.base, '.stage-'));
  put(join(fetch, 'shallow'), 'fixture');
  fs.mkdirSync(join(fetch, 'refs'));
  fs.symlinkSync(outside, join(stage, 'rules'), 'junction');
  const link = join(f.base, '.fetch-AbC123');
  fs.symlinkSync(outside, link, 'junction');
  const file = join(f.base, '.stage-123ABC');
  put(file, 'keep');
  const other = join(f.base, '.fetch-manual-copy');
  fs.mkdirSync(other);
  const nested = fs.mkdtempSync(join(other, '.stage-'));
  const backup = join(f.base, '.fetch-backup');
  put(join(backup, 'notes.txt'), 'keep');
  for (const dir of [fetch, stage, file, other, nested, backup]) fs.utimesSync(dir, old, old);
  const recent = fs.mkdtempSync(join(f.base, '.stage-'));
  fs.utimesSync(recent, old, new Date(+old + 60_000));
  f.opts.env = {};
  assert.equal((await f.sync()).reason, 'no-credential');
  for (const dir of [fetch, stage]) assert.ok(!fs.existsSync(dir));
  for (const dir of [recent, other, nested]) assert.ok(fs.existsSync(dir));
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  assert.equal(read(join(outside, 'keep')), 'safe');
  assert.equal(read(file), 'keep');
  assert.equal(read(join(backup, 'notes.txt')), 'keep');
});

test('古い一時ディレクトリの削除に失敗しても他の回収と同期を続ける', async t => {
  const f = fixture(t);
  fs.mkdirSync(f.base, { recursive: true });
  const dirs = ['.fetch-', '.stage-'].map(prefix => fs.mkdtempSync(join(f.base, prefix)));
  for (const dir of dirs) fs.utimesSync(dir, 0, 0);
  const remove = fs.rmSync;
  let locked;
  t.mock.method(fs, 'rmSync', (dir, options) => {
    if (!locked && dirs.includes(dir)) {
      locked = dir;
      throw Error(secret);
    }
    return remove(dir, options);
  });
  assert.equal((await f.sync()).ok, true);
  assert.deepEqual(dirs.filter(dir => fs.existsSync(dir)), [locked]);
  assert.ok(!read(f.status).includes(secret));
});

test('通信例外の detail はコード優先で種類だけを残し、本文・パス・鍵を出さない', async t => {
  const f = fixture(t);
  const message = secret + ' ' + f.base;
  for (const [error, detail] of [
    [Object.assign(new Error(message), { code: 'ECONNRESET' }), 'ECONNRESET'],
    [new TypeError(message), 'TypeError'],
    [Object.assign(new Error(message), { code: secret, name: f.base }), 'Error'],
  ]) {
    f.opts.deps.fetch = async () => { throw error; };
    const result = await f.sync();
    assert.equal(result.reason, 'communication-failed');
    assert.equal(result.detail, detail);
    assert.deepEqual(get(f.status), result);
    assert.ok(!read(f.status).includes(secret));
    assert.ok(!read(f.status).includes(path.basename(f.base)));
  }
});

for (const auth of ['GITHUB_TOKEN', 'gh', 'git', 'none']) {
  test('対話なしの認証 ' + auth, async t => {
    const f = fixture(t);
    f.opts.env = auth === 'GITHUB_TOKEN' ? { GITHUB_TOKEN: secret } : {};
    if (auth === 'gh') f.remote.gh = secret;
    if (auth === 'git') f.remote.password = secret;
    const result = await f.sync();
    const authCalls = f.processes.filter(p => p.cmd === 'gh' || p.args.includes('credential'));
    assert.deepEqual(authCalls.map(p => p.cmd), auth === 'GITHUB_TOKEN' ? [] : auth === 'gh' ? ['gh'] : ['gh', 'git']);
    for (const { opts } of authCalls) {
      assert.equal(opts.env.GH_PROMPT_DISABLED, '1');
      assert.equal(opts.env.GCM_INTERACTIVE, 'never');
      assert.equal(opts.env.GIT_TERMINAL_PROMPT, '0');
    }
    if (auth === 'none') {
      assert.equal(result.reason, 'no-credential');
      assert.equal(get(f.status).lastSuccessAt, null);
      assert.equal(f.calls.length, 0);
      assert.equal(rulesRoot(f.opts).source, 'public');
    } else {
      assert.equal(result.ok, true);
      assert.equal(f.calls[0].opts.headers.Authorization, 'Bearer ' + secret);
    }
  });
}

for (const [label, alter, reason] of [
  ['401', r => r.status = 401, 'http-401'],
  ['403', r => r.status = 403, 'http-403'],
  ['通信断', r => r.offline = true, 'communication-failed'],
  ['取得失敗', r => r.gitFail = true, 'git-fetch-failed'],
  ['途中で切れた取得', r => r.cut = true, 'incomplete-fetch'],
  ['公開化', r => r.metadata.visibility = 'public', 'not-private'],
  ['リポジトリのすり替え', r => r.metadata.full_name = 'other/repo', 'wrong-origin'],
  ['URLのすり替え', r => r.metadata.clone_url = origin + '.invalid', 'wrong-origin'],
  ['コミットのすり替え', r => r.head = '3'.repeat(40), 'wrong-commit'],
  ['SHA不一致', r => r.data['protocols/test.md'] = 'corrupt'],
  ['ファイル欠落', r => delete r.data['rules/R-001.md']],
  ['未登録ファイル', r => r.data['rules/R-099.md'] = 'unexpected'],
  ['空の取得', r => r.data = {}, 'empty-tree'],
  ['空のmanifest', r => r.data = { 'manifest.json': '{"version":"v2","algorithm":"SHA-256","files":{}}' }],
  ['破損manifest', r => r.data['manifest.json'] = secret],
  ['空の本文', r => r.data = bundle('v2', { 'rules/R-001.md': '   \n' })],
  ['版の逸脱', r => r.data = bundle('../escape')],
  ['ファイル名の逸脱', r => r.data = bundle('v2', { 'rules/../../escape.md': 'outside' })],
  ['同じ版の異なる内容', r => r.data = bundle('v1', { 'rules/R-001.md': 'different' }), 'version-conflict'],
]) {
  test(label + ' では直前の正常版と最終成功日時を維持', async t => {
    const f = fixture(t);
    const first = await f.sync(), before = read(f.pointer);
    f.remote.commit = '2'.repeat(40);
    f.remote.data = bundle('v2');
    f.processes.length = 0;
    alter(f.remote);
    const result = await f.sync();
    assert.equal(result.ok, false);
    assert.equal(result.reason, reason ?? 'invalid-manifest-or-content');
    assert.deepEqual(get(f.status), result);
    assert.equal(result.lastSuccessAt, first.lastSuccessAt);
    assert.equal(read(f.pointer), before);
    assert.equal(readRule('R-001', f.opts), 'fictional v1');
    assert.ok(!read(f.status).includes(secret));
    if (['not-private', 'wrong-origin'].includes(reason)) assert.equal(f.processes.length, 0);
  });
}

test('設定で取得先が変更されても資格情報を渡さない', async t => {
  const f = fixture(t);
  put(f.config, JSON.stringify({ ...f.settings, repo: 'other/repo' }));
  assert.equal((await f.sync()).reason, 'wrong-origin');
  assert.equal(f.calls.length + f.processes.length, 0);
});

test('手書きと追加・欠落を検知。通信断でも復元し、提案を次回も保持', async t => {
  const f = fixture(t);
  await f.sync();
  const dir = join(f.base, 'v1');
  const edited = bundle('v1', { 'rules/R-001.md': 'personal draft' });
  for (const [name, text] of Object.entries(edited)) put(join(dir, name), text);
  assert.equal(rulesRoot(f.opts).source, 'public');
  put(join(dir, 'memo.md'), 'also keep');
  fs.unlinkSync(join(dir, 'INDEX.md'));
  f.remote.offline = true;
  const failure = await f.sync();
  assert.equal(failure.ok, false);
  assert.equal(readRule('R-001', f.opts), 'fictional v1');
  assert.equal(failure.proposals.length, 1);
  assert.deepEqual(failure.proposals[0].rules, ['R-001']);
  const backup = join(f.base, 'proposals', failure.proposals[0].id);
  assert.equal(read(join(backup, 'rules/R-001.md')), 'personal draft');
  assert.equal(read(join(backup, 'memo.md')), 'also keep');
  assert.doesNotMatch(read(f.status), /personal draft|also keep/);
  f.remote.offline = false;
  assert.deepEqual((await f.sync()).proposals, failure.proposals);
  assert.equal(read(join(backup, 'memo.md')), 'also keep');
});

test('控え・手書きの退避・公開・ポインタ・状態保存の各2回のロックから復帰する', async t => {
  const f = fixture(t);
  await f.sync();
  f.remote.commit = '2'.repeat(40);
  f.remote.data = bundle('v2');
  put(join(f.base, 'v2/rules/R-001.md'), 'draft');
  const rename = fs.renameSync;
  const waits = [], failures = [], counts = {};
  f.opts.deps.sleepSync = ms => waits.push(ms);
  f.opts.deps.onFailure = info => failures.push(info);
  function attempt(from, to, key, code) {
    counts[key] = (counts[key] ?? 0) + 1;
    if (counts[key] <= 2) throw Object.assign(Error(secret), { code });
    rename(from, to);
  }
  f.opts.deps.renameCurrent = (from, to) => {
    assert.equal(get(f.pointer).version, 'v1');
    assert.equal(read(join(f.base, 'v2/rules/R-001.md')), 'fictional v2');
    attempt(from, to, 'current', 'EACCES');
  };
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to.endsWith('.gz')) return attempt(from, to, 'reserve', 'EPERM');
    if (from === join(f.base, 'v2')) return attempt(from, to, 'preserve', 'ENOTEMPTY');
    if (to === join(f.base, 'v2')) return attempt(from, to, 'install', 'ENOTEMPTY');
    if (to === f.status) return attempt(from, to, 'status', 'EBUSY');
    return rename(from, to);
  });
  const result = await f.sync();
  assert.equal(result.ok, true);
  assert.deepEqual(counts, { reserve: 3, preserve: 3, install: 3, current: 3, status: 3 });
  assert.deepEqual(failures, []);
  assert.equal(waits.length, 10);
  assert.ok(waits.reduce((a, b) => a + b, 0) <= 10_000);
  assert.deepEqual(get(f.status), result);
  assert.equal(readRule('R-001', f.opts), 'fictional v2');
  assert.equal(read(join(f.base, 'proposals', result.proposals[0].id, 'rules/R-001.md')), 'draft');
});

test('公開できないときは旧版を維持し、削除できなかった作業場所だけを古くなってから回収する', async t => {
  const f = fixture(t);
  const first = await f.sync(), before = read(f.pointer);
  f.remote.commit = '2'.repeat(40);
  f.remote.data = bundle('v2');
  const waits = [], failures = [];
  f.opts.deps.sleepSync = ms => waits.push(ms);
  f.opts.deps.onFailure = info => failures.push(info);
  const rename = fs.renameSync, remove = fs.rmSync;
  let stage, attempts = 0, cleanups = 0;
  const locked = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to !== join(f.base, 'v2')) return rename(from, to);
    stage = from;
    attempts++;
    throw Object.assign(Error(secret + f.base), { code: 'EPERM' });
  });
  const busy = t.mock.method(fs, 'rmSync', (dir, options) => {
    if (dir !== stage) return remove(dir, options);
    cleanups++;
    throw Object.assign(Error(secret), { code: 'EBUSY' });
  });
  const result = await f.sync();
  locked.mock.restore();
  busy.mock.restore();
  assert.equal(result.reason, 'local-io-or-integrity');
  assert.deepEqual(result.detail, { stage: 'install', kind: 'EPERM' });
  assert.deepEqual(failures, [result.detail]);
  assert.deepEqual(get(f.status), result);
  assert.doesNotMatch(read(f.status), /fixture-token|fictional|orgiast-rules-copy/);
  assert.equal(result.lastSuccessAt, first.lastSuccessAt);
  assert.equal(read(f.pointer), before);
  assert.equal(readRule('R-001', f.opts), 'fictional v1');
  assert.equal(attempts, 8);
  assert.equal(waits.length, attempts - 1);
  assert.ok(waits.every(ms => ms > 0) && waits.reduce((a, b) => a + b, 0) <= 10_000);
  assert.equal(cleanups, 1);
  assert.ok(fs.existsSync(stage));
  assert.equal((await f.sync()).ok, true);
  assert.ok(fs.existsSync(stage));
  const fresh = fs.mkdtempSync(join(f.base, '.stage-'));
  const other = join(f.base, '.stage-backup');
  put(join(other, 'notes.txt'), 'keep');
  put(join(f.base, 'proposals/keep'), 'keep');
  const reserves = fs.readdirSync(f.base).filter(name => name.endsWith('.gz'));
  assert.equal(reserves.length, 2);
  for (const dir of [stage, other, ...['v1', 'v2', 'proposals', ...reserves].map(n => join(f.base, n))]) {
    fs.utimesSync(dir, 0, 0);
  }
  assert.equal((await f.sync()).changed, false);
  assert.ok(!fs.existsSync(stage));
  assert.ok(fs.existsSync(fresh));
  assert.equal(read(join(other, 'notes.txt')), 'keep');
  assert.equal(read(join(f.base, 'proposals/keep')), 'keep');
  for (const name of reserves) assert.ok(fs.existsSync(join(f.base, name)));
  assert.equal(read(join(f.base, 'v1/rules/R-001.md')), 'fictional v1');
  assert.equal(readRule('R-001', f.opts), 'fictional v2');
});

test('ファイルの ENOTEMPTY、対象外コードと不明なコードは待たずに失敗し、任意文字列を残さない', async t => {
  const f = fixture(t);
  const waits = [];
  f.opts.deps.sleepSync = ms => waits.push(ms);
  for (const code of ['ENOTEMPTY', 'ENOENT', secret]) {
    let attempts = 0;
    f.opts.deps.renameCurrent = () => {
      attempts++;
      throw Object.assign(Error(secret + f.base), { code });
    };
    const result = await f.sync();
    assert.equal(attempts, 1);
    assert.deepEqual(waits, []);
    assert.deepEqual(result.detail, { stage: 'current', kind: code === secret ? 'other' : code });
    assert.deepEqual(get(f.status), result);
    assert.doesNotMatch(read(f.status), /fixture-token|fictional|orgiast-rules-copy/);
    assert.ok(!fs.existsSync(f.pointer));
  }
});

test('待機中に検証済みの内容が変わったら公開せず、作業場所をすぐ回収する', async t => {
  const f = fixture(t);
  const rename = fs.renameSync;
  let stage, attempts = 0;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to !== join(f.base, 'v1')) return rename(from, to);
    stage = from;
    attempts++;
    throw Object.assign(Error(secret), { code: 'EBUSY' });
  });
  f.opts.deps.sleepSync = () => put(join(stage, 'INDEX.md'), 'changed');
  assert.equal((await f.sync()).ok, false);
  assert.equal(attempts, 1);
  for (const file of [stage, f.pointer, join(f.base, 'v1')]) assert.ok(!fs.existsSync(file));
});

test('ポインタの再試行待ちに別の更新が入ったら上書きしない', async t => {
  const f = fixture(t);
  await f.sync();
  const concurrent = { ...get(f.pointer), commit: '3'.repeat(40) };
  f.remote.commit = '2'.repeat(40);
  f.remote.data = bundle('v2');
  let attempts = 0;
  f.opts.deps.renameCurrent = () => {
    attempts++;
    throw Object.assign(Error(secret), { code: 'EBUSY' });
  };
  f.opts.deps.sleepSync = () => put(f.pointer, JSON.stringify(concurrent));
  assert.equal((await f.sync()).reason, 'concurrent-update');
  assert.equal(attempts, 1);
  assert.deepEqual(get(f.pointer), concurrent);
  assert.equal(readRule('R-001', f.opts), 'fictional v1');
});

test('current.json の切替直前に失敗しても旧版を使い、次回やり直せる', async t => {
  const f = fixture(t);
  await f.sync();
  const before = read(f.pointer);
  f.remote.commit = '2'.repeat(40);
  f.remote.data = bundle('v2');
  f.opts.deps.renameCurrent = file => { fs.truncateSync(file, 4); throw Error(secret); };
  assert.equal((await f.sync()).ok, false);
  assert.equal(read(f.pointer), before);
  assert.equal(readRule('R-001', f.opts), 'fictional v1');
  assert.ok(!read(f.status).includes(secret));
  delete f.opts.deps.renameCurrent;
  assert.equal((await f.sync()).ok, true);
  assert.equal(readRule('R-001', f.opts), 'fictional v2');
});

test('比較は本文のみ。タイトル、背景、出所、囲み、CRLF は差に数えず番号だけを返す', async t => {
  const f = fixture(t);
  put(join(f.repo, 'kimari/R-002.md'), 'only public');
  put(join(f.repo, 'kimari/R-003.md'), '# R-003 demo\r\n\r\n**使う場面**: example\r\n\r\nsame\r\n');
  const text = '# R-003 title\n\n**使う場面**: other\n\n~~~~~~text\nsame\n~~~~~~\n\n## 背景\n\ndemo\n\n## 出所\n\nexample\n';
  f.remote.data = bundle('v1', { 'rules/R-003.md': text, 'rules/R-012.md': 'only private' });
  await f.sync();
  assert.deepEqual(comparePrivateRules(f.opts), {
    publicOnly: { count: 1, ids: ['R-002'] }, privateOnly: { count: 1, ids: ['R-012'] },
    changed: { count: 1, ids: ['R-001'] },
  });
});

test('ローカルの実Gitで通常ファイル、UTF-8名、改行を変換せず一括取得できる', async t => {
  const { spawnSync } = await import('node:child_process');
  const f = fixture(t);
  f.opts.env = { ...process.env, GH_TOKEN: secret };
  const data = bundle('試験-1', { 'rules/R-002.md': '架空テスト\r\n' });
  // 通信だけを置換する。作業ツリーもコミットも作らず、架空のblobとtreeを一時領域に作る。
  let tree;
  f.opts.deps.spawnSync = (cmd, args, opts) => {
    if (args[2] === 'init') {
      const result = spawnSync(cmd, args, opts);
      const run = (argv, input) => {
        const r = spawnSync(cmd, argv, { ...opts, input });
        if (r.status !== 0) throw Error('local git');
        return r.stdout.toString().trim();
      };
      const paths = Object.entries(data).map(([name, text]) => [name, run(['hash-object', '-w', '--stdin'], text)]);
      function makeTree(entries) {
        const rows = [], children = new Map();
        for (const [name, id] of entries) {
          const slash = name.indexOf('/');
          if (slash < 0) rows.push('100644 blob ' + id + '\t' + name);
          else {
            const dir = name.slice(0, slash);
            if (!children.has(dir)) children.set(dir, []);
            children.get(dir).push([name.slice(slash + 1), id]);
          }
        }
        for (const [dir, child] of children) rows.push('040000 tree ' + makeTree(child) + '\t' + dir);
        return run(['mktree', '-z'], rows.join('\0') + '\0');
      }
      tree = makeTree(paths);
      return result;
    }
    if (args[2] === 'fetch') {
      put(join(opts.cwd, 'FETCH_HEAD'), tree + '\n');
      return { status: 0 };
    }
    if (args[2] === 'rev-parse') return { status: 0, stdout: Buffer.from(f.remote.commit) };
    if (args[2] === 'ls-tree') return spawnSync(cmd, args.map(arg => arg === f.remote.commit ? tree : arg), opts);
    if (args[2] === 'cat-file') return spawnSync(cmd, args, opts);
    throw Error('unexpected command');
  };
  const result = await f.sync();
  assert.equal(result.ok, true, result.reason);
  assert.equal(readRule('R-002', f.opts), '架空テスト\r\n');
});

test('取得中に編集された場合も、更新なしを返す前に復元して提案に残す', async t => {
  const f = fixture(t);
  await f.sync();
  const request = f.opts.deps.fetch;
  f.opts.deps.fetch = async (...args) => {
    put(join(f.base, 'v1/rules/R-001.md'), 'draft during request');
    return request(...args);
  };
  const result = await f.sync();
  assert.equal(result.ok, true);
  assert.deepEqual(result.proposals[0].rules, ['R-001']);
  assert.equal(readRule('R-001', f.opts), 'fictional v1');
});

test('ポインタの破損時は公開へ退避し、通信回復後に再検証する', async t => {
  const f = fixture(t);
  const first = await f.sync();
  put(f.pointer, '{"version":');
  assert.equal(rulesRoot(f.opts).source, 'public');
  f.remote.offline = true;
  assert.equal((await f.sync()).lastSuccessAt, first.lastSuccessAt);
  f.remote.offline = false;
  assert.equal((await f.sync()).ok, true);
  assert.equal(rulesRoot(f.opts).source, 'private');
});

test('非公開版のハッシュ付き版名と索引の参照を検証する', async t => {
  const f = fixture(t);
  const index = { 'INDEX.md': '[R-001](rules/R-001.md)', 'rules/R-001.md': 'demo' };
  const { files } = JSON.parse(bundle('demo', index)['manifest.json']);
  const version = '架空-' + sha256(JSON.stringify(files)).slice(0, 12);
  f.remote.data = bundle(version, index);
  assert.equal((await f.sync()).ok, true);
  f.remote.commit = '2'.repeat(40);
  f.remote.data = bundle(version, { ...index, 'rules/R-001.md': 'other' });
  assert.equal((await f.sync()).reason, 'invalid-manifest-or-content');
  f.remote.data = bundle('v2', { 'INDEX.md': '[R-002](rules/R-002.md)' });
  assert.equal((await f.sync()).reason, 'invalid-manifest-or-content');
  assert.equal(get(f.pointer).version, version);
});

test('公開ツリー内を保存先に指定しても非公開データを取得しない', async t => {
  const f = fixture(t);
  f.opts.home = f.repo;
  assert.equal((await f.sync()).reason, 'unsafe-copy-location');
  assert.equal(f.calls.length + f.processes.length, 0);
});

test('写しのディレクトリリンクは辿らず退避し、外部ファイルは変更しない', async t => {
  const f = fixture(t);
  await f.sync();
  const dir = join(f.base, 'v1/rules'), outside = join(f.base, '.outside');
  fs.renameSync(dir, outside);
  fs.symlinkSync(outside, dir, 'junction');
  assert.equal(rulesRoot(f.opts).source, 'public');
  assert.equal((await f.sync()).ok, true);
  assert.ok(fs.lstatSync(dir).isDirectory());
  assert.equal(read(join(outside, 'R-001.md')), 'fictional v1');
  assert.equal(rulesRoot(f.opts).source, 'private');
});
