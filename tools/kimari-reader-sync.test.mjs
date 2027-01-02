import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deploy, sync } from './kimari-reader-sync.mjs';
import { main as register } from './register-kimari-reader-sync.mjs';

function fixture(t, { realGit = false } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'reader sync '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const repo = path.join(home, 'repo');
  const out = path.join(home, '.claude/telegram-desk/reader-site');
  const dir = path.join(home, '.claude/private');
  fs.mkdirSync(repo);
  fs.mkdirSync(dir, { recursive: true });
  const maskFile = path.join(dir, 'kimari-reader-mask.json');
  const key = randomUUID();
  fs.writeFileSync(path.join(dir, 'kimari-reader-key.txt'), key + '\n');
  fs.writeFileSync(maskFile, '["対象語"]');
  fs.writeFileSync(path.join(repo, 'INDEX.md'), '対象語');
  const git = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true, encoding: 'utf8' }).trim();
  const commit = () => {
    git('add', 'INDEX.md', 'kimari');
    git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false',
      'commit', '-qm', 'test');
    return git('rev-parse', 'HEAD');
  };
  if (realGit) {
    git('init', '-q');
    fs.mkdirSync(path.join(repo, 'kimari'));
    fs.writeFileSync(path.join(repo, 'kimari/a.md'), '本文');
    git('update-ref', 'refs/remotes/origin/main', commit());
  }
  const calls = [], requests = [], notices = [];
  const url = 'https://sample-preview.vercel.app';
  const run = async (overrides = {}) => {
    const result = await sync({ home, repo, maskFile, ...(realGit ? {} : { rev: () => 'same', dirty: () => false }),
      vercel: async dest => { calls.push(dest); return url; },
      request: async (address, opts) => {
        requests.push([address, opts.redirect]);
        return { status: address.includes(key) ? 200 : 404 };
      },
      inform: async message => notices.push(message), ...overrides });
    const output = JSON.stringify([result, notices]);
    assert.ok(!output.includes(key) && !output.includes('https://'));
    return result;
  };
  return { home, repo, out, key, url, calls, requests, notices, run, maskFile, git, commit,
    record: () => JSON.parse(fs.readFileSync(out + '-deploy.json', 'utf8')) };
}

test('同期待ちは生成・通知なし。名簿なしは終了2で止まり、通知失敗でも維持する', async t => {
  const f = fixture(t);
  const maskFile = path.join(f.home, 'missing');
  assert.equal((await f.run({ dirty: () => true, maskFile })).status, '同期待ち');
  assert.equal(f.notices.length, 0);
  assert.deepEqual(await f.run({ maskFile }), { code: 2, status: '名簿なし', dryRun: false });
  assert.deepEqual(f.notices, ['名簿なし']);
  assert.equal((await f.run({ maskFile, inform: () => { throw Error(); } })).code, 2);
  assert.equal(fs.existsSync(f.out), false);
  assert.equal(f.calls.length, 0);
});

test('HEAD が main と同一でも、別作業の fetch で main だけ進んでも公開できる', async t => {
  const f = fixture(t, { realGit: true });
  const first = f.git('rev-parse', 'HEAD');
  assert.equal((await f.run()).status, '公開完了');
  assert.equal(f.record().commit, first);
  fs.writeFileSync(path.join(f.repo, 'INDEX.md'), '更新');
  const next = f.commit();
  assert.deepEqual(await f.run(), { status: '同期待ち', code: 0, dryRun: false });
  assert.equal(f.record().commit, first);
  assert.equal(f.calls.length, 1);
  fs.writeFileSync(path.join(f.repo, 'INDEX.md'), 'さらに更新');
  f.git('update-ref', 'refs/remotes/origin/main', f.commit());
  f.git('checkout', '-q', '--detach', next);
  assert.equal((await f.run()).status, '公開完了');
  assert.equal(f.record().commit, next);
  assert.equal(fs.readFileSync(path.join(f.out, 'public/INDEX.md'), 'utf8'), '更新');
  assert.equal(f.calls.length, 2);
  assert.deepEqual(f.notices, []);
});

