#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { build } from './kimari-reader-build.mjs';
import { isEntry } from './is-entry.mjs';
import { createReclaimDirectory, removeReclaimDirectory } from './lib/reclaim-lock.mjs';

const exec = promisify(execFile);
const options = { windowsHide: true, timeout: 30_000 };
const site = 'https://orgiast-kimari-reader.vercel.app';

function acquire(lock) {
  const guard = lock + '.reclaim';
  try { createReclaimDirectory(guard); }
  catch (e) { if (e.code === 'EEXIST') return; throw e; }
  try {
    const stat = fs.lstatSync(lock, { throwIfNoEntry: false });
    if (stat) {
      if (!stat.isFile() || Date.now() - stat.mtimeMs <= 30 * 60_000) return;
      fs.unlinkSync(lock);
    }
    const owner = randomUUID();
    fs.writeFileSync(lock, owner, { flag: 'wx' });
    return () => {
      if (fs.readFileSync(lock, 'utf8') === owner) fs.unlinkSync(lock);
    };
  } finally { removeReclaimDirectory(guard); }
}

async function notify(status) {
  const body = path.join(os.tmpdir(), 'reader-' + randomUUID() + '.txt');
  fs.writeFileSync(body, '閲覧サイトの自動更新に失敗しました（' + status + '）。次回の定期処理で再試行します。', { flag: 'wx' });
  try {
    await exec(process.execPath, [fileURLToPath(new URL('./kim-inbox.mjs', import.meta.url)),
      '--add', 'info', '--source', 'kimari-reader-sync', '--body-file', body], { ...options, windowsHide: true, timeout: 90_000 });
  } finally { fs.unlinkSync(body); }
}

async function revision(repo, ref) {
  const { stdout } = await exec('git', ['rev-parse', '--verify', ref + '^{commit}'], { ...options, windowsHide: true, cwd: repo });
  return stdout.trim();
}

export async function deploy(out, run = exec, platform = process.platform) {
  const args = ['deploy', '--prod', '--yes', '--scope', 'kimkon-s-projects', '--cwd', out];
  let command = 'vercel';
  if (platform === 'win32') {
    // Node cannot exec a .cmd without cmd.exe. Resolve the npm shim's JS entry instead.
    const { stdout } = await run('where.exe', ['vercel.cmd'], options);
    const dir = path.dirname(stdout.trim().split(/\r?\n/)[0]);
    const pkg = path.join(dir, path.basename(dir) === '.bin' ? '..' : 'node_modules', 'vercel');
    const { bin } = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8'));
    args.unshift(path.resolve(pkg, typeof bin === 'string' ? bin : bin.vercel));
    command = process.execPath;
  }
  const { stdout } = await run(command, args, { ...options, timeout: 20 * 60_000 });
  // Non-TTY Vercel CLI prints a JSON summary; older versions print only the URL.
  let url = stdout.trim();
  if (url.startsWith('{')) {
    let parsed;
    try { parsed = JSON.parse(url); } catch { throw new Error('deployment URL missing'); }
    if (parsed?.status !== 'ok' || parsed?.deployment?.readyState !== 'READY') throw new Error('deployment not ready');
    url = String(parsed.deployment.url ?? '');
  }
  if (!/^https:\/\/[a-z0-9-]+\.vercel\.app\/?$/i.test(url)) throw new Error('deployment URL missing');
  return url;
}

async function verify(file, request) {
  const key = fs.readFileSync(file, 'utf8').trim();
  if (!key) return false;
  const status = async route => {
    const response = await request(site + route, { redirect: 'manual', signal: AbortSignal.timeout(20_000) });
    await response.body?.cancel();
    return response.status;
  };
  const [withKey, direct] = await Promise.all([status('/k/' + encodeURIComponent(key) + '/INDEX.md'), status('/INDEX.md')]);
  return withKey === 200 && direct === 404;
}

export async function sync({
  home = os.homedir(), repo = path.join(home, '.claude/nightly-repo'),
  out = path.join(home, '.claude/telegram-desk/reader-site'), dryRun = false,
  maskFile = process.env.KIMARI_READER_MASK_FILE || path.join(home, '.claude/private/kimari-reader-mask.json'),
  rev = revision, vercel = deploy, request = fetch, inform = notify,
} = {}) {
  out = path.resolve(out);
  const record = out + '-deploy.json';
  const result = (status, code = 0) => ({ status, code, dryRun });
  let release, failure = '同期確認失敗', code = 1;
  try {
    const head = await rev(repo, 'HEAD');
    if (head !== await rev(repo, 'refs/remotes/origin/main')) return result('同期待ち');
    failure = 'ロック失敗';
    fs.mkdirSync(path.dirname(out), { recursive: true });
    release = acquire(out + '.lock');
    if (!release) return result('実行中');
    failure = '生成失敗';
    const { changed, hash } = build({ root: repo, out, maskFile, requireMask: true, dryRun });
    let previous;
    try { previous = JSON.parse(fs.readFileSync(record, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e; }
    if (!changed && previous?.hash === hash && previous.verified !== false && !previous.retry) return result('変更なし');
    if (dryRun) return result('公開予定');
    // A repaired local file can have the same hash as the last deployment.
    // Preserve the last successful deployment but retry if this attempt fails.
    if (changed && previous?.hash === hash) {
      failure = '公開記録失敗';
      fs.writeFileSync(record, JSON.stringify({ ...previous, retry: true }) + '\n');
    }
    failure = '公開失敗';
    const url = await vercel(out);
    failure = '公開記録失敗';
    const at = new Date().toISOString();
    const save = verified => fs.writeFileSync(record, JSON.stringify({ hash, at, url, verified }) + '\n');
    save(false);
    failure = '公開後確認失敗';
    code = 3;
    if (!await verify(path.join(home, '.claude/private/kimari-reader-key.txt'), request)) throw new Error(failure);
    failure = '公開記録失敗';
    code = 1;
    save(true);
    return result('公開完了');
  } catch (error) {
    if (failure === '生成失敗' && error?.message === '名簿なし') { failure = '名簿なし'; code = 2; }
    // Child output and fetch errors can contain private URLs.
    // Notify once per failure kind every 6 hours so a 15-minute job cannot flood kim-inbox.
    const noted = out + '-notify.json';
    let last;
    try { last = JSON.parse(fs.readFileSync(noted, 'utf8')); } catch {}
    const quiet = last?.status === failure && Date.now() - Date.parse(last.at) < 6 * 3600_000;
    if (!dryRun && !quiet) try {
      await inform(failure);
      fs.writeFileSync(noted, JSON.stringify({ status: failure, at: new Date().toISOString() }) + '\n');
    } catch {}
    return result(failure, code);
  } finally {
    try { release?.(); } catch {} // A stale lock expires automatically.
  }
}

if (isEntry(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: {
      repo: { type: 'string' }, out: { type: 'string' }, json: { type: 'boolean' }, 'dry-run': { type: 'boolean' },
    } });
    const result = await sync({ repo: values.repo, out: values.out, dryRun: values['dry-run'] });
    console.log(values.json || result.dryRun ? JSON.stringify(result) : result.status);
    process.exitCode = result.code;
  } catch {
    console.error('引数または実行環境を確認してください');
    process.exitCode = 1;
  }
}
