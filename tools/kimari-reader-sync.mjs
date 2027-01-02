#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { build, folders } from './kimari-reader-build.mjs';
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
  const message = status === '同期待ち'
    ? '閲覧サイトの自動更新が3時間を超えて同期待ちです。配信元の履歴と未コミットの変更を確認してください。'
    : '閲覧サイトの自動更新に失敗しました（' + status + '）。次回の定期処理で再試行します。';
  fs.writeFileSync(body, message, { flag: 'wx' });
  try {
    await exec(process.execPath, [fileURLToPath(new URL('./kim-inbox.mjs', import.meta.url)),
      '--add', 'info', '--source', 'kimari-reader-sync', '--body-file', body], { ...options, windowsHide: true, timeout: 90_000 });
  } finally { fs.unlinkSync(body); }
}

async function git(repo, args, timeout = options.timeout) {
  const { stdout } = await exec('git', args, { windowsHide: true, cwd: repo, timeout });
  return stdout.trim();
}

const revision = (repo, ref) => git(repo, ['rev-parse', '--verify', ref + '^{commit}']);

async function isAncestor(repo, older, newer) {
  try {
    await git(repo, ['merge-base', '--is-ancestor', older, newer]);
    return true;
  } catch (error) {
    if (error.code === 1) return false;
    throw error;
  }
}

async function dirtyInputs(repo) {
  // build() also reads untracked and ignored Markdown, but only directly under each folder.
  // Checking thousands of paths on a mounted Windows drive can take over a minute.
  const paths = ['INDEX.md', 'config/rules-source.json', ...folders.map(dir => ':(glob)' + dir + '/[!.]*.md')];
  const status = await git(repo, ['--no-optional-locks', 'status', '--porcelain=v1', '--untracked-files=all',
    '--ignored', '--no-renames', '--', ...paths], 120_000);
  return status !== '';
}

function readRecord(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e; }
}

async function notifyOnce(out, status, inform, now) {
  const file = out + '-notify.json';
  let last;
  try { last = readRecord(file); } catch {}
  // Older records kept only the most recent failure.
  const byStatus = last?.byStatus ?? (last?.status ? { [last.status]: last.at } : {});
  if (now - Date.parse(byStatus[status]) < 6 * 3600_000) return;
  try {
    await inform(status);
    byStatus[status] = new Date(now).toISOString();
    fs.writeFileSync(file, JSON.stringify({ byStatus }) + '\n');
  } catch {} // A notification failure must not change the sync result.
}

async function trackWait(out, waiting, inform, now) {
  const file = out + '-wait.json';
  const since = Date.parse(readRecord(file)?.since);
  if (!waiting) {
    if (Number.isFinite(since)) fs.writeFileSync(file, '{}\n');
  } else if (!Number.isFinite(since)) {
    fs.writeFileSync(file, JSON.stringify({ since: new Date(now).toISOString() }) + '\n');
  } else if (now - since > 3 * 3600_000) {
    await notifyOnce(out, '同期待ち', inform, now);
  }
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
  home = os.homedir(), sourceHome = home, repo = path.join(home, '.claude/nightly-repo'),
  out = path.join(home, '.claude/telegram-desk/reader-site'), dryRun = false,
  maskFile = process.env.KIMARI_READER_MASK_FILE || path.join(home, '.claude/private/kimari-reader-mask.json'),
  rev = revision, dirty = dirtyInputs, vercel = deploy, request = fetch, inform = notify, now = Date.now,
} = {}) {
  out = path.resolve(out);
  const record = out + '-deploy.json';
  let summary;
  const result = (status, code = 0) => ({ status, code, dryRun, ...summary });
  let release, failure = 'ロック失敗', code = 1;
  try {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    release = acquire(out + '.lock');
    if (!release) return result('実行中');
    failure = '同期確認失敗';
    const head = await rev(repo, 'HEAD');
    const main = await rev(repo, 'refs/remotes/origin/main');
    const previous = readRecord(record);
    let waiting = (head !== main && !await isAncestor(repo, head, main))
      || (previous?.commit && head !== previous.commit && await isAncestor(repo, head, previous.commit))
      || await dirty(repo);
    let generated, unchanged;
    if (!waiting) {
      failure = '生成失敗';
      generated = build({ root: repo, out, maskFile, requireMask: true, reportSource: true, dryRun, home: sourceHome, now });
      const { source, version, counts, reason } = generated;
      summary = { source, version, counts, ...(reason && { reason }) };
      unchanged = !generated.changed && previous?.hash === generated.hash && previous.verified !== false && !previous.retry;
      // The output lock does not prevent checkout or edits in the source worktree.
      failure = '同期確認失敗';
      if (!unchanged && !dryRun) waiting = await dirty(repo) || head !== await rev(repo, 'HEAD');
    }
    if (!dryRun) await trackWait(out, waiting, inform, now());
    if (waiting) return result('同期待ち');
    if (unchanged) return result('変更なし');
    if (dryRun) return result('公開予定');
    const { changed, hash, source, version } = generated;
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
    const save = verified => fs.writeFileSync(record, JSON.stringify({ hash, commit: head, at, url, verified, source, version }) + '\n');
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
    if (!dryRun) await notifyOnce(out, failure, inform, now());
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
    const result = await sync({ repo: values.repo, out: values.out, dryRun: values['dry-run'],
      sourceHome: process.env.ORGIAST_HOME || undefined });
    const detail = result.reason ? '（公開版を使用・' + result.reason + '）' : '';
    console.log(values.json || result.dryRun ? JSON.stringify(result) : result.status + detail);
    process.exitCode = result.code;
  } catch {
    console.error('引数または実行環境を確認してください');
    process.exitCode = 1;
  }
}
