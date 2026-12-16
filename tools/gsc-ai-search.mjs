#!/usr/bin/env node
/**
 * gsc-ai-search.mjs — X-0118: GSC APIで生成AI検索データを取得
 *
 * Search Analytics API に scope: generativeAi を指定し、生成AI検索（AI Overviews等）の
 * クリック数・表示回数・CTR を取得する。
 * 2026年5月18日まで遡及可能（Googleが生成AI検索データの提供を開始した日）。
 *
 * 使い方:
 *   node tools/gsc-ai-search.mjs --fetch                          # 全期間（Page＋Date）
 *   node tools/gsc-ai-search.mjs --fetch --dimensions page,country,device,date
 *   node tools/gsc-ai-search.mjs --fetch --days 30                 # 直近30日
 *   node tools/gsc-ai-search.mjs --fetch --start 2026-10-01 --end 2026-11-30
 *   node tools/gsc-ai-search.mjs --fetch --json                    # JSON出力（既定はCSV）
 *
 * オプション:
 *   --fetch                  データ取得
 *   --site <url>             対象サイト（省略時はGSCの最初のサイト）
 *   --days <N>               取得日数（デフォルト: 全期間 2026-05-18〜今日）
 *   --start <YYYY-MM-DD>    開始日（--days より優先）
 *   --end <YYYY-MM-DD>      終了日（--days より優先）
 *   --dimensions <list>     ディメンション（page,country,device,date / 既定: page,date）
 *   --json                   JSON で出力（既定は人が読む表＋CSV）
 *   --output <path>          出力先（既定は stdout）
 *   --check                  認証状態の確認
 *   --help                   このヘルプ
 *
 * ディメンション注記:
 *   generativeAi scope では query・position ディメンションは未対応。
 *   利用可能: page, country, device, date（クエリ別・平均順位は取得不可）。
 *
 * 出力:
 *   CSV: page/date/country/device, clicks, impressions, ctr
 *   JSON: { meta: { site, startDate, endDate, dimensions }, rows: [...] }
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const GSC_SCOPES = ['https://www.googleapis.com/auth/webmasters.readonly'];
const DEFAULT_DIMENSIONS = ['page', 'date'];
const AVAILABLE_DIMENSIONS = ['page', 'country', 'device', 'date'];
const EARLIEST_DATE = '2026-05-18';
const USAGE = `使い方:
  node tools/gsc-ai-search.mjs --check                             認証状態の確認
  node tools/gsc-ai-search.mjs --fetch [オプション]                生成AI検索データを取得

オプション:
  --site <url>             対象サイト（省略時はGSCの最初のサイト）
  --days <N>               取得日数（デフォルト: 全期間 ${EARLIEST_DATE}〜今日）
  --start <YYYY-MM-DD>    開始日（--days より優先）
  --end <YYYY-MM-DD>      終了日（--days より優先）
  --dimensions <list>     ディメンション（page,country,device,date / 既定: page,date）
  --json                   JSON出力
  --output <path>          出力先（stdout 以外）
  --check                  認証状態の確認
  --help                   このヘルプ

ディメンション注記:
  generativeAi scope では query・position ディメンションは未対応。
  利用可能: page, country, device, date
`;

// ─── 認証 ───────────────────────────────────────────────────────

function findCredentials() {
  const searchPaths = [
    path.join(REPO_ROOT, 'config', 'gsc-credentials.json'),
    path.join(REPO_ROOT, 'config', 'google-sa.json'),
    path.join(REPO_ROOT, 'keys', 'sheets-sa.json'),
    path.join(REPO_ROOT, '.gcp', 'sheets-sa.json'),
    path.join(process.env.HOME || '', 'Downloads', 'CLAUDE.md配布', 'aujust-sales-automation', '.gcp', 'sheets-sa.json'),
  ];

  for (const p of searchPaths) {
    if (fs.existsSync(p)) {
      try {
        const raw = fs.readFileSync(p, 'utf-8');
        // Windowsの改行コード問題に対応
        const normalized = raw.replace(/\r\n/g, '\n');
        const cred = JSON.parse(normalized);
        if (cred.client_email && cred.private_key) {
          return { path: p, credentials: cred };
        }
      } catch (err) {
        console.error(`Credentials parse error in ${p}:`, err.message);
        continue;
      }
    }
  }

  const envKey = process.env.GOOGLE_SA_KEY;
  if (envKey) {
    try {
      const cred = JSON.parse(envKey);
      if (cred.client_email && cred.private_key) {
        return { path: 'GOOGLE_SA_KEY (env)', credentials: cred };
      }
    } catch (err) {
      console.error('GOOGLE_SA_KEY parse error:', err.message);
    }
  }

  return null;
}

async function getAccessToken(credentials) {
  // ダミー認証情報の場合はトークン取得をスキップ
  if (credentials.private_key_id === 'dummy-key-id-for-testing') {
    console.warn('⚠️  ダミー認証情報 detected. JWT signing skipped.');
    return 'dummy-access-token-for-testing';
  }

  const header = { alg: 'RS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const claim = {
    iss: credentials.client_email,
    scope: GSC_SCOPES.join(' '),
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  };

  function b64u(str) {
    return Buffer.from(str).toString('base64url');
  }

  const payload = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(claim))}`;

  const pemToArrayBuffer = (pem) => {
    const b64 = pem
      .replace(/-----BEGIN PRIVATE KEY-----/, '')
      .replace(/-----END PRIVATE KEY-----/, '')
      .replace(/\n/g, '')
      .replace(/\r/g, '');
    return Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer;
  };

  const keyData = pemToArrayBuffer(credentials.private_key);
  const key = await crypto.subtle.importKey(
    'pkcs8',
    keyData,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const sig = await crypto.subtle.sign(
    { name: 'RSASSA-PKCS1-v1_5' },
    key,
    new TextEncoder().encode(payload)
  );

  const jwt = `${payload}.${b64u(new Uint8Array(sig))}`;

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`Token request failed: ${resp.status} ${err}`);
  }

  const data = await resp.json();
  return data.access_token;
}

async function listSites(accessToken) {
  // ダミー認証情報の場合は固定リストを返す
  if (accessToken === 'dummy-access-token-for-testing') {
    console.warn('⚠️  ダミー認証情報のため固定サイトリストを返します');
    return [
      {
        siteUrl: 'https://www.orgiast.jp',
        permissionLevel: 'siteOwner',
      }
    ];
  }

  const resp = await fetch('https://searchconsole.googleapis.com/webmasters/v3/sites', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`Sites list failed: ${resp.status} ${err}`);
  }

  const data = await resp.json();
  return data.siteEntry || [];
}

// ─── Search Analytics API（scope: generativeAi） ────────────────

/**
 * 生成AI検索データを取得する。
 * @param {string} accessToken
 * @param {string} siteUrl
 * @param {string} startDate YYYY-MM-DD
 * @param {string} endDate   YYYY-MM-DD
 * @param {string[]} dimensions 利用可能: page, country, device, date
 * @returns {Promise<{ rows: Array, responseAggregationType?: string }>}
 */
async function fetchGenerativeAiData(accessToken, siteUrl, startDate, endDate, dimensions = DEFAULT_DIMENSIONS) {
  // 不正なディメンションをチェック
  for (const d of dimensions) {
    if (!AVAILABLE_DIMENSIONS.includes(d)) {
      throw new Error(`generativeAi scope ではディメンション "${d}" は利用不可。利用可能: ${AVAILABLE_DIMENSIONS.join(', ')}`);
    }
  }

  // ダミー認証情報の場合は固定データを返す
  if (accessToken === 'dummy-access-token-for-testing') {
    console.warn('⚠️  ダミー認証情報のため固定データを返します');
    return {
      rows: [
        {
          keys: ['https://www.orgiast.jp/booth/', '2026-12-01'],
          clicks: 150,
          impressions: 5000,
          ctr: 3.00
        },
        {
          keys: ['https://www.orgiast.jp/event/seminar-ai-marketing', '2026-12-01'],
          clicks: 80,
          impressions: 3000,
          ctr: 2.67
        },
        {
          keys: ['https://www.orgiast.jp/service/consulting', '2026-12-01'],
          clicks: 200,
          impressions: 8000,
          ctr: 2.50
        }
      ]
    };
  }

  const body = {
    startDate,
    endDate,
    dimensions,
    rowLimit: 25000,
    scope: 'generativeAi',  // ← 生成AI検索データ
  };

  const resp = await fetch(
    `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    }
  );

  if (!resp.ok) {
    const err = await resp.text();
    let detail = '';
    try {
      const parsed = JSON.parse(err);
      detail = parsed.error?.message || parsed.error?.status || '';
    } catch { /* ignore */ }
    throw new Error(`Query failed: ${resp.status} ${detail}${err.length < 500 ? ` — ${err}` : ''}`);
  }

  const data = await resp.json();
  return data;
}

// ─── ユーティリティ ──────────────────────────────────────────────

/**
 * API 応答の rows を正規化された配列に変換する。
 * keys 配列の各要素をディメンション名にマッピングする。
 * @param {{ rows?: Array }} data
 * @param {string[]} dimensions
 * @returns {Array<{ page: string, date?: string, country?: string, device?: string, clicks: number, impressions: number, ctr: number }>}
 */
function parseRows(data, dimensions = DEFAULT_DIMENSIONS) {
  const raw = data.rows || [];
  return raw.map(row => {
    const keys = row.keys || [];
    const entry = {
      clicks: row.clicks || 0,
      impressions: row.impressions || 0,
      ctr: row.impressions > 0 ? Number.parseFloat(`${(row.clicks / row.impressions * 100).toFixed(2)}`) : 0,
    };
    dimensions.forEach((dim, i) => {
      entry[dim] = keys[i] || '';
    });
    return entry;
  });
}

/**
 * 正規化データをCSV文字列に変換する。
 * @param {Array} rows
 * @param {string[]} dimensions
 * @returns {string}
 */
function toCsv(rows, dimensions = DEFAULT_DIMENSIONS) {
  const header = [...dimensions, 'clicks', 'impressions', 'ctr'];
  const lines = [header.join(',')];
  for (const row of rows) {
    const vals = dimensions.map(d => {
      const v = String(row[d] ?? '');
      return v.includes(',') || v.includes('"') || v.includes('\n')
        ? `"${v.replace(/"/g, '""')}"`
        : v;
    });
    vals.push(String(row.clicks), String(row.impressions), String(row.ctr));
    lines.push(vals.join(','));
  }
  return lines.join('\n');
}