test('公開後の確認前でも古い HEAD への巻き戻しを防ぎ、同じ版の再試行と旧形式を通す', async t => {
  const f = fixture(t, { realGit: true });
  const first = f.git('rev-parse', 'HEAD');
  fs.writeFileSync(path.join(f.repo, 'INDEX.md'), '新版');
  const next = f.commit();
  f.git('update-ref', 'refs/remotes/origin/main', next);
  assert.equal((await f.run({ request: () => ({ status: 404 }) })).code, 3);
  const record = f.record();
  assert.equal(record.commit, next);
  f.git('checkout', '-q', '--detach', first);
  assert.equal((await f.run()).status, '同期待ち');
  assert.deepEqual(f.record(), record);
  assert.equal(fs.readFileSync(path.join(f.out, 'public/INDEX.md'), 'utf8'), '新版');
  assert.equal(f.calls.length, 1);
  f.git('checkout', '-q', '--detach', next);
  assert.equal((await f.run()).status, '公開完了');
  f.git('checkout', '-q', '--detach', first);
  assert.equal((await f.run()).status, '同期待ち');
  fs.writeFileSync(f.out + '-deploy.json', JSON.stringify({ ...f.record(), commit: undefined }));
  assert.equal((await f.run()).status, '公開完了');
  assert.equal(f.record().commit, first);
  assert.equal(f.calls.length, 3);
});

test('merge-base の失敗は祖先でない場合と区別し、同期確認失敗を通知する', async t => {
  const f = fixture(t, { realGit: true });
  const rev = (_, ref) => ref === 'HEAD' ? f.git('rev-parse', ref) : '0'.repeat(40);
  assert.deepEqual(await f.run({ rev }), { status: '同期確認失敗', code: 1, dryRun: false });
  assert.deepEqual(f.notices, ['同期確認失敗']);
  assert.equal(fs.existsSync(f.out + '-wait.json'), false);
  assert.equal(f.calls.length, 0);
});

test('同期待ちが3時間を超えたら通知し、他の失敗を挟んでも同種は6時間に1回', async t => {
  const f = fixture(t);
  const start = Date.now();
  const wait = ms => f.run({ dirty: () => true, now: () => start + ms });
  const hour = 3600_000;
  for (const ms of [0, hour, 3 * hour]) assert.equal((await wait(ms)).status, '同期待ち');
  assert.deepEqual(f.notices, []);
  await wait(3 * hour + 1);
  assert.deepEqual(f.notices, ['同期待ち']);
  await f.run({ rev: () => { throw Error(); }, now: () => start + 4 * hour });
  await wait(9 * hour);
  assert.deepEqual(f.notices, ['同期待ち', '同期確認失敗']);
  await wait(9 * hour + 1);
  assert.deepEqual(f.notices, ['同期待ち', '同期確認失敗', '同期待ち']);
  assert.equal(f.calls.length, 0);
});

test('dry-run は待ちの開始・解消・通知をせず、変更なしで解消した後は最初から計る', async t => {
  const f = fixture(t);
  const start = Date.now();
  const run = (hours, dirty, dryRun = false) => f.run({ dirty: () => dirty, dryRun, now: () => start + hours * 3600_000 });
  assert.equal((await run(0, true, true)).status, '同期待ち');
  assert.equal(fs.existsSync(f.out + '-wait.json'), false);
  await run(1, true);
  assert.equal((await run(2, false)).status, '公開完了');
  await run(3, true);
  const since = () => JSON.parse(fs.readFileSync(f.out + '-wait.json', 'utf8')).since;
  assert.equal(Date.parse(since()), start + 3 * 3600_000);
  assert.equal((await run(7, true, true)).status, '同期待ち');
  assert.equal((await run(7, false, true)).status, '変更なし');
  assert.equal(Date.parse(since()), start + 3 * 3600_000);
  assert.equal(fs.existsSync(f.out + '-notify.json'), false);
  assert.equal((await run(7, false)).status, '変更なし');
  assert.equal(since(), undefined);
  assert.equal((await run(8, true)).status, '同期待ち');
  assert.deepEqual(f.notices, []);
  assert.equal(f.calls.length, 1);
});

