#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { main as boardCache } from './board-cache.mjs';
import { syncPrivateRules } from './private-rules-sync.mjs';
import { checkout } from './lib/private-rules-worktree.mjs';
import { SyncFailure } from './lib/private-rules-fetch.mjs';
import { privateRepo, publicRepo, regularFile, sha256, sourceConfig } from './lib/rules-source.mjs';
import { reports, readJson, writeAtomic } from './lib/watch-files.mjs';
import { acquireLock } from './lib/progress-file-lock.mjs';
import { createReclaimDirectory, removeReclaimDirectory } from './lib/reclaim-lock.mjs';

const { join } = path;
const idPattern = /^R-\d{3,}$/;
const sorted = ids => [...new Set(ids)].sort((a, b) => Number(a.slice(2)) - Number(b.slice(2)));
const iso = () => new Date().toISOString();
const stops = {
  '判断が必要': 'そのまま反映できない変更があります',
  '本文が50件超変更': '本文の変更が50件を超えました',
  '有効な番号が5件以上減少': '有効な決まりが5件以上減りました',
  '番号が1割以上減少': '決まりの番号が1割以上減りました',
};

// 公開側が ~/.claude/nightly-repo なら、写しと専用ツリーはその隣に置く。
function outsidePublic(dir, repo = publicRepo) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const rel = path.relative(fs.realpathSync.native(repo), fs.realpathSync.native(dir));
  if (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)) throw Error();
  return dir;
}

function acquire(file) {
  const guard = file + '.reclaim';
  try { createReclaimDirectory(guard); }
  catch (e) { if (e.code === 'EEXIST') return null; throw e; }
  try { return acquireLock(file); }
  finally { removeReclaimDirectory(guard); }
}

async function boardSnapshot(dir, read) {
  const load = () => {
    const meta = readJson(join(dir, 'meta.json'), {});
    const age = Date.now() - Date.parse(meta.fetchedAt);
    if (!(age >= 0 && age < 86400000)) return;
    const rows = readJson(join(dir, '決まり.json'));
    if (!Array.isArray(rows) || rows.length !== meta.rowCounts?.決まり ||
        sha256(JSON.stringify(rows)) !== meta.hashes?.決まり) return;
    // 30分周期が数秒早まっただけで1回分を飛ばさないよう、再利用は半周期まで。
    const elapsed = Date.now() - Date.parse(meta.lastCheckAt ?? meta.fetchedAt);
    return { rows, meta, fresh: meta.ok === true && elapsed >= 0 && elapsed < 15 * 60_000 };
  };
  let cached;
  try { cached = load(); } catch { /* 壊れたタブは再取得する */ }
  if (!cached?.fresh) {
    read ??= (await import('./lib/sheets-dwd.mjs')).sheetsGet;
    await boardCache(cached ? ['refresh'] : ['refresh', '--force'], {
      dir, log() {},
      async read(...args) {
        try { return await read(...args); }
        catch { throw Error('作戦ボードを取得できません'); }
      },
    });
    // refresh は取得失敗時にも正常終了し、以前のタブを残す。
    cached = load();
    if (!cached?.fresh) throw Error();
  }
  return cached;
}

// 現行の一覧は差なし・反映対象あり・要判断とも終了値 0。要判断と反映対象は併存する。
// 出力仕様が変わった場合は推測で書かない。版名や自由記述から番号を拾わない。
function parseReport(output) {
  const lines = output.trimEnd().split(/\r?\n/);
  if (!lines.shift()?.startsWith('ボード ') || lines.shift() !== '一覧のみ（書き込みなし）') throw Error();
  const report = {};
  for (const label of ['増えた', '変わった', '取下げ', '消えた', '空欄', '公開側のみ', '反映対象']) {
    const [key, count, ...ids] = lines.shift().trim().split(/ +/);
    if (key !== label || String(ids.length) !== count || !ids.every(id => idPattern.test(id))) throw Error();
    report[label] = ids;
  }
  const summary = lines.shift();
  if (summary !== '要判断 ' + lines.length) throw Error();
  const review = lines.map(line => line.split(' ')[0]);
  if (!review.every(id => idPattern.test(id))) throw Error();
  const ids = sorted([...Object.values(report).flat(), ...review]);
  const blocked = review.length || report.取下げ.length || report.消えた.length || report.空欄.length || report.公開側のみ.length;
  if (!blocked && ids.join() !== sorted(report.反映対象).join()) throw Error();
  return { ids, blocked };
}