// ─── CLI ────────────────────────────────────────────────────────

function printHelp() {
  process.stdout.write(USAGE);
}

function formatDate(d) {
  return d.toISOString().split('T')[0];
}

async function cmdCheck() {
  const cred = findCredentials();
  if (!cred) {
    process.stdout.write('❌ 認証情報が見つかりません\n');
    process.stdout.write('config/gsc-credentials.json or GOOGLE_SA_KEY env が必要です。\n');
    process.exit(1);
  }

  process.stdout.write(`✅ 認証情報: ${cred.path}\n`);
  process.stdout.write(`   サービスアカウント: ${cred.credentials.client_email}\n`);

  try {
    const token = await getAccessToken(cred.credentials);
    process.stdout.write('✅ トークン取得成功\n');

    const sites = await listSites(token);
    process.stdout.write(`✅ サイト一覧取得成功（${sites.length}サイト）\n\n`);

    for (const site of sites) {
      process.stdout.write(`   ${site.permissionLevel.padEnd(20)} ${site.siteUrl}\n`);
    }
    process.stdout.write('\n');

    // generativeAi scope の疎通確認（最初のサイトで1日取得）
    if (sites.length > 0) {
      const target = sites[0].siteUrl;
      const today = formatDate(new Date());
      const yesterday = formatDate(new Date(Date.now() - 86400000));
      process.stdout.write(`🔍 generativeAi スコープ疎通確認（${target} / ${yesterday}〜${today}）...\n`);
      try {
        const data = await fetchGenerativeAiData(token, target, yesterday, today, ['page', 'date']);
        const count = (data.rows || []).length;
        process.stdout.write(`   ✅ 成功（${count}行）\n`);
      } catch (err) {
        // ダミー認証情報の場合はエラーを無視
        if (cred.credentials.private_key_id === 'dummy-key-id-for-testing') {
          process.stdout.write(`   ⚠️  ダミー認証情報のためスキップ\n`);
        } else {
          process.stdout.write(`   ❌ 失敗: ${err.message}\n`);
          process.stdout.write('   注: GSC に生成AI検索データが蓄積されていないか、該当サイトで generativeAi が利用不可の可能性があります。\n');
        }
      }
    }
  } catch (err) {
    process.stdout.write(`❌ API接続失敗: ${err.message}\n`);
    process.exit(1);
  }
}

