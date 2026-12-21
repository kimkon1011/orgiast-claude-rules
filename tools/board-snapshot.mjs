#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { reports } from './lib/watch-files.mjs';
import { command, RULES_ORIGIN_URL } from './lib/seat-github.mjs';
import { publishSeatPr } from './pr-land.mjs';

function tsv(rows) {
  const escape = cell => String(cell ?? '').replaceAll('\\', '\\\\')
    .replace(/\r\n?|\n/g, '\\n').replaceAll('\t', '\\t');
  return rows.map(row => row.map(escape).join('\t') + '\n').join('');
}

function loadCache(dir, now) {
  const read = name => JSON.parse(fs.readFileSync(path.join(dir, name + '.json'), 'utf8'));
  const { ok, version, fetchedAt, tabs, rowCounts } = read('meta');
  if (ok !== true) throw new Error('meta.ok が true ではありません');
  const age = now.getTime() - Date.parse(fetchedAt);
  if (!Number.isFinite(age) || age > 26 * 3600000) throw new Error('fetchedAt が不正または26時間を超えています');
  if (!version || !Array.isArray(tabs) || !tabs.length) throw new Error('version または tabs が不正です');
  const files = new Map();
  const counts = {};
  for (const tab of tabs) {
    if (typeof tab !== 'string' || !tab || /[\\/:\0]/.test(tab) || files.has(tab + '.tsv')) throw new Error('タブ名が不正です');
    const rows = read(tab);
    if (!Array.isArray(rows) || !rows.every(Array.isArray)) throw new Error(tab + ': 2次元配列ではありません');
    if (rows.length !== rowCounts?.[tab]) throw new Error(`${tab}: 行数不一致 (${rows.length} / ${rowCounts?.[tab]})`);
    counts[tab] = rows.length;
    files.set(tab + '.tsv', tsv(rows));
  }
  return { files, meta: { version, fetchedAt, tabs, rowCounts: counts, snapshotAt: now.toISOString() } };
}

function writeSnapshot(repo, { files, meta }) {
  const dir = path.join(repo, 'board-snapshot');
  fs.mkdirSync(dir, { recursive: true });
  if (fs.lstatSync(dir).isSymbolicLink()) throw new Error('board-snapshot がリンクです');
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  if (entries.some(entry => entry.isSymbolicLink())) throw new Error('写しにリンクが含まれています');
  const obsolete = entries.filter(e => e.isFile() && e.name.endsWith('.tsv') && !files.has(e.name));
  const changed = [...files].filter(([name, data]) => {
    const file = path.join(dir, name);
    return !fs.existsSync(file) || fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== data;
  });
  const file = path.join(dir, 'meta.json');
  if (!changed.length && !obsolete.length && fs.existsSync(file)) {
    const old = JSON.parse(fs.readFileSync(file, 'utf8'));
    // 時刻だけの更新では、前回の写しとその取得日時を維持する。
    if (old.version === meta.version && JSON.stringify(old.tabs) === JSON.stringify(meta.tabs) &&
        meta.tabs.every(tab => old.rowCounts?.[tab] === meta.rowCounts[tab])) return false;
  }
  for (const [name, data] of changed) fs.writeFileSync(path.join(dir, name), data);
  for (const entry of obsolete) fs.unlinkSync(path.join(dir, entry.name));
  fs.writeFileSync(file, JSON.stringify(meta, null, 2) + '\n');
  return true;
}

export async function main([action, ...args] = process.argv.slice(2), {
  dir = process.env.BOARD_CACHE_DIR || path.join(reports, 'board-cache'),
  clone = path.join(os.homedir(), '.claude', 'board-snapshot-repo'),
  now = new Date(), run = command, publishSeatPr: publish = publishSeatPr,
  log = console.log, error = console.error,
} = {}) {
  const publishing = action === 'publish' && !args.length;
  if (!publishing && !(action === 'write' && args.length === 2 && args[0] === '--repo' && args[1])) {
    error('使い方: board-snapshot.mjs write --repo <dir> | publish');
    return 1;
  }
  let snapshot;
  try { snapshot = loadCache(dir, now); }
  catch (e) { error(e.message); return 2; }
  try {
    const repo = publishing ? clone : path.resolve(args[1]);
    const day = now.toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' }).replaceAll('-', '');
    const branch = 'auto/board-snapshot-' + day;
    const git = (...argv) => run('git', argv, repo);
    if (publishing) {
      if (!fs.existsSync(repo)) {
        fs.mkdirSync(path.dirname(repo), { recursive: true });
        run('git', ['clone', RULES_ORIGIN_URL, repo], path.dirname(repo));
      }
      if (!fs.existsSync(path.join(repo, '.git')) || git('remote', 'get-url', 'origin') !== RULES_ORIGIN_URL)
        throw new Error('専用クローンの origin を確認できません');
      if (git('status', '--porcelain')) throw new Error('専用クローンに未コミットの変更があります');
      git('fetch', 'origin', 'main');
      git('checkout', '-B', branch, 'origin/main');
    }
    if (!writeSnapshot(repo, snapshot)) { log('変化なし'); return 0; }
    if (publishing) {
      const title = '作戦ボードの日次スナップショット ' + day;
      git('add', '-A', '--', 'board-snapshot');
      git('commit', '-m', title, '--', 'board-snapshot');
      const pr = await publish({ cwd: repo, branch, title, body: '作戦ボードの写しを更新。取得日時 ' + snapshot.meta.fetchedAt,
        run: (file, argv, options) => run(file, argv, repo, options) });
      if (!pr) throw new Error('PR を公開できませんでした');
      log(pr.url);
    } else log('作戦ボードの写しを更新しました');
    return 0;
  } catch (e) { error(e.message); return 1; }
}

if (isEntry(import.meta.url)) process.exitCode = await main();
