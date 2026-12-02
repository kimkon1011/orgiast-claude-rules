#!/usr/bin/env node
// LINE Messaging API の無料枠消費を監視し、残り2割を切ったら kim-inbox へ ask を積む。
// 毎日 09:00 に定期実行（OrgiastLineQuotaWatch）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readEnvValue } from './env-kv.mjs';
import { loadSecrets } from './lib/line-group-access.mjs';

const TOOL_DIR = () => path.dirname(fileURLToPath(import.meta.url));

const STATE_FILE = path.join(os.homedir(), '.claude', 'line-quota-watch-state.json');
const LINE_API_QUOTA = 'https://api.line.me/v2/bot/message/quota';
const LINE_API_CONSUMPTION = 'https://api.line.me/v2/bot/message/quota/consumption';

// E.g. from an archived scratchpad (the path may differ each session).
const ENV_DEV_CANDIDATES = [
  // The scratchpad path from the task memory (may not exist).
  path.join(os.homedir(), 'AppData', 'Local', 'Temp', 'claude', 'ff7cdd98b5c14630', '16275a1e-19bb-47c3-8694-f04ec4dd1c9a', 'scratchpad', 'kimlink', '.env.dev'),
];

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return {}; }
}

function writeState(state) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  const tmp = `${STATE_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, STATE_FILE);
}

// Resolve token: env var → .env.dev scratchpad → loadSecrets (Vercel etc.)
async function resolveToken() {
  if (process.env.LINE_CHANNEL_ACCESS_TOKEN) {
    return process.env.LINE_CHANNEL_ACCESS_TOKEN;
  }
  for (const candidate of ENV_DEV_CANDIDATES) {
    try {
      const val = readEnvValue(candidate, 'LINE_CHANNEL_ACCESS_TOKEN');
      if (val) return val;
    } catch { /* file gone, try next */ }
  }
  // Fallback: loadSecrets from line-group-access.mjs (Vercel → env file)
  const secrets = await loadSecrets();
  if (secrets.LINE_CHANNEL_ACCESS_TOKEN) {
    return secrets.LINE_CHANNEL_ACCESS_TOKEN;
  }
  return null;
}

export async function fetchLineQuota(token, { fetchImpl = fetch } = {}) {
  const headers = { Authorization: `Bearer ${token}` };
  const quotaRes = await fetchImpl(LINE_API_QUOTA, { headers });
  if (!quotaRes.ok) throw new Error(`quota API ${quotaRes.status}: ${await quotaRes.text()}`);
  const quota = await quotaRes.json();
  const usageRes = await fetchImpl(LINE_API_CONSUMPTION, { headers });
  if (!usageRes.ok) throw new Error(`consumption API ${usageRes.status}: ${await usageRes.text()}`);
  const usage = await usageRes.json();
  return { type: quota.type, value: quota.value, totalUsage: usage.totalUsage };
}

// 実際の kim-inbox 登録。テスト時はスタブで置き換えられる。
export function notifyInbox(text, { execImpl = execFileSync } = {}) {
  const tool = new URL('./kim-inbox.mjs', import.meta.url).path;
  const tmp = path.join(os.tmpdir(), `line-quota-notice-${process.pid}.txt`);
  try {
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    return execImpl(process.execPath, [tool, '--add', '--kind', 'ask', '--force-kind',
      '--dedupe-key', `line-quota-watch-${new Date().toISOString().slice(0, 7)}`,
      '--source', 'line-quota-watch',
      '--body-file', tmp
    ], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
}

export async function main({ now = new Date(), fetchImpl = fetch, execImpl = execFileSync } = {}) {
  const token = await resolveToken();
  if (!token) {
    console.error('LINE_CHANNEL_ACCESS_TOKEN が取得できませんでした');
    return { action: 'no-token', exitCode: 2 };
  }

  const { type, value, totalUsage } = await fetchLineQuota(token, { fetchImpl });

  // type が none（無制限）なら何もしない
  if (type === 'none') return { action: 'unlimited' };

  if (type !== 'limited') {
    console.error(`想定外の quota type: ${type}`);
    return { action: 'unknown-type', exitCode: 2 };
  }

  const ratio = value > 0 ? totalUsage / value : 1;
  const state = readState();
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const monthState = state[monthKey] || {};

  const exhausted = totalUsage >= value;
  const warned = !exhausted && ratio >= 0.8;

  if (!exhausted && !warned) {
    // 正常範囲。何もしない。
    return { action: 'ok', type, value, totalUsage, ratio: +ratio.toFixed(3) };
  }

  // 既に同じ月に同じ判定を通知済みならスキップ
  const verdictKey = exhausted ? 'exhausted' : 'warned';
  if (monthState[verdictKey]) {
    return { action: `already-${verdictKey}`, type, value, totalUsage, ratio: +ratio.toFixed(3) };
  }

  // kim-inbox に ask を積む
  const accountName = '@458zwuhb';
  const body = [
    exhausted
      ? `【LINE無料枠 使い切り】${accountName} が今月の無料枠を使い切りました。`
      : `【LINE無料枠 残り僅か】${accountName} の無料枠が残り2割を切りました。`,
    '',
    `月: ${monthKey}`,
    `枠: ${type} ${value}`,
    `消費: ${totalUsage} / ${value} (${(ratio * 100).toFixed(1)}%)`,
    '',
    exhausted
      ? 'カフェ日報をはじめ、すべてのグループへの push が届かなくなります。'
      : 'このまま使い続けると、カフェ日報が届かなくなる可能性があります。',
    '',
    '恒久策の候補:',
    '- LINE ライトプラン（月5,000円 / 5,000通）にアップグレード → 翌月1日から反映',
    '- push の頻度を減らす（日報の reply 化など）',
    '',
    `通知元: line-quota-watch`,
  ].join('\n');

  notifyInbox(body, { execImpl });

  // 状態を保存
  monthState[verdictKey] = true;
  state[monthKey] = monthState;
  writeState(state);

  return { action: verdictKey, type, value, totalUsage, ratio: +ratio.toFixed(3) };
}

// 直接実行時
if (process.argv[1] !== '--test') {
  main().then(result => {
    if (result.exitCode) process.exitCode = result.exitCode;
  }).catch(err => {
    console.error(err.message);
    process.exitCode = 1;
  });
}