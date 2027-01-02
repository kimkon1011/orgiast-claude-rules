// claude-trust.mjs — ワークスペース信頼 (.claude.json projects.*.hasTrustDialogAccepted) の一元管理
// 専用設定ディレクトリ (cheap-code-worker 等) での信頼付与と、通常の .claude.json 編集の両方で使う。
//
// 使用例 (worker HOME 作成時に同期的に呼ぶ):
//   import { ensureClaudeJsonTrust } from './lib/claude-trust.mjs';
//   const configDir = prepareWorkerConfigDir({ home, cwd });
//   ensureClaudeJsonTrust({ configDir, cwd, home });

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

/**
 * パスのスラッシュ両表記を重複なく返す。
 * @param {string} cwd
 * @returns {string[]}
 */
export function trustKeyVariants(cwd) {
  const original = String(cwd ?? '');
  if (!original) return [];
  return [...new Set([
    original,
    original.replaceAll('/', '\\'),
    original.replaceAll('\\', '/'),
  ])];
}

/**
 * 設定オブジェクトに、指定された cwd の両表記キーで hasTrustDialogAccepted: true を追加する。
 * 元のオブジェクトは変更せず、新しいオブジェクトを返す（immutable）。
 *
 * @param {object|null|undefined} config - Claude の設定オブジェクト
 * @param {string} cwd - 信頼を追加する対象パス
 * @returns {{ config: object, changed: boolean }}
 */
export function applyTrust(config, cwd) {
  const source = config && typeof config === 'object' && !Array.isArray(config) ? config : {};
  const sourceProjects = source.projects && typeof source.projects === 'object' && !Array.isArray(source.projects)
    ? source.projects
    : {};
  const projects = { ...sourceProjects };
  let changed = source.projects !== sourceProjects;

  for (const key of trustKeyVariants(cwd)) {
    const entry = sourceProjects[key];
    if (entry?.hasTrustDialogAccepted === true) continue;
    projects[key] = {
      ...(entry && typeof entry === 'object' && !Array.isArray(entry) ? entry : {}),
      hasTrustDialogAccepted: true,
    };
    changed = true;
  }

  return { config: changed ? { ...source, projects } : source, changed };
}

/**
 * 指定された configDir の .claude.json に、cwd と home の両方について信頼を書き込む。
 * 同期的に動作する（worker HOME 作成時に呼ばれることを想定）。
 *
 * @param {object} options
 * @param {string} options.configDir - CLAUDE_CONFIG_DIR（workerDir 相当）
 * @param {string} [options.cwd] - 信頼を追加する cwd（省略時は home と同じ）
 * @param {string} [options.home] - 信頼を追加するホームパス（省略時は os.homedir()）
 * @returns {{ path: string, changed: boolean }}
 */
export function ensureClaudeJsonTrust({ configDir, cwd, home } = {}) {
  const resolvedHome = home || os.homedir();
  const resolvedCwd = cwd || resolvedHome;
  const claudeJsonPath = path.join(configDir, '.claude.json');

  // 既存の .claude.json を読む
  let existing = {};
  let needsBackup = false;
  try {
    const raw = fs.readFileSync(claudeJsonPath, 'utf8');
    existing = JSON.parse(raw);
  } catch (err) {
    // ENOENT = まだファイルが無い → 新規作成の意思、特にバックアップ不要
    if (err && err.code !== 'ENOENT') {
      // JSON が壊れている → バックアップしてから新規作成
      needsBackup = true;
    }
  }

  if (needsBackup) {
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const bakPath = `${claudeJsonPath}.bak.${ts}`;
    try {
      fs.renameSync(claudeJsonPath, bakPath);
    } catch { /* バックアップに失敗しても続行 */ }
    existing = {};
  }

  // cwd と home の両方を信頼する
  let result = applyTrust(existing, resolvedCwd);
  if (resolvedHome !== resolvedCwd) {
    result = applyTrust(result.config, resolvedHome);
  }

  if (result.changed) {
    fs.mkdirSync(path.dirname(claudeJsonPath), { recursive: true });
    const tmpPath = `${claudeJsonPath}.tmp-${process.pid}`;
    fs.writeFileSync(tmpPath, `${JSON.stringify(result.config, null, 2)}\n`, 'utf8');
    fs.renameSync(tmpPath, claudeJsonPath);
  }

  return { path: claudeJsonPath, changed: result.changed };
}