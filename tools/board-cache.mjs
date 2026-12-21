#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { reports, readJson, writeAtomic } from './lib/watch-files.mjs';

const id = '1RbRvchDbqTPNemTAArDcOVbCZNNaBnlTFTrsrjp06wU';
const tabs = ['必読', '業務の目次', '決めてほしい', '憲法', '枠と残高', '数字', '使い方', '運用ナレッジ', '決まり', 'カイゼン', 'ログイン・アクセスノウハウ'];

// 旧版を退避し、タブまたは最後のメタデータの保存失敗時に復元する。
function publish(copies, file, meta) {
  const previous = new Map();
  for (const name of copies.keys()) {
    if (fs.existsSync(name)) previous.set(name, fs.readFileSync(name, 'utf8'));
  }
  const written = [];
  try {
    for (const [name, rows] of copies) {
      writeAtomic(name, rows);
      written.push(name);
    }
    writeAtomic(file, meta);
  } catch (error) {
    for (const name of written) {
      if (previous.has(name)) writeAtomic(name, previous.get(name));
    }
    throw error;
  }
}

export async function main([command, ...args], {
  dir = process.env.BOARD_CACHE_DIR || path.join(reports, 'board-cache'),
  read, now = new Date(), log = console.log,
} = {}) {
  const { values } = parseArgs({ args, options: {
    tab: { type: 'string' }, force: { type: 'boolean' }, json: { type: 'boolean' },
  } });
  const file = path.join(dir, 'meta.json');
  const tabFile = tab => path.join(dir, tab + '.json');
  const at = now.toISOString();
  let meta = {};
  try {
    meta = readJson(file, {});
    if (command === 'status') {
      log(JSON.stringify(meta));
      return meta.consecutiveFailures >= 4 ? 2 : 0;
    }
    if (command === 'get') {
      const rows = tabs.includes(values.tab) && readJson(tabFile(values.tab));
      if (!rows || !meta.fetchedAt) log('[board-cache] MISSING');
      else {
        const age = (now - Date.parse(meta.fetchedAt)) / 60000;
        log(`[board-cache] version=${meta.version} fetchedAt=${meta.fetchedAt} ageMin=${Math.floor(age)} stale=${age > 1440}`);
        log(values.json ? JSON.stringify(rows) : rows.map(row => row.join('\t')).join('\n'));
      }
      return 0;
    }
    if (command !== 'refresh') throw new Error('refresh / get / status を指定してください');
    read ??= (await import('./lib/sheets-dwd.mjs')).sheetsGet;
    const [header] = await read(id, "'必読'!A1:B1");
    const version = header?.find(cell => /^版: \S/.test(cell));
    if (!version) throw new Error('必読の版が不明です');
    // タブを増やした直後は版が据え置きでも写しが足りないので、形が合うときだけ確認で済ませる。
    const sameShape = Array.isArray(meta.tabs) && meta.tabs.length === tabs.length &&
      meta.tabs.every((tab, i) => tab === tabs[i]) && !!meta.rowCounts;
    if (!values.force && version === meta.version && sameShape) {
      meta.lastCheckAt = at;
      if (!meta.ok) Object.assign(meta, { ok: true, lastError: null, consecutiveFailures: 0 });
      writeAtomic(file, meta);
    } else {
      const copies = new Map();
      // 写しの行数を残し、実物と突き合わせられるようにする。
      const rowCounts = {};
      // 後続タブでの認証・上限エラーで前回の写しを部分更新しない。
      for (const tab of tabs) {
        const rows = await read(id, `'${tab}'`);
        if (!Array.isArray(rows) || !rows.every(Array.isArray)) throw new Error(tab + ' の形式が不正');
        copies.set(tabFile(tab), rows);
        rowCounts[tab] = rows.length;
      }
      const next = { version, fetchedAt: at, lastCheckAt: at, ok: true, lastError: null, tabs, rowCounts };
      publish(copies, file, next);
      meta = next;
    }
  } catch (error) {
    if (command === 'get') { log('[board-cache] MISSING'); return 0; }
    if (command !== 'refresh') throw error;
    meta = { ...meta, ok: false, lastError: error.message, lastAttemptAt: at,
      consecutiveFailures: (meta?.consecutiveFailures || 0) + 1 };
    try { writeAtomic(file, meta); }
    catch (io) { meta.saveError = io.message; }
  }
  log('[board-cache] ' + JSON.stringify(meta));
  return 0;
}

if (isEntry(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
