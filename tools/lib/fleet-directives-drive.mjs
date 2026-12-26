#!/usr/bin/env node
/**
 * fleet-directives-drive.mjs — Drive 上の fleet-directives.json を読み書きする共通モジュール。
 *
 * 各PCが同じファイルを読むため、ファイル ID を config/fleet-directives-source.json に
 * キャッシュする（初回は名前検索＋作成、以降はキャッシュ→存在確認→読込）。
 *
 * 書き込み時は etag ベースの楽観的排他（If-Match）を使い、衝突時は再読込してリトライする。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getDriveToken, driveApi } from './drive-auth.mjs';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';

/** Drive 上のフォルダ名（先頭 _ で識別容易に） */
export const DRIVE_FOLDER_NAME = '_fleet-directives';
/** Drive 上のファイル名 */
export const DRIVE_FILE_NAME = 'fleet-directives.json';
/** 最大リトライ回数（etag 衝突時） */
export const MAX_RETRIES = 3;
/** リトライ間隔 (ms) */
export const RETRY_DELAY_MS = 500;

/**
 * ユーザー設定ファイルのパス（~/.claude/config/fleet-directives-source.json）。
 * ファイル ID だけを保存する（ID が漏れても中身は読めない）。
 */
export function userConfigPath(home = os.homedir()) {
  return path.join(home, '.claude', 'config', 'fleet-directives-source.json');
}

/**
 * リポジトリ設定ファイルのパス（<repo>/config/fleet-directives-source.json）。
 * 全PCに配布される config ディレクトリ内の設定。
 */
export function repoConfigPath(repoDir) {
  return path.join(repoDir, 'config', 'fleet-directives-source.json');
}

/**
 * 設定ファイルから Drive ファイル ID を読む。
 * 優先順: 指定された configPath → リポジトリ config → ユーザー config。
 * @param {object} [options]
 * @param {string} [options.home]
 * @param {string} [options.repoDir]
 * @param {string} [options.configFile] - 明示的な設定ファイルパス
 * @returns {{ driveFileId: string|null, driveFolderId: string|null }|null}
 */
export function readConfig({ home = os.homedir(), repoDir, configFile } = {}) {
  const paths = [];
  if (configFile) paths.push(configFile);
  if (repoDir) paths.push(repoConfigPath(repoDir));
  paths.push(userConfigPath(home));

  for (const p of paths) {
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
      if (parsed?.driveFileId) return parsed;
    } catch { /* 次の候補へ */ }
  }
  return null;
}

/**
 * 設定ファイルに Drive ファイル ID とフォルダ ID を書き込む。
 * ユーザー config とリポジトリ config の両方に書く。
 * @param {string} home
 * @param {string} repoDir
 * @param {{ driveFileId: string, driveFolderId: string }} ids
 */
export function writeConfig(home, repoDir, { driveFileId, driveFolderId }) {
  const content = `${JSON.stringify({ driveFileId, driveFolderId }, null, 2)}\n`;
  // ユーザー config
  const userPath = userConfigPath(home);
  fs.mkdirSync(path.dirname(userPath), { recursive: true });
  fs.writeFileSync(userPath, content);
  // リポジトリ config（配布用）
  const repoPath = repoConfigPath(repoDir);
  fs.mkdirSync(path.dirname(repoPath), { recursive: true });
  fs.writeFileSync(repoPath, content);
}

/**
 * Drive トークンを取得する（DI 対応）。
 * @param {object} options
 * @param {Function} [options.getToken]
 * @param {AbortSignal} [options.signal]
 * @param {Function} [options.fetchImpl]
 * @returns {Promise<string>}
 */
export async function resolveToken({ getToken = getDriveToken, signal, fetchImpl } = {}) {
  return getToken({ scope: DRIVE_SCOPE, signal, fetchImpl });
}

