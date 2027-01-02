#!/usr/bin/env node
// ふわVMの日次報告前に、設定フォルダごとの期限と更新結果を確認する。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { expiryMs, renew } from './claude-login-renew.mjs';
import { main as groboRequest } from './grobo-request.mjs';
import { isEntry } from './is-entry.mjs';

const registry = new URL('../config/claude-auth-accounts.json', import.meta.url);
const hour = 3600000;

function readStatus(launch, env) {
  const result = launch('claude', ['auth', 'status', '--json'], {
    env, encoding: 'utf8', windowsHide: true, timeout: 30000,
  });
  if (result.error || ![0, 1].includes(result.status)) throw Error();
  const auth = JSON.parse(result.stdout);
  if (auth.loggedIn === false) return null;
  const expiry = expiryMs(auth);
  if (result.status !== 0 || auth.loggedIn !== true || !Number.isFinite(new Date(expiry).getTime())) throw Error();
  return expiry;
}

function requestBody(row) {
  return [
    `SR-006：${row.host} の ${row.label} で Claude Code の再ログインを担当が開始します。`,
    'ふわから受け取る今回の承認URLを既存ブラウザで開き、AGENTS.md 指定の本人・組織の両方が一致するときだけ承認ボタンを押してください。',
    '入力欄・アカウント選択・不一致・不明なら何も押さず、停止した段だけを返してください。秘密やURLは記録しません。',
    '担当が同じ設定で期限を読み戻します。',
  ].join('\n');
}

async function inspect(account, options) {
  const { host, label, owner, route, configDir } = account;
  const { home, now, hours, launch, renewLogin, send, dispatch, out } = options;
  const dir = configDir.startsWith('~/') ? path.join(home, configDir.slice(2)) : configDir;
  const env = { ...options.env, CLAUDE_CONFIG_DIR: dir };
  const row = { host, label, owner, route, at: new Date(now()).toISOString() };
  let expiry;
  try { expiry = readStatus(launch, env); }
  catch { return { ...row, state: '取得失敗' }; }
  if (expiry !== null) {
    row.expiresAt = new Date(expiry).toISOString();
    if (expiry - now() > hours * hour) return { ...row, state: '期限内' };
  }
  let result;
  try { result = await renewLogin({ env }); }
  catch { return { ...row, state: '更新失敗' }; }
  row.at = new Date(now()).toISOString();
  if (result?.state === 'fixed' && expiryMs(result) > Math.max(now(), expiry ?? 0)) {
    return { ...row, state: '更新済み', expiresAt: new Date(expiryMs(result)).toISOString() };
  }
  if (result?.state !== 'needs-login') return { ...row, state: '更新失敗' };

  row.caseId = `relogin-${host}-${label}`;
  row.body = requestBody(row);
  if (!dispatch) return { ...row, state: '依頼文作成' };
  try {
    const file = path.join(out, row.caseId + '.txt');
    fs.writeFileSync(file, row.body, { mode: 0o600 });
    const receipt = await send(['--send', '--case', row.caseId, '--body-file', file, '--from', host]);
    if (!/^[\w-]+$/.test(receipt?.id ?? '') || !['sent', 'relayed', 'replied', 'stopped', 'done'].includes(receipt.status)) throw Error();
    return { ...row, at: new Date(now()).toISOString(), state: receipt.status, requestId: receipt.id };
  } catch { return { ...row, state: '依頼失敗' }; }
}

function markdown(rows) {
  const lines = ['# Claude Code のログイン期限', '', '| 環境 | ラベル | 担当 | 経路 | 期限 | 段 | 時刻 | 依頼ID |',
    '|---|---|---|---|---|---|---|---|'];
  for (const r of rows) lines.push(`| ${r.host} | ${r.label} | ${r.owner} | ${r.route} | ${r.expiresAt ?? '不明'} | ${r.state} | ${r.at} | ${r.requestId ?? '—'} |`);
  for (const r of rows) if (r.body) lines.push('', `## 依頼文 ${r.caseId}`, '', r.body);
  return lines.join('\n') + '\n';
}

export async function main(args, deps = {}) {
  const value = { type: 'string' }, flag = { type: 'boolean' };
  const { values } = parseArgs({ args, options: { accounts: value, hours: value, dispatch: flag, json: flag, out: value } });
  const hours = Number(values.hours ?? 120);
  if (!Number.isFinite(hours) || hours < 0 || values.hours === '') throw Error('時間が不正です');
  const home = deps.home ?? os.homedir();
  const out = values.out ?? path.join(home, 'gb-reports');
  const data = JSON.parse(fs.readFileSync(values.accounts ?? registry, 'utf8').replace(/^\uFEFF/, ''));
  const accounts = Array.isArray(data) ? data : data.accounts;
  if (!Array.isArray(accounts) || !accounts.length || accounts.some(a =>
    !a || !/^[\w-]+$/.test(a.label ?? '') || !/^[\w-]+$/.test(a.host ?? '') ||
    !a.owner || a.route !== 'SR-006' || typeof a.configDir !== 'string' || !a.configDir.trim())) throw Error('台帳が不正です');
  fs.mkdirSync(out, { recursive: true });
  const options = { home, out, hours, dispatch: values.dispatch, env: process.env, now: Date.now,
    launch: spawnSync, renewLogin: renew, send: groboRequest, ...deps };
  const rows = [];
  for (const account of accounts) rows.push(await inspect(account, options));
  const report = markdown(rows);
  fs.writeFileSync(path.join(out, 'latest-claude-auth-sweep.md'), report);
  const failed = rows.filter(r => r.state.endsWith('失敗')).length;
  const result = { rows, failed };
  (deps.print ?? console.log)(values.json ? JSON.stringify(result) : report);
  return result;
}

if (isEntry(import.meta.url)) {
  try {
    if ((await main(process.argv.slice(2))).failed) process.exitCode = 1;
  } catch {
    console.error('期限の確認に失敗しました。引数・台帳・出力先を確認してください。');
    process.exitCode = 2;
  }
}
