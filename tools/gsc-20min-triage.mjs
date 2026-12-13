#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createSign } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const DEFAULT_KEY = 'C:/claude/claudecode/config/gsc-key.json';

export function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    out[arg.slice(2)] = argv[i + 1];
    i += 1;
  }
  return out;
}

export function aggregateComparison(beforeRows, afterRows, limit = 10) {
  const byPage = new Map();
  const add = (rows, side) => {
    for (const row of rows) {
      const page = row.keys?.[0];
      if (!page) continue;
      const current = byPage.get(page) || {
        page,
        before: { clicks: 0, impressions: 0, ctr: 0, position: null },
        after: { clicks: 0, impressions: 0, ctr: 0, position: null },
      };
      current[side] = {
        clicks: Number(row.clicks || 0),
        impressions: Number(row.impressions || 0),
        ctr: Number(row.ctr || 0),
        position: Number.isFinite(Number(row.position)) ? Number(row.position) : null,
      };
      byPage.set(page, current);
    }
  };
  add(beforeRows, 'before');
  add(afterRows, 'after');

  return [...byPage.values()]
    .map((row) => ({
      ...row,
      clickDelta: row.after.clicks - row.before.clicks,
      impressionDelta: row.after.impressions - row.before.impressions,
      ctrDelta: row.after.ctr - row.before.ctr,
      positionDelta:
        row.before.position === null || row.after.position === null
          ? null
          : row.after.position - row.before.position,
    }))
    .sort((a, b) => a.clickDelta - b.clickDelta || a.page.localeCompare(b.page))
    .slice(0, limit);
}

async function fetchRows(token, site, startDate, endDate) {
  const rows = [];
  for (let startRow = 0; ; startRow += 25000) {
    const response = await fetch(
      `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startDate,
          endDate,
          dimensions: ['page'],
          dataState: 'all',
          rowLimit: 25000,
          startRow,
        }),
      },
    );
    if (!response.ok) throw new Error(`GSC ${response.status}: ${(await response.text()).slice(0, 500)}`);
    const batch = (await response.json()).rows || [];
    rows.push(...batch);
    if (batch.length < 25000) return rows;
  }
}

async function getServiceAccountToken(keyPath) {
  const key = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'RS256', typ: 'JWT' });
  const claims = encode({
    iss: key.client_email,
    scope: SCOPE,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  });
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  const assertion = `${header}.${claims}.${signer.sign(key.private_key, 'base64url')}`;
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const json = await response.json();
  if (!response.ok || !json.access_token) throw new Error(`GSC token ${response.status}: ${JSON.stringify(json)}`);
  return json.access_token;
}

async function main() {
  const args = parseArgs(process.argv);
  const required = ['site', 'before-start', 'before-end', 'after-start', 'after-end', 'out'];
  const missing = required.filter((name) => !args[name]);
  if (missing.length) {
    console.error(`不足引数: ${missing.map((name) => `--${name}`).join(', ')}`);
    process.exit(2);
  }

  const keyPath = args.key || process.env.GOOGLE_SA_KEY || DEFAULT_KEY;
  if (!fs.existsSync(keyPath)) throw new Error(`GSCサービスアカウント鍵がありません: ${keyPath}`);
  const token = await getServiceAccountToken(keyPath);
  const [beforeRows, afterRows] = await Promise.all([
    fetchRows(token, args.site, args['before-start'], args['before-end']),
    fetchRows(token, args.site, args['after-start'], args['after-end']),
  ]);
  const result = {
    generatedAt: new Date().toISOString(),
    source: 'Google Search Console Search Analytics API (dataState=all)',
    site: args.site,
    windows: {
      before: { start: args['before-start'], end: args['before-end'] },
      after: { start: args['after-start'], end: args['after-end'] },
    },
    rowCounts: { before: beforeRows.length, after: afterRows.length },
    topClickLosses: aggregateComparison(beforeRows, afterRows, Number(args.limit || 10)),
  };
  const output = path.resolve(args.out);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  console.log(output);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((error) => { console.error(error.message); process.exit(1); });
