#!/usr/bin/env node
/**
 * export-search-console.mjs — Google Search Console から直近3ヶ月の
 * クエリデータ・ページデータを CSV にエクスポートする。
 *
 * 依存:
 *   tools/lib/drive-auth.mjs の getDriveToken を使用（JWT 直接発行・npm不要）
 *
 * 前提:
 *   1. Google Service Account 鍵 (sheets-sa.json) が利用可能
 *      (GOOGLE_SA_KEY 環境変数 または 既定パス)
 *   2. 当該 SA に Search Console サイトの読み取り権限が付与されている
 *      (Google Search Console → 設定 → ユーザーと権限 → 追加)
 *   3. DWD で kim@orgiast.jp を代理できる
 *
 * 使い方:
 *   node seo/export-search-console.mjs --site "sc-domain:orgiast.jp"
 *   node seo/export-search-console.mjs --site "https://www.orgiast.jp/" --days 90
 *   GOOGLE_SA_KEY=/path/to/key.json node seo/export-search-console.mjs --site "sc-domain:orgiast.jp"
 *
 * 出力:
 *   seo/Queries.csv
 *   seo/Pages.csv
 *
 * ブロッカー（2026-12-12 現在）:
 *   SA鍵 (sheets-sa.json) は存在するが、Search Console のユーザー権限が未付与。
 *   kim が以下を実施するまで実行不可:
 *     1. https://search.google.com/search-console/users?resource_id=sc-domain:orgiast.jp
 *     2. 「ユーザーを追加」→ aujust-sheets-reader@aujust-sales-automation.iam.gserviceaccount.com
 *     3. 権限レベル「限定（閲覧のみ）」または「フル」
 *     4. 再実行
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDriveToken } from '../tools/lib/drive-auth.mjs';
import { defaultDriveKeyPath } from '../tools/lib/drive-auth.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DAYS = 90;
const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--site') args.site = argv[++i];
    else if (argv[i] === '--days') args.days = parseInt(argv[++i], 10);
    else if (argv[i] === '--key') args.key = argv[++i];
    else if (argv[i] === '--impersonate') args.impersonate = argv[++i];
  }
  return args;
}

function dateNDaysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

/**
 * Search Console API にクエリを送信し、全行を取得（ページネーション対応）。
 */