function preview(work, args, rows) {
  try { return parseReport(work.node(args)); }
  catch (error) {
    if (!(error instanceof SyncFailure) || error.message !== 'large-drop') throw error;
    // 1割減のときは一覧を出す前に終了する。エラー文は保存せず消えた番号を照合する。
    const current = new Set(rows.slice(2).map(row => row[0]));
    const missing = Object.keys(baseline(work.dir).bodies).filter(id => idPattern.test(id) && !current.has(id));
    return { ids: sorted(missing), blocked: true, reason: '番号が1割以上減少' };
  }
}

function baseline(dir) {
  const files = JSON.parse(regularFile(join(dir, 'manifest.json'))).files;
  const active = Object.keys(files).filter(name => /^rules\/R-\d+\.md$/.test(name)).length;
  const state = join(dir, 'config/import-state.json');
  const bodies = fs.existsSync(state) ? JSON.parse(regularFile(state)).bodies :
    Object.fromEntries(JSON.parse(regularFile(join(dir, 'sources/board/決まり.json'))).slice(2)
      .map(([id, , body]) => [id, sha256(body)]));
  if (!Object.keys(bodies).length) throw Error();
  return { files, active, bodies };
}

function safety(before, next) {
  if (before.active - next.active >= 5) return '有効な番号が5件以上減少';
  const ids = new Set([...Object.keys(before.bodies), ...Object.keys(next.bodies)]);
  if ([...ids].filter(id => before.bodies[id] !== next.bodies[id]).length > 50) return '本文が50件超変更';
}

function inform(base, message, key) {
  const body = join(base, '.notice-' + randomUUID());
  fs.writeFileSync(body, message, { flag: 'wx', mode: 0o600 });
  try {
    const result = spawnSync(process.execPath, [join(import.meta.dirname, 'kim-inbox.mjs'),
      '--add', 'info', '--source', 'private-rules-update', '--dedupe-key', key, '--body-file', body],
    { windowsHide: true, timeout: 90_000, stdio: 'ignore' });
    if (result.status !== 0) throw Error();
  } finally { fs.unlinkSync(body); }
}

async function record(base, status, notify) {
  const file = join(base, 'update-status.json');
  const tracker = join(base, '.update-notify.json');
  let state;
  if (status.result === '成功') status.lastSuccessAt = status.at;
  writeAtomic(file, status);
  if (status.result === '成功') {
    fs.rmSync(tracker, { force: true });
    return;
  }
  try { state = readJson(tracker); } catch {}
  const { reason } = status;
  const count = state?.reason === reason ? state.count + 1 : 1;
  const next = { reason, count, sent: state?.sent ?? [], key: state?.key ?? randomUUID() };
  writeAtomic(tracker, next);
  if ((!stops[reason] && count < 3) || next.sent.includes(reason)) return;
  const numbers = status.numbers.slice(0, 5).join('、') + (status.numbers.length > 5 ? ' ほか' : '');
  const message = stops[reason]
    ? '決まりの自動更新を止めました。' + stops[reason] + '。\nAI側で確認します。対応は不要です。' + numbers
    : '決まりの自動更新が続けて失敗しています。\n' + reason + '。次回も自動で試します。';
  try { await notify(base, message, 'private-rules-update-' + next.key + '-' + reason); }
  catch { return; } // 結果は保持し、次回に同じキーで通知を再試行する。
  next.sent.push(reason);
  writeAtomic(tracker, next);
}

async function run(config, options, status) {
  const { base } = config;
  const { env = process.env, dryRun } = options;
  const finish = (result, reason) => Object.assign(status, { result, reason });
  let failure = '非公開の保存先を確認できません';
  let stage = 'checkout', detail;
  const deps = {
    ...options.deps,
    onFailure(info) {
      detail = info;
      if (!info || dryRun) return;
      // 待機・一時ファイルの回収より先に専用ツリー外へ残す。通知回数は最後に一度だけ数える。
      try { writeAtomic(join(base, 'update-status.json'), { ...status, at: iso(), reason: failure, detail }); }
      catch { /* 一時的なロックで元の失敗を失わない。終了時に record で再度保存する。 */ }
    },
  };
  try {
    if (config.repo !== privateRepo) throw Error();
    const work = await checkout({ base, env, deps });
    failure = '作戦ボードを取得できません';
    stage = 'board';
    const cache = outsidePublic(env.BOARD_CACHE_DIR || join(reports, 'board-cache'), options.repo);
    const { rows, meta } = await boardSnapshot(cache, deps.read);
    // 他の定期処理がキャッシュを更新しても、一覧と書き込みで同じ版を読む。
    // 中断時に残っても、次回の専用ツリーの初期化で回収できる場所に置く。
    const snapshot = fs.mkdtempSync(join(work.dir, '.update-board-'));
    let before;
    try {
      writeAtomic(join(snapshot, 'meta.json'), { fetchedAt: meta.fetchedAt, ok: true });
      writeAtomic(join(snapshot, '決まり.json'), rows);
      const args = ['tools/import-board.mjs', '--board', snapshot];
      failure = '変更内容を確認できません';
      stage = 'import';
      const { ids, blocked, reason } = preview(work, args, rows);
      status.numbers = ids;
      if (blocked) return finish('停止', reason ?? '判断が必要');
      if (ids.length) {
        before = baseline(work.dir);
        const incoming = rows.slice(2);
        const stop = safety(before, {
          active: incoming.filter(row => !/^(取下げ|予約)/.test(row[5])).length,
          bodies: Object.fromEntries(incoming.map(([id, , body]) => [id, sha256(body ?? '')])),
        });
        if (stop) return finish('停止', stop);
        if (dryRun) return finish('確認済み', '変更あり');
        failure = '変更を取り込めません';
        work.node([...args, '--write']);
      }
    } finally {
      fs.rmSync(snapshot, { recursive: true, force: true });
    }
    if (before) {
      failure = '取り込み後の検査に失敗しました';
      stage = 'check';
      work.node(['tools/check.mjs']);
      stage = 'test';
      work.node(['--test']);
      const after = safety(before, baseline(work.dir));
      if (after) return finish('停止', after);
      failure = '予定外の変更があります';
      stage = 'git-commit';
      const revision = work.commit(before.files);
      failure = '非公開の保存先へ反映できません';
      stage = 'git-push';
      await work.push(revision);
    }
    if (dryRun) return finish('確認済み', '変更なし');
    failure = '手元の写しを更新できません';
    stage = 'sync';
    detail = undefined;
    if (!(await (deps.sync ?? syncPrivateRules)({ ...options, deps })).ok) throw Error();
    return finish('成功', status.numbers.length ? '更新完了' : '変更なし');
  } catch (error) {
    if (error instanceof SyncFailure) {
      if (error.message === 'large-drop') return finish('停止', '番号が1割以上減少');
      if (error.message === 'advanced') failure = '先に別の更新がありました';
      if (error.message === 'wrong-origin') failure = '保存先が予定と違います';
      if (error.message === 'not-private') failure = '保存先が非公開ではありません';
      if (error.message === 'no-credential') failure = '保存先に接続するための情報がありません';
    }
    status.detail = (error instanceof SyncFailure && error.diagnostic) || detail || { stage, kind: 'other' };
    return finish('未確認', failure);
  }
}

export async function updatePrivateRules(options = {}) {
  const status = { at: iso(), result: '未確認', reason: '設定を確認できません', numbers: [], lastSuccessAt: null };
  let release;
  try {
    const config = sourceConfig(options);
    if (!config.selected) return { result: '対象外' };
    const { base } = config;
    outsidePublic(path.dirname(base), options.repo);
    outsidePublic(base, options.repo);
    if (!fs.lstatSync(base).isDirectory()) throw Error();
    release = acquire(join(base, '.update.lock'));
    if (!release) return { result: '実行中' };
    let prior;
    try { prior = readJson(join(base, 'update-status.json'))?.lastSuccessAt; } catch {}
    if (Number.isFinite(Date.parse(prior))) status.lastSuccessAt = new Date(prior).toISOString();
    await run(config, options, status);
    status.at = iso();
    if (!options.dryRun) await record(base, status, options.deps?.notify ?? inform);
  } catch {
    if (release) {
      status.result = '未確認';
      status.reason = '結果を記録できません';
    }
  } finally {
    try { release?.(); } catch {}
  }
  return status;
}

if (isEntry(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, json: { type: 'boolean' } } });
    const status = await updatePrivateRules({ dryRun: values['dry-run'] });
    console.log(values.json ? JSON.stringify(status) : [status.result, status.reason].filter(Boolean).join(' '));
    if (['未確認', '停止'].includes(status.result)) process.exitCode = 1;
  } catch {
    console.error('引数を確認してください');
    process.exitCode = 1;
  }
}