/**
 * ルートから指定された名前のフォルダを検索する。
 * @param {string} token
 * @param {string} folderName
 * @param {object} [options]
 * @param {Function} [options.apiFn]
 * @returns {Promise<{id: string, name: string}|null>}
 */
export async function findFolder(token, folderName, { apiFn = driveApi } = {}) {
  const q = encodeURIComponent(
    `name='${folderName.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false and 'root' in parents`,
  );
  const res = await apiFn(token, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&orderBy=modifiedTime desc`);
  const json = await res.json();
  return json.files?.[0] ?? null;
}

/**
 * フォルダを作成する。
 * @param {string} token
 * @param {string} folderName
 * @param {object} [options]
 * @param {Function} [options.apiFn]
 * @returns {Promise<{id: string, name: string}>}
 */
export async function createFolder(token, folderName, { apiFn = driveApi } = {}) {
  const res = await apiFn(token, 'https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ name: folderName, mimeType: 'application/vnd.google-apps.folder' }),
  });
  return res.json();
}

/**
 * フォルダ内のファイルを名前で検索する。
 * @param {string} token
 * @param {string} fileName
 * @param {string} folderId
 * @param {object} [options]
 * @param {Function} [options.apiFn]
 * @returns {Promise<{id: string, name: string}|null>}
 */
export async function findFile(token, fileName, folderId, { apiFn = driveApi } = {}) {
  const q = encodeURIComponent(
    `name='${fileName.replace(/'/g, "\\'")}' and '${folderId}' in parents and trashed=false`,
  );
  const res = await apiFn(token, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&orderBy=modifiedTime desc`);
  const json = await res.json();
  return json.files?.[0] ?? null;
}

/**
 * Drive に fleet-directives.json を新規作成する（空の雛形）。
 * @param {string} token
 * @param {string} fileName
 * @param {string} folderId
 * @param {object} [options]
 * @param {Function} [options.apiFn]
 * @returns {Promise<{id: string}>}
 */
export async function createFile(token, fileName, folderId, { apiFn = driveApi } = {}) {
  const content = JSON.stringify({ version: 1, _note: '全PCへの指示（非公開 Drive 管理）', directives: [] }, null, 2);
  const meta = JSON.stringify({ name: fileName, parents: [folderId], mimeType: 'application/json' });
  const boundary = 'x-fleet-directives-create';
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json; charset=utf-8\r\n\r\n${content}\r\n--${boundary}--`;
  const res = await apiFn(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  return res.json();
}

/**
 * Drive から fleet-directives.json を読み込む。
 * 戻り値は { data, etag, fileId, folderId }。
 *
 * @param {object} [options]
 * @param {string} [options.home]
 * @param {string} [options.token]
 * @param {Function} [options.getToken]
 * @param {Function} [options.apiFn]
 * @param {AbortSignal} [options.signal]
 * @param {Function} [options.fetchImpl]
 * @returns {Promise<{data: object, etag: string, fileId: string, folderId: string}>}
 */
export async function readFromDrive({
  home = os.homedir(),
  token,
  getToken,
  apiFn = driveApi,
  signal,
  fetchImpl,
  repoDir,
  configFile,
} = {}) {
  const config = readConfig({ home, repoDir, configFile });
  token = token || await resolveToken({ getToken, signal, fetchImpl });

  let fileId = config?.driveFileId;
  let folderId = config?.driveFolderId;

  // 設定にファイル ID があれば直接読む（存在確認は楽観的に）
  if (fileId && folderId) {
    try {
      const res = await apiFn(token, `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&fields=id,etag`, {
        signal,
      });
      const etag = res.headers.get('etag');
      const text = await res.text();
      return { data: JSON.parse(text.replace(/^\uFEFF/, '')), etag, fileId, folderId };
    } catch (err) {
      // ファイルが削除されたなどの理由で読めない場合は再検索へフォールバック
      if (err.message?.includes('404') || err.message?.includes('fileNotFound')) {
        fileId = null;
        folderId = null;
      } else {
        throw err;
      }
    }
  }

  // 設定がない or キャッシュが無効 → 名前で検索
  if (!folderId) {
    const folder = await findFolder(token, DRIVE_FOLDER_NAME, { apiFn });
    if (!folder) {
      throw Object.assign(
        new Error(`Drive フォルダ「${DRIVE_FOLDER_NAME}」が見つかりません。先に fleet-directives-migrate.mjs を実行してください。`),
        { code: 'FOLDER_NOT_FOUND' },
      );
    }
    folderId = folder.id;
  }

  if (!fileId) {
    const file = await findFile(token, DRIVE_FILE_NAME, folderId, { apiFn });
    if (!file) {
      throw Object.assign(
        new Error(`Drive ファイル「${DRIVE_FILE_NAME}」が見つかりません。先に fleet-directives-migrate.mjs を実行してください。`),
        { code: 'FILE_NOT_FOUND' },
      );
    }
    fileId = file.id;
  }

  // 設定に書き戻す（次回から高速）
  const cfgRepoDir = repoDir || path.resolve(new URL('.', import.meta.url).pathname, '..');
  writeConfig(home, cfgRepoDir, { driveFileId: fileId, driveFolderId: folderId });

  const res = await apiFn(token, `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&fields=id,etag`, {
    signal,
  });
  const etag = res.headers.get('etag');
  const text = await res.text();
  return { data: JSON.parse(text.replace(/^\uFEFF/, '')), etag, fileId, folderId };
}

/**
 * Drive の fleet-directives.json に書き込む（etag ベースの楽観的排他）。
 * 衝突時（412 Precondition Failed）は自動で再読込してリトライする。
 *
 * @param {object} payload - { directives, ... } の形
 * @param {object} [options]
 * @param {string} [options.home]
 * @param {string} [options.token]
 * @param {string} [options.fileId]
 * @param {string} [options.etag] - 前回読んだ etag。指定時は If-Match で排他制御
 * @param {Function} [options.getToken]
 * @param {Function} [options.apiFn]
 * @param {AbortSignal} [options.signal]
 * @param {Function} [options.fetchImpl]
 * @param {number} [options.maxRetries=3]
 * @param {number} [options.retryDelayMs=500]
 * @returns {Promise<{fileId: string, etag: string|null}>}
 */
export async function writeToDrive(payload, {
  home = os.homedir(),
  token,
  fileId,
  etag,
  getToken,
  apiFn = driveApi,
  signal,
  fetchImpl,
  maxRetries = MAX_RETRIES,
  retryDelayMs = RETRY_DELAY_MS,
  repoDir,
} = {}) {
  token = token || await resolveToken({ getToken, signal, fetchImpl });

  // fileId が指定されていなければ設定 or 検索
  if (!fileId) {
    const result = await readFromDrive({ home, token, apiFn, signal, fetchImpl });
    fileId = result.fileId;
    etag = result.etag;
  }

  const content = JSON.stringify(payload, null, 2);
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (etag) headers['If-Match'] = etag;

    const res = await apiFn(token, `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, {
      method: 'PATCH',
      headers,
      body: content,
      signal,
    });

    if (res.ok) {
      const newEtag = res.headers.get('etag');
      return { fileId, etag: newEtag };
    }

    if (res.status === 412 && attempt < maxRetries) {
      // 衝突：再読込してリトライ
      await sleep(retryDelayMs * (attempt + 1));
      const refreshed = await readFromDrive({ home, repoDir, token, apiFn, signal, fetchImpl });
      fileId = refreshed.fileId;
      etag = refreshed.etag;
      continue;
    }

    const text = await res.text().catch(() => '');
    throw Object.assign(
      new Error(`Drive 書き込み失敗 (${res.status}): ${text.slice(0, 500)}`),
      { status: res.status, attempt },
    );
  }

  throw new Error(`Drive 書き込み失敗: ${maxRetries}回リトライしましたが衝突が解消しません`);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}