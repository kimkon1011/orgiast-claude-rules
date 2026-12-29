#!/usr/bin/env node
/**
 * X-0085: GSC接続ツール
 *
 * Google Search Console API への接続を管理する。
 * サービスアカウント鍵の検出・API疎通確認・データ取得を行う。
 *
 * 使い方:
 *   node tools/x0085-gsc-connect.mjs --check       # 接続状態チェック
 *   node tools/x0085-gsc-connect.mjs --fetch       # データ取得（3ヶ月）
 *   node tools/x0085-gsc-connect.mjs --sites       # サイト一覧
 *   node tools/x0085-gsc-connect.mjs --help
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const GSC_SCOPES = ['https://www.googleapis.com/auth/webmasters.readonly'];

// ─── 鍵ファイル探索 ───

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
        const cred = JSON.parse(raw);
        if (cred.client_email && cred.private_key) {
          return { path: p, credentials: cred };
        }
      } catch {
        continue;
      }
    }
  }

  // 環境変数から
  const envKey = process.env.GOOGLE_SA_KEY;
  if (envKey) {
    try {
      const cred = JSON.parse(envKey);
      if (cred.client_email && cred.private_key) {
        return { path: 'GOOGLE_SA_KEY (env)', credentials: cred };
      }
    } catch {
      // not valid JSON
    }
  }

  return null;
}

// ─── GSC API 呼び出し（fetch を使ったシンプル実装） ───

async function getAccessToken(credentials) {
  // JWT を生成してアクセストークンを取得
  const header = { alg: 'RS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const claim = {
    iss: credentials.client_email,
    scope: GSC_SCOPES.join(' '),
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  };

  // base64url encode
  function b64u(str) {
    return Buffer.from(str).toString('base64url');
  }

  const payload = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(claim))}`;

  // 秘密鍵で署名（subtle crypto を使用）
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

async function fetchQueryData(accessToken, siteUrl, startDate, endDate) {
  const body = {
    startDate,
    endDate,
    dimensions: ['page', 'query', 'date'],
    rowLimit: 25000,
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
    throw new Error(`Query failed: ${resp.status} ${err}`);
  }

  const data = await resp.json();
  return data;
}

// ─── CLI ───

function printHelp() {
  console.log(`
X-0085: GSC接続ツール

使い方:
  node tools/x0085-gsc-connect.mjs --check       接続状態チェック
  node tools/x0085-gsc-connect.mjs --sites       サイト一覧
  node tools/x0085-gsc-connect.mjs --fetch       3ヶ月データ取得
  node tools/x0085-gsc-connect.mjs --fetch --days 30
  node tools/x0085-gsc-connect.mjs --help        このヘルプ

オプション:
  --site <url>    対象サイト（省略時は一覧の最初のサイト）
  --days <N>      取得日数（デフォルト: 90）
  --output <path> 出力CSVパス（デフォルト: seo/data/gsc-export.csv）
`);
}

async function cmdCheck() {
  console.log('\n=== GSC接続状態チェック ===\n');

  const cred = findCredentials();
  if (!cred) {
    console.log('❌ 認証情報が見つかりません\n');
    console.log('必要な設定:');
    console.log('  1. Google Cloud Console でサービスアカウントを作成');
    console.log('  2. Search Console API を有効化');
    console.log('  3. JSON鍵を config/gsc-credentials.json に保存');
    console.log('  4. Search Console でサイトの所有者権限を追加\n');
    console.log('詳細: docs/ai-news-x0085-seo-team-52-skills.md\n');
    process.exit(1);
  }

  console.log(`✅ 認証情報: ${cred.path}`);
  console.log(`   サービスアカウント: ${cred.credentials.client_email}`);
  console.log(`   プロジェクト: ${cred.credentials.project_id || 'N/A'}\n`);

  // API疎通確認
  try {
    const token = await getAccessToken(cred.credentials);
    console.log('✅ トークン取得成功');

    const sites = await listSites(token);
    console.log(`✅ サイト一覧取得成功（${sites.length}サイト）\n`);

    for (const site of sites) {
      console.log(`   ${site.permissionLevel || '?'}: ${site.siteUrl}`);
    }
    console.log();
  } catch (err) {
    console.log(`❌ API接続失敗: ${err.message}\n`);
    process.exit(1);
  }
}

async function cmdSites() {
  const cred = findCredentials();
  if (!cred) {
    console.error('❌ 認証情報が見つかりません');
    process.exit(1);
  }

  try {
    const token = await getAccessToken(cred.credentials);
    const sites = await listSites(token);

    console.log('\n=== GSC サイト一覧 ===\n');
    for (const site of sites) {
      console.log(`  ${site.permissionLevel.padEnd(20)} ${site.siteUrl}`);
    }
    console.log();
  } catch (err) {
    console.error(`❌ エラー: ${err.message}`);
    process.exit(1);
  }
}

async function cmdFetch(options = {}) {
  const days = options.days || 90;
  const outputPath = options.output || path.join(REPO_ROOT, 'seo', 'data', 'gsc-export.csv');

  const cred = findCredentials();
  if (!cred) {
    console.error('❌ 認証情報が見つかりません');
    process.exit(1);
  }

  try {
    const token = await getAccessToken(cred.credentials);

    // サイト一覧を取得
    const sites = await listSites(token);
    let targetSite = options.site;
    if (!targetSite) {
      if (sites.length === 0) {
        console.error('❌ Search Console に登録されたサイトがありません');
        process.exit(1);
      }
      targetSite = sites[0].siteUrl;
      console.log(`  対象サイト: ${targetSite}（一覧の最初のサイト）`);
    }

    const endDate = new Date();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const fmt = (d) => d.toISOString().split('T')[0];
    console.log(`  取得期間: ${fmt(startDate)} 〜 ${fmt(endDate)}`);

    const data = await fetchQueryData(token, targetSite, fmt(startDate), fmt(endDate));

    // CSV出力
    const rows = data.rows || [];
    if (rows.length === 0) {
      console.log('  データなし（Search Console にデータが蓄積されていません）');
      return;
    }

    const csvLines = ['page,query,date,clicks,impressions,ctr,position'];
    for (const row of rows) {
      const clicks = row.clicks || 0;
      const impressions = row.impressions || 0;
      const ctr = impressions > 0 ? ((clicks / impressions) * 100).toFixed(2) : '0';
      const position = row.position ? row.position.toFixed(1) : '0';
      csvLines.push(
        `"${row.keys[0]}","${row.keys[1]}","${row.keys[2]}",${clicks},${impressions},${ctr},${position}`
      );
    }

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, csvLines.join('\n'), 'utf-8');

    console.log(`\n✅ データ取得完了`);
    console.log(`   行数: ${rows.length}`);
    console.log(`   出力: ${outputPath}\n`);
  } catch (err) {
    console.error(`❌ エラー: ${err.message}`);
    process.exit(1);
  }
}

// ─── Main ───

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

  if (args.includes('--sites')) {
    await cmdSites();
    return;
  }

  if (args.includes('--fetch')) {
    const daysIdx = args.indexOf('--days');
    const days = daysIdx >= 0 ? parseInt(args[daysIdx + 1], 10) : 90;

    const siteIdx = args.indexOf('--site');
    const site = siteIdx >= 0 ? args[siteIdx + 1] : null;

    const outIdx = args.indexOf('--output');
    const output = outIdx >= 0 ? args[outIdx + 1] : null;

    await cmdFetch({ days, site, output });
    return;
  }

  console.error(`不明なオプション: ${args.join(' ')}`);
  printHelp();
  process.exit(1);
}

// ─── Entry ───

const isEntry = process.argv[1] && (
  path.resolve(process.argv[1]) === path.resolve(__filename) ||
  process.argv[1].endsWith('x0085-gsc-connect.mjs')
);

if (isEntry) {
  main().catch(err => {
    console.error('エラー:', err.message);
    process.exit(1);
  });
}

export { findCredentials, getAccessToken, listSites, fetchQueryData };