test('配信元の未ステージ・ステージ済み・未追跡・無視対象の変更だけを止める', async t => {
  const f = fixture(t, { realGit: true });
  const put = (file, body) => fs.writeFileSync(path.join(f.repo, file), body);
  put('other.md', '対象外');
  put('kimari/data.json', '{}');
  fs.mkdirSync(path.join(f.repo, 'config'));
  put('config/rules-source.json', '{"readerEnabled":true}');
  assert.equal((await f.run()).status, '同期待ち');
  fs.renameSync(path.join(f.repo, 'config/rules-source.json'), path.join(f.repo, 'config/other.json'));
  assert.equal((await f.run({ dryRun: true })).status, '公開予定');
  fs.mkdirSync(path.join(f.repo, 'kimari/sub'));
  put('kimari/sub/note.md', '対象外');
  for (const dir of ['portable-knowhow', 'protocols', 'rules']) {
    fs.mkdirSync(path.join(f.repo, dir));
    put(dir + '/draft.md', '未追跡');
    assert.equal((await f.run()).status, '同期待ち', dir);
    fs.renameSync(path.join(f.repo, dir, 'draft.md'), path.join(f.repo, dir, 'draft.txt'));
  }
  assert.equal(f.calls.length, 0);
  assert.equal((await f.run()).status, '公開完了');
  put('INDEX.md', '作業中');
  assert.equal((await f.run()).status, '同期待ち');
  put('INDEX.md', '対象語');
  put('kimari/a.md', '作業中');
  f.git('add', 'kimari/a.md');
  assert.equal((await f.run()).status, '同期待ち');
  put('kimari/a.md', '本文');
  f.git('add', 'kimari/a.md');
  assert.equal((await f.run()).status, '変更なし');
  put('kimari/new.md', '未追跡');
  assert.equal((await f.run()).status, '同期待ち');
  put('.gitignore', 'kimari/new.md\n');
  assert.equal((await f.run()).status, '同期待ち');
  assert.equal(f.calls.length, 1);
  assert.equal(fs.existsSync(path.join(f.out, 'public/kimari/new.md')), false);
});

test('生成中の掲載ファイル変更や HEAD の移動を検出したら見送り、安定したら公開する', async t => {
  const f = fixture(t);
  let checks = 0;
  assert.equal((await f.run({ dirty: () => ++checks > 1 })).status, '同期待ち');
  let reads = 0;
  assert.equal((await f.run({ rev: (_, ref) => ref === 'HEAD' && ++reads > 1 ? 'moved' : 'same' })).status, '同期待ち');
  assert.equal(f.calls.length, 0);
  assert.equal(fs.existsSync(f.out + '-deploy.json'), false);
  assert.equal((await f.run()).status, '公開完了');
  assert.equal(f.calls.length, 1);
});

test('公開成功後のみ省略し、破損は修復して再公開する。引き継ぎは非公開', async t => {
  const f = fixture(t);
  assert.equal((await f.run()).status, '公開完了');
  const record = f.record();
  const read = file => fs.readFileSync(path.join(f.out, file), 'utf8');
  assert.equal(record.hash, read('.build-hash').trim());
  assert.equal(record.url, f.url);
  assert.ok(Date.parse(record.at) && record.verified);
  assert.equal(read('public/INDEX.md'), '（名前）');
  assert.match(read('HANDOVER.md'), /READER_KEY/);
  assert.ok(!read('HANDOVER.md').includes(f.key));
  assert.ok(!fs.existsSync(path.join(f.out, 'public/HANDOVER.md')));
  assert.doesNotMatch(read('public/index.txt'), /HANDOVER/);
  const base = 'https://orgiast-kimari-reader.vercel.app';
  assert.deepEqual(f.requests, [[base + '/k/' + f.key + '/INDEX.md', 'manual'], [base + '/INDEX.md', 'manual']]);
  assert.equal((await f.run()).status, '変更なし');
  assert.equal(f.requests.length, 2);
  fs.writeFileSync(path.join(f.out, 'public/INDEX.md'), '破損');
  assert.equal((await f.run()).status, '公開完了');
  assert.deepEqual(f.calls, [f.out, f.out]);
  assert.deepEqual(f.notices, []);
});

test('公開失敗と確認失敗の後は生成差分がなくても再試行し、例外のURLを漏らさない', async t => {
  const f = fixture(t);
  const fail = () => { throw Error(f.url + '/k/' + f.key); };
  assert.equal((await f.run({ vercel: fail })).code, 1);
  assert.ok(!fs.existsSync(f.out + '-deploy.json'));
  for (const request of [fail, () => ({ status: 200 }), () => ({ status: 404 })]) {
    assert.equal((await f.run({ request })).code, 3);
    assert.equal(f.record().verified, false);
  }
  // Same failure kind within 6 hours is notified once (公開失敗 1 + 公開後確認失敗 1).
  assert.deepEqual(f.notices, ['公開失敗', '公開後確認失敗']);
  assert.equal((await f.run()).status, '公開完了');
  assert.equal(f.calls.length, 4);
});

