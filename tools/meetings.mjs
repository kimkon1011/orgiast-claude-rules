#!/usr/bin/env node

/**
 * meetings.mjs — 会議設定ファイルを読み込み、フィルタリングするユーティリティ
 *
 * 使用方法:
 *   const { getMeetings } = require('./meetings.mjs');
 *   const all = getMeetings();
 *   const available = getMeetings({ available: true });
 *
 * CLI:
 *   node tools/meetings.mjs [--available-only] [--name <name>] [--format json]
 */

import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// --- 定数 ---

const DEFAULT_CONFIG_PATH = join(homedir(), '.claude', 'meetings-config.json');
const DEFAULT_DESCRIPTION = '（未設定）';

// テスト用に configPath を注入可能にする
let _configPath = DEFAULT_CONFIG_PATH;

/**
 * 設定ファイルのパスを上書きする（テスト用）。
 * @param {string} path
 */
export function setConfigPath(path) {
  _configPath = path;
}

/**
 * 設定ファイルのパスをデフォルトにリセットする（テスト用）。
 */
export function resetConfigPath() {
  _configPath = DEFAULT_CONFIG_PATH;
}

// --- 内部関数 ---

/**
 * 設定ファイルを読み込み、パースする。
 * ファイルが存在しない場合は空の meetings 配列を返す。
 * JSON が壊れている場合は例外を投げる。
 */
function readConfig() {
  if (!existsSync(_configPath)) {
    return { meetings: [] };
  }
  const raw = readFileSync(_configPath, 'utf-8');
  return JSON.parse(raw);
}

/**
 * meeting オブジェクトの description を正規化する。
 * undefined / 空文字 / 非文字列 → DEFAULT_DESCRIPTION
 */
function normalizeMeeting(m) {
  if (typeof m.description !== 'string' || m.description.trim() === '') {
    m.description = DEFAULT_DESCRIPTION;
  }
  return m;
}

// --- 公開 API ---

/**
 * 会議設定を取得する。
 *
 * @param {Object} [filter] - フィルタ条件
 * @param {boolean} [filter.available] - true で available===true のみ、false で available===false のみ
 * @param {string} [filter.name] - 一致する name のみ
 * @returns {Object[]} meetings 配列
 */
export function getMeetings(filter) {
  const config = readConfig();
  const meetings = (config.meetings || []).map(normalizeMeeting);

  if (!filter || Object.keys(filter).length === 0) {
    return meetings;
  }

  return meetings.filter((m) => {
    if (filter.available !== undefined && m.available !== filter.available) {
      return false;
    }
    if (filter.name !== undefined && m.name !== filter.name) {
      return false;
    }
    return true;
  });
}

/**
 * 設定全体を検証する。
 * @param {Object} config - パース済み設定オブジェクト
 * @throws {Error} 設定に問題がある場合
 */
export function validateConfig(config) {
  if (!config || typeof config !== 'object') {
    throw new Error('設定ファイルのルートがオブジェクトではありません');
  }
  if (!Array.isArray(config.meetings)) {
    throw new Error('設定ファイルに meetings 配列がありません');
  }
  for (let i = 0; i < config.meetings.length; i++) {
    const m = config.meetings[i];
    const idx = i + 1;
    if (typeof m.name !== 'string' || m.name.trim() === '') {
      throw new Error(`${idx}番目の meeting に name（文字列）が必須です`);
    }
    if (typeof m.title !== 'string' || m.title.trim() === '') {
      throw new Error(`${idx}番目の meeting（${m.name || '?'}）に title（文字列）が必須です`);
    }
    if (typeof m.schedule !== 'string' || m.schedule.trim() === '') {
      throw new Error(`${idx}番目の meeting（${m.name}）に schedule（文字列）が必須です`);
    }
    if (m.available !== undefined && typeof m.available !== 'boolean') {
      throw new Error(`${idx}番目の meeting（${m.name}）の available は真偽値である必要があります`);
    }
  }
}

// --- CLI ---

function printHelp() {
  const lines = [
    'meetings.mjs — 会議設定ファイルの表示・フィルタリング',
    '',
    '使用方法:',
    '  node tools/meetings.mjs [オプション]',
    '',
    'オプション:',
    '  --help              このヘルプを表示',
    '  --available-only    利用可能な会議のみ表示',
    '  --name <名前>       指定した名前の会議のみ表示',
    '  --format json       JSON 形式で出力（配管用）',
    '',
    '設定ファイル: ~/.claude/meetings-config.json',
  ];
  console.log(lines.join('\n'));
}

function printTable(meetings) {
  if (meetings.length === 0) {
    console.log('（会議はありません）');
    return;
  }

  // カラム幅計算
  const nameWidth = Math.max(4, ...meetings.map((m) => (m.name || '').length));
  const titleWidth = Math.max(5, ...meetings.map((m) => (m.title || '').length));
  const descWidth = Math.max(11, ...meetings.map((m) => (m.description || '').length));
  const scheduleWidth = Math.max(8, ...meetings.map((m) => (m.schedule || '').length));
  const availWidth = 9;

  const totalWidth = nameWidth + titleWidth + descWidth + scheduleWidth + availWidth + 11;

  // ヘッダー
  const sep = '─'.repeat(totalWidth);
  console.log(sep);
  console.log(
    ` ${'名前'.padEnd(nameWidth)} │ ${'タイトル'.padEnd(titleWidth)} │ ${'説明'.padEnd(descWidth)} │ ${'スケジュール'.padEnd(scheduleWidth)} │ ${'利用可能'.padEnd(availWidth)}`
  );
  console.log(sep);

  // 行
  for (const m of meetings) {
    const name = (m.name || '').padEnd(nameWidth);
    const title = (m.title || m.name || '').padEnd(titleWidth);
    const desc = (m.description || '').padEnd(descWidth);
    const schedule = (m.schedule || '').padEnd(scheduleWidth);
    const avail = (m.available ? '✅' : '❌').padEnd(availWidth);
    console.log(` ${name} │ ${title} │ ${desc} │ ${schedule} │ ${avail}`);
  }
  console.log(sep);
}

function main() {
  const args = process.argv.slice(2);

  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    printHelp();
    process.exit(0);
  }

  const availableOnly = args.includes('--available-only');
  const formatJson = args.includes('--format') && args[args.indexOf('--format') + 1] === 'json';

  let nameFilter;
  const nameIdx = args.indexOf('--name');
  if (nameIdx !== -1 && args[nameIdx + 1] && !args[nameIdx + 1].startsWith('--')) {
    nameFilter = args[nameIdx + 1];
  }

  const filter = {};
  if (availableOnly) filter.available = true;
  if (nameFilter) filter.name = nameFilter;

  let meetings;
  try {
    meetings = getMeetings(Object.keys(filter).length > 0 ? filter : undefined);
  } catch (e) {
    console.error(`設定ファイルの読み込みエラー: ${e.message}`);
    process.exit(1);
  }

  if (formatJson) {
    console.log(JSON.stringify(meetings, null, 2));
  } else {
    printTable(meetings);
  }
}

// CLI として実行された場合
const isMain = process.argv[1] && (
  process.argv[1].endsWith('meetings.mjs') ||
  process.argv[1].endsWith('meetings')
);

if (isMain) {
  main();
}