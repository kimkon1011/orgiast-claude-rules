#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { isEntry } from './is-entry.mjs';
import { cleanupStaleTemps, fetchPrivateRules, removeTemp, SyncFailure } from './lib/private-rules-fetch.mjs';
import { failed } from './lib/private-rules-failure.mjs';
import { renameWithRetry } from './lib/rename-retry.mjs';
import { privateRepo, publicRepo, sourceConfig, directoryFiles, readCopy, readCurrent, regularFile, verifyCopy } from './lib/rules-source.mjs';

const join = path.join;
const exists = file => fs.lstatSync(file, { throwIfNoEntry: false }) !== undefined;
const json = value => JSON.stringify(value, null, 2) + '\n';
const write = (file, bytes) => fs.writeFileSync(file, bytes, { flag: 'wx', mode: 0o600, flush: true });

function directory(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!fs.lstatSync(dir).isDirectory()) throw new SyncFailure('unsafe-directory');
  return dir;
}

const renameCodes = new Set(['EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY', 'ENOENT', 'EEXIST', 'ENOSPC', 'EXDEV', 'EIO']);

function copyRenamer(deps = {}) {
  // 共通処理の待機は1回最大1秒。控え・復元・公開・状態保存を合わせても10秒以内。
  let retriesLeft = 10;
  return function rename(from, to, stage, recheck) {
    try {
      renameWithRetry(from, to, {
        fsImpl: stage === 'current' && deps.renameCurrent ? { renameSync: deps.renameCurrent } : fs,
        directory: stage === 'install' || stage === 'preserve-edits',
        attempts: Math.min(8, retriesLeft + 1),
        sleep: deps.sleepSync,
        beforeRetry() {
          retriesLeft--;
          recheck?.();
        },
      });
    } catch (error) {
      if (error instanceof SyncFailure) throw error;
      const code = error?.code;
      const failure = failed(deps, 'local-io-or-integrity', stage, renameCodes.has(code) ? code : 'other');
      failure.detail = failure.diagnostic;
      throw failure;
    }
  };
}

function replace(file, bytes, rename, stage, recheck) {
  const temp = file + '.' + randomUUID() + '.tmp';
  write(temp, bytes);
  rename(temp, file, stage, () => {
    if (!regularFile(temp).equals(Buffer.from(bytes))) throw Error();
    recheck?.();
  });
}

// 手元の編集と通信断が重なっても戻せるよう、読み取り用の写しとは別に検証済みの控えを保持。
const reserve = (base, info) => join(base, '.verified-' + info.manifestSha256 + '.gz');

function recover(base, info) {
  const entries = JSON.parse(gunzipSync(regularFile(reserve(base, info))));
  const copy = new Map(entries.map(([name, text]) => [name, Buffer.from(text)]));
  verifyCopy(copy, info);
  return copy;
}

function saveReserve(base, info, contents, rename) {
  const entries = [...contents].map(([name, bytes]) => [name, bytes.toString('utf8')]);
  replace(reserve(base, info), gzipSync(JSON.stringify(entries)), rename, 'reserve');
  recover(base, info);
}

// 一覧に本文や任意のファイル名を載せない。控えと同じIDの索引に変更したR番号だけを記録。
function preserveEdits(base, destination, contents, rename, recheck) {
  const dir = directory(join(base, 'proposals'));
  const id = randomUUID();
  let rules = [];
  try {
    const local = directoryFiles(destination);
    const names = new Set([...contents.keys(), ...local.keys()]);
    rules = [...names].filter(name => /^rules\/R-\d+\.md$/.test(name) &&
      (!local.has(name) || !contents.get(name)?.equals(local.get(name)))).map(name => name.slice(6, -3));
  } catch { /* リンクなど、安全に読めないものも木ごと退避する */ }
  write(join(dir, id + '.json'), json(rules));
  rename(destination, join(dir, id), 'preserve-edits', recheck);
}

function install(base, info, contents, rename) {
  const destination = join(base, info.version);
  const stage = fs.mkdtempSync(join(base, '.stage-'));
  try {
    for (const [name, bytes] of contents) {
      const file = join(stage, name);
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 });
    }
    const verifyStage = () => readCopy(stage, info);
    verifyStage();
    // 手書き、追加ファイル、壊れた manifest も含め、元の木を丸ごと残す。
    if (exists(destination)) preserveEdits(base, destination, contents, rename, verifyStage);
    rename(stage, destination, 'install', verifyStage);
  } catch (error) {
    removeTemp(stage);
    throw error;
  }
}

function checkLocal(base, current, rename) {
  let contents;
  try { contents = readCopy(join(base, current.version), current); }
  catch {
    try { contents = recover(base, current); }
    catch { return false; } // 控えも壊れていれば同じコミットでも再取得する。
    install(base, current, contents, rename);
    return true;
  }
  try { recover(base, current); }
  catch { saveReserve(base, current, contents, rename); }
  return true;
}

function inventory(base, current) {
  const dir = join(base, 'proposals');
  const ids = exists(dir) ? fs.readdirSync(directory(dir)).filter(id => /^[a-f0-9-]{36}$/.test(id)).sort() : [];
  const proposals = ids.map(id => {
    try {
      const rules = JSON.parse(regularFile(join(dir, id + '.json')));
      if (Array.isArray(rules) && rules.every(n => typeof n === 'string' && /^R-\d+$/.test(n))) return { id, rules };
    } catch { /* 索引の破損があっても控えを一覧に残す */ }
    return { id };
  });
  const oldVersions = fs.readdirSync(base, { withFileTypes: true }).filter(entry =>
    entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'proposals' && entry.name !== current?.version).length;
  return { proposals, oldVersions };
}

function lastSuccess(base, current) {
  try {
    const status = JSON.parse(regularFile(join(base, 'status.json')));
    if (new Date(status.lastSuccessAt).toISOString() === status.lastSuccessAt &&
        (!current || status.lastSuccessAt > current.lastSuccessAt)) return status.lastSuccessAt;
  } catch { /* 初回または状態ファイルの破損 */ }
  return current?.lastSuccessAt ?? null;
}

export async function syncPrivateRules(options = {}) {
  let config;
  try { config = sourceConfig(options); }
  catch { return { ok: false, reason: 'invalid-config' }; }
  if (!config.selected) return { skipped: true };
  const { base } = config;
  const rename = copyRenamer(options.deps);
  let current, lastSuccessAt = null, result;
  try {
    directory(base);
    const relative = path.relative(fs.realpathSync.native(options.repo ?? publicRepo), fs.realpathSync.native(base));
    if (!path.isAbsolute(relative) && !relative.startsWith('..' + path.sep)) throw Error();
  } catch { return { ok: false, reason: 'unsafe-copy-location' }; }
  cleanupStaleTemps(base);
  try {
    const pointer = join(base, 'current.json');
    const before = exists(pointer) ? regularFile(pointer) : null;
    if (before) {
      try { current = readCurrent(base); }
      catch { /* 破損したポインタを信用せず、全件検証後に再作成する */ }
    }
    lastSuccessAt = lastSuccess(base, current);
    if (config.repo !== privateRepo) throw new SyncFailure('wrong-origin');
    // 通信中の手編集も検出する。非公開確認や認証に失敗したときも控えから復元する。
    let checked = false, next;
    try {
      next = await fetchPrivateRules({
        base, env: options.env, deps: options.deps,
        canReuse(commit) {
          if (commit !== current?.commit) return false;
          checked = true;
          return checkLocal(base, current, rename);
        },
      });
    } finally {
      if (current && !checked) checkLocal(base, current, rename);
    }
    function checkPointer() {
      if (before ? !regularFile(pointer).equals(before) : exists(pointer)) throw new SyncFailure('concurrent-update');
    }
    checkPointer();
    const now = new Date().toISOString();
    if (next.contents) {
      const { version, manifestSha256, commit, contents } = next;
      if (current?.version === version && current.manifestSha256 !== manifestSha256) throw new SyncFailure('version-conflict');
      const info = { repo: privateRepo, version, manifestSha256, commit, lastSuccessAt: now };
      saveReserve(base, info, contents, rename);
      try { readCopy(join(base, version), info); }
      catch { install(base, info, contents, rename); }
      checkPointer();
      if (before && !current) write(join(base, '.damaged-current-' + randomUUID() + '.json'), before);
      replace(pointer, json(info), rename, 'current', () => {
        checkPointer();
        readCopy(join(base, version), info);
      });
      current = info;
    }
    lastSuccessAt = now;
    result = { ok: true, changed: !!next.contents };
  } catch (error) {
    result = { ok: false, reason: error instanceof SyncFailure ? error.message : 'local-io-or-integrity' };
    if (error instanceof SyncFailure && error.detail) result.detail = error.detail;
  }
  try {
    const status = { ...result, lastSuccessAt, ...inventory(base, current) };
    replace(join(base, 'status.json'), json(status), rename, 'status');
    return status;
  } catch (error) {
    const failure = { ok: false, reason: 'status-write-failed', lastSuccessAt };
    if (error instanceof SyncFailure && error.diagnostic) failure.detail = error.diagnostic;
    return failure;
  }
}

if (isEntry(import.meta.url)) {
  const status = await syncPrivateRules();
  console.log(JSON.stringify(status));
  if (status.ok === false) process.exitCode = 1;
}