test('同時実行を避け、30分を超えたロックは回収する', async t => {
  const f = fixture(t);
  const lock = f.out + '.lock';
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  fs.writeFileSync(lock, 'busy');
  assert.equal((await f.run()).status, '実行中');
  assert.equal(fs.readFileSync(lock, 'utf8'), 'busy');
  assert.equal(f.calls.length, 0);
  const old = new Date(Date.now() - 31 * 60_000);
  fs.utimesSync(lock, old, old);
  assert.equal((await f.run()).status, '公開完了');
  assert.ok(!fs.existsSync(lock));
});

test('dry-run は生成物・公開記録を更新せず、外部に通信しない', async t => {
  const f = fixture(t);
  assert.equal((await f.run({ dryRun: true })).status, '公開予定');
  assert.ok(!fs.existsSync(f.out) && !fs.existsSync(f.out + '-deploy.json'));
  assert.deepEqual([f.calls, f.requests, f.notices], [[], [], []]);
  await f.run();
  assert.equal((await f.run({ dryRun: true })).status, '変更なし');
});

test('CLI はローカルの origin/main と照合し、dry-run だけでも JSON を出す', t => {
  const f = fixture(t, { realGit: true });
  const stdout = execFileSync(process.execPath, [fileURLToPath(new URL('./kimari-reader-sync.mjs', import.meta.url)),
    '--repo', f.repo, '--out', f.out, '--dry-run'], { windowsHide: true, env: { ...process.env, KIMARI_READER_MASK_FILE: f.maskFile }, encoding: 'utf8' });
  assert.ok(!stdout.includes(f.key) && !stdout.includes('https://'));
  const result = JSON.parse(stdout);
  assert.equal(result.status, '公開予定');
  assert.equal(result.source, 'public');
  assert.equal(result.version, null);
  assert.deepEqual(result.counts, { adopted: 0, changed: 0, held: 0, generalized: 0, publicOnly: 0, privateOnly: 0 });
});

test('Windows は vercel.cmd と同じ npm パッケージをシェルなしで起動する', async t => {
  const f = fixture(t);
  const pkg = path.join(f.home, 'node_modules/vercel');
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(pkg, 'package.json'), '{"bin":{"vercel":"bin.js"}}');
  const run = async (cmd, args, opts) => {
    assert.ok(!opts.shell);
    assert.equal(opts.windowsHide, true);
    if (cmd === 'where.exe') {
      assert.deepEqual(args, ['vercel.cmd']);
      return { stdout: path.join(f.home, 'vercel.cmd') + '\r\n' };
    }
    assert.equal(cmd, process.execPath);
    assert.deepEqual(args, [path.join(pkg, 'bin.js'), 'deploy', '--prod', '--yes', '--scope', 'kimkon-s-projects', '--cwd', f.out]);
    return { stdout: f.url + '\n' };
  };
  assert.equal(await deploy(f.out, run, 'win32'), f.url);
});

test('非TTYの Vercel CLI が返す JSON から公開URLを読み、READY 以外は失敗にする', async t => {
  const f = fixture(t);
  const json = state => async () => ({ stdout: JSON.stringify({ status: 'ok',
    deployment: { url: f.url, readyState: state }, next: [] }, null, 2) });
  assert.equal(await deploy(f.out, json('READY'), 'linux'), f.url);
  await assert.rejects(deploy(f.out, json('ERROR'), 'linux'), /not ready/);
  await assert.rejects(deploy(f.out, async () => ({ stdout: '{broken' }), 'linux'), /URL missing/);
});

test('登録は Windows の 000 のみ。PowerShell はスタブで置換する', () => {
  const calls = [];
  const spawnImpl = (...args) => { calls.push(args); return { status: 0, stdout: '登録スタブ' }; };
  for (const [label, platform] of [['other', 'win32'], ['kim-PC', 'linux'], ['kim-PC', 'win32']]) {
    assert.equal(register({ label, platform, spawnImpl }), 0);
  }
  assert.equal(calls.length, 1);
  assert.match(calls[0][1].at(-1), /register-kimari-reader-sync\.ps1$/);
});

test('同じ hash への修復直後に公開が失敗しても、次回の公開を省略しない', async t => {
  const f = fixture(t);
  await f.run();
  fs.writeFileSync(path.join(f.out, 'public/INDEX.md'), '破損');
  assert.equal((await f.run({ vercel: () => { throw Error(); } })).code, 1);
  assert.equal((await f.run()).status, '公開完了');
  assert.equal((await f.run()).status, '変更なし');
});