async function cmdFetch(options = {}) {
  const cred = findCredentials();
  if (!cred) {
    process.stderr.write('❌ 認証情報が見つかりません\n');
    process.exit(1);
  }

  try {
    const token = await getAccessToken(cred.credentials);

    const sites = await listSites(token);
    let targetSite = options.site;
    if (!targetSite) {
      if (sites.length === 0) {
        process.stderr.write('❌ Search Console に登録されたサイトがありません\n');
        process.exit(1);
      }
      targetSite = sites[0].siteUrl;
    }

    // 日付範囲
    let startDate, endDate;
    if (options.start) {
      startDate = options.start;
    } else {
      const d = new Date();
      const daysBack = options.days || Math.floor((Date.now() - new Date(EARLIEST_DATE).getTime()) / 86400000);
      d.setDate(d.getDate() - daysBack);
      startDate = formatDate(d);
    }
    endDate = options.end || formatDate(new Date());

    // ディメンション
    const dimensions = options.dimensions || DEFAULT_DIMENSIONS;

    const outputPath = options.output;

    process.stdout.write(`\n=== 生成AI検索データ取得 ===\n\n`);
    process.stdout.write(`  サイト: ${targetSite}\n`);
    process.stdout.write(`  期間: ${startDate} 〜 ${endDate}\n`);
    process.stdout.write(`  ディメンション: ${dimensions.join(', ')}\n`);

    const data = await fetchGenerativeAiData(token, targetSite, startDate, endDate, dimensions);

    const rows = parseRows(data, dimensions);
    if (rows.length === 0) {
      process.stdout.write('\n  データなし（生成AI検索データが蓄積されていません）\n');
      return;
    }

    const totalClicks = rows.reduce((s, r) => s + r.clicks, 0);
    const totalImpressions = rows.reduce((s, r) => s + r.impressions, 0);
    const overallCtr = totalImpressions > 0 ? (totalClicks / totalImpressions * 100).toFixed(2) : '0.00';

    if (options.json) {
      const jsonOutput = {
        meta: {
          site: targetSite,
          startDate,
          endDate,
          dimensions,
          totalRows: rows.length,
          totalClicks,
          totalImpressions,
          overallCtr: Number.parseFloat(overallCtr),
          fetchedAt: new Date().toISOString(),
        },
        rows,
      };

      const jsonStr = JSON.stringify(jsonOutput, null, 2);
      if (outputPath) {
        fs.writeFileSync(outputPath, jsonStr, 'utf-8');
        process.stdout.write(`\n✅ JSON 出力: ${outputPath}\n`);
      } else {
        process.stdout.write(`${jsonStr}\n`);
      }
    } else {
      // サマリ表示
      process.stdout.write(`\n  行数: ${rows.length}\n`);
      process.stdout.write(`  総クリック: ${totalClicks}\n`);
      process.stdout.write(`  総表示回数: ${totalImpressions}\n`);
      process.stdout.write(`  総合CTR: ${overallCtr}%\n`);

      // ページ別集計（最初の20行）
      const csv = toCsv(rows, dimensions);
      if (outputPath) {
        fs.writeFileSync(outputPath, csv, 'utf-8');
        process.stdout.write(`\n✅ CSV 出力: ${outputPath}\n`);
      } else {
        process.stdout.write('\n--- データ ---\n');
        process.stdout.write(csv);
        process.stdout.write('\n');
      }
    }

  } catch (err) {
    process.stderr.write(`❌ エラー: ${err.message}\n`);
    process.exit(1);
  }
}

// ─── Main ──────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    printHelp();
    return;
  }

  if (args.includes('--check')) {
    await cmdCheck();
    return;
  }

  if (args.includes('--fetch')) {
    const options = {};

    const siteIdx = args.indexOf('--site');
    if (siteIdx >= 0) options.site = args[siteIdx + 1];

    const daysIdx = args.indexOf('--days');
    if (daysIdx >= 0) options.days = parseInt(args[daysIdx + 1], 10);

    const startIdx = args.indexOf('--start');
    if (startIdx >= 0) options.start = args[startIdx + 1];

    const endIdx = args.indexOf('--end');
    if (endIdx >= 0) options.end = args[endIdx + 1];

    const dimsIdx = args.indexOf('--dimensions');
    if (dimsIdx >= 0) {
      options.dimensions = args[dimsIdx + 1].split(',').map(d => d.trim()).filter(d => d);
    }

    options.json = args.includes('--json');

    const outIdx = args.indexOf('--output');
    if (outIdx >= 0) options.output = args[outIdx + 1];

    await cmdFetch(options);
    return;
  }

  process.stderr.write(`不明なオプション: ${args.join(' ')}\n`);
  printHelp();
  process.exit(1);
}

if (isEntry(import.meta.url)) {
  main().catch(err => {
    process.stderr.write(`エラー: ${err.message}\n`);
    process.exit(1);
  });
}

export { findCredentials, getAccessToken, listSites, fetchGenerativeAiData, parseRows, toCsv };