async function fetchAllRows(token, siteUrl, dimensions, startDate, endDate, signal) {
  const rows = [];
  let startRow = 0;
  const limit = 25000;

  while (true) {
    const body = JSON.stringify({
      startDate,
      endDate,
      dimensions,
      rowLimit: limit,
      startRow,
    });

    const res = await fetch(
      `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
      {
        method: 'POST',
        signal,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body,
      },
    );

    if (!res.ok) {
      const text = await res.text();
      throw Object.assign(
        new Error(`Search Console API error (${res.status}): ${text.substring(0, 500)}`),
        { status: res.status, body: text },
      );
    }

    const json = await res.json();
    if (!json.rows || json.rows.length === 0) break;

    for (const r of json.rows) {
      rows.push({
        keys: r.keys.join('\t'),
        clicks: r.clicks,
        impressions: r.impressions,
        ctr: r.ctr,
        position: r.position,
      });
    }

    if (json.rows.length < limit) break;
    startRow += limit;
  }

  return rows;
}

function escapeCsv(value) {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function writeCsv(filePath, columns, rows) {
  const header = columns.map(escapeCsv).join(',');
  const lines = rows.map(row =>
    columns.map(col => escapeCsv(row[col])).join(','),
  );
  fs.writeFileSync(filePath, header + '\n' + lines.join('\n') + '\n', 'utf8');
  console.log(`  → ${filePath}  (${rows.length} rows)`);
}

async function main() {
  const args = parseArgs(process.argv);
  const abortController = new AbortController();
  const signal = abortController.signal;
  process.on('SIGINT', () => { abortController.abort(); });

  if (!args.site) {
    console.error('Usage: node seo/export-search-console.mjs --site "sc-domain:orgiast.jp" [--days 90] [--key <sa-key-path>] [--impersonate <email>]');
    process.exit(2);
  }

  const keyPath = args.key || process.env.GOOGLE_SA_KEY || defaultDriveKeyPath();
  const impersonate = args.impersonate || process.env.GOOGLE_IMPERSONATE || 'kim@orgiast.jp';
  const days = args.days || DEFAULT_DAYS;
  const startDate = dateNDaysAgo(days);
  const endDate = dateNDaysAgo(0);

  // ---- 鍵の存在確認 ----
  if (!fs.existsSync(keyPath)) {
    console.error(`[export-search-console] SA鍵が見つかりません: ${keyPath}`);
    console.error(`  以下のいずれかで対応してください:`);
    console.error(`  1. GOOGLE_SA_KEY 環境変数で鍵のパスを指定`);
    console.error(`  2. 既定パス ${defaultDriveKeyPath()} に鍵を配置`);
    console.error(`  3. --key オプションで鍵のパスを指定`);
    console.error();
    process.exit(75);
  }

  console.log(`[export-search-console] 認証開始`);
  console.log(`  鍵: ${keyPath}`);
  console.log(`  代理人: ${impersonate}`);
  console.log(`  対象サイト: ${args.site}`);
  console.log(`  期間: ${startDate} 〜 ${endDate}`);

  // ---- 認証トークン取得 ----
  let token;
  try {
    token = await getDriveToken({ keyPath, impersonate, scope: SCOPE, signal });
  } catch (err) {
    console.error(`[export-search-console] 認証エラー: ${err.message}`);
    process.exit(1);
  }
  console.log(`  トークン取得 OK`);

  // ---- サイト検証 ----
  console.log(`[export-search-console] サイト検証中...`);
  const verifyRes = await fetch(
    `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(args.site)}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!verifyRes.ok) {
    const text = await verifyRes.text();
    console.error(`[export-search-console] サイトアクセスエラー (${verifyRes.status})`);
    console.error(`  ${text.substring(0, 500)}`);
    console.error();
    console.error(`  対処: Search Console で SA メールアドレスをユーザーに追加:`);
    console.error(`    aujust-sheets-reader@aujust-sales-automation.iam.gserviceaccount.com`);
    console.error(`  リンク: https://search.google.com/search-console/users?resource_id=${encodeURIComponent(args.site)}`);
    process.exit(1);
  }
  console.log(`  ✅ サイトアクセス確認 OK`);

  // ---- 期間データ取得（2回のクエリ） ----
  console.log(`[export-search-console] データ取得中...`);

  // 1. ページ別データ
  console.log(`  ページ別データ取得中...`);
  const pageRows = await fetchAllRows(token, args.site, ['page'], startDate, endDate, signal);
  if (signal.aborted) { console.log('中断'); process.exit(130); }
  const pagesCsvPath = path.join(DIR, 'Pages.csv');
  writeCsv(pagesCsvPath, ['keys', 'clicks', 'impressions', 'ctr', 'position'], pageRows);

  // 2. クエリ別データ
  console.log(`  クエリ別データ取得中...`);
  const queryRows = await fetchAllRows(token, args.site, ['query'], startDate, endDate, signal);
  if (signal.aborted) { console.log('中断'); process.exit(130); }
  const queriesCsvPath = path.join(DIR, 'Queries.csv');
  writeCsv(queriesCsvPath, ['keys', 'clicks', 'impressions', 'ctr', 'position'], queryRows);

  console.log(`[export-search-console] 完了`);
  console.log(`  期間: ${startDate} 〜 ${endDate}`);
  console.log(`  ページ数: ${pageRows.length}`);
  console.log(`  クエリ数: ${queryRows.length}`);
}

main().catch(err => {
  console.error(`[export-search-console] エラー:`, err.message);
  process.exit(1);
});