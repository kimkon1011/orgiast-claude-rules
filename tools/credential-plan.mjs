#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { secretKey, resolveLedgerDir, readLedger } from './lib/ai-account-ledger.mjs';
import { CredentialPlanError, loadPlanConfig, normalizeInventory, maskUsername, buildPlan, renderPlan, savePlan, loadPlans, findPlan, predictCard } from './lib/credential-plan.mjs';
import { collectPaymentInventory, paymentPayer } from './lib/payment-inventory.mjs';

export const INVENTORY_SQL = 'SELECT origin_url, username_value FROM logins';
export async function readChromeInventory(file, { importSqlite = () => import('node:sqlite') } = {}) {
  let DatabaseSync;
  try { ({ DatabaseSync } = await importSqlite()); }
  catch { throw Object.assign(new Error('この Node では読めない'), { code: 'SQLITE_UNAVAILABLE' }); }
  if (!DatabaseSync) throw Object.assign(new Error('この Node では読めない'), { code: 'SQLITE_UNAVAILABLE' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'credential-inventory-'));
  let db;
  try {
    const copy = path.join(dir, 'Login Data');
    fs.copyFileSync(file, copy);
    // WAL がある場合も同じ一時ディレクトリ内へコピーする。元DBは開かない。
    for (const suffix of ['-wal']) {
      try { fs.copyFileSync(file + suffix, copy + suffix); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    db = new DatabaseSync(copy, { readOnly: true });
    return normalizeInventory(db.prepare(INVENTORY_SQL).all().filter(row => row.origin_url).map(row => {
      let title = '';
      try { title = new URL(row.origin_url).hostname; } catch {}
      return { store: 'chrome', title, urls: [row.origin_url], username: row.username_value || '' };
    }), { skipInvalid: true });
  } finally {
    try { db?.close(); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
}

const flags = {
  plan: ['flow', 'url', 'account', 'actor', 'service', 'inventory', 'chrome-login-data', 'self-store', 'ledger-dir', 'write', 'json', 'payer', 'payment-inventory'],
  card: ['card-url', 'inventory', 'chrome-login-data', 'plan-dir', 'json'],
  inventory: ['chrome-login-data'],
  'payment-inventory': ['payer', 'json'],
};
export async function main(args = process.argv.slice(2), { output = console.log, config = loadPlanConfig(), env = process.env, home, now = new Date().toISOString(), importSqlite, executeOp } = {}) {
  if (args.some(arg => arg.startsWith('--') && secretKey(arg.split('=')[0]))) { output('秘密の引数は受け付けません'); return 64; }
  const command = args[0], options = {};
  if (!Object.hasOwn(flags, command)) { output('使い方: plan | card | inventory | payment-inventory'); return 64; }
  for (let i = 1; i < args.length; i++) {
    const key = args[i].slice(2);
    if (!args[i].startsWith('--') || !flags[command].includes(key) || Object.hasOwn(options, key)) { output('引数が不正です'); return 64; }
    if (key === 'json') options[key] = true;
    else if (key === 'write' && (!args[i + 1] || args[i + 1].startsWith('--'))) options[key] = true;
    else {
      if (!args[i + 1] || args[i + 1].startsWith('--')) { output('引数が不正です'); return 64; }
      options[key] = args[++i];
    }
  }
  try {
    if (command === 'payment-inventory') {
      const result = await collectPaymentInventory(paymentPayer(config, options.payer), { env, executeOp, home, now });
      output(JSON.stringify(result, null, 2)); return 0;
    }
    const inventoryInput = options.inventory ? JSON.parse(fs.readFileSync(options.inventory, 'utf8')) : [];
    let inventory = normalizeInventory(Array.isArray(inventoryInput) ? inventoryInput : inventoryInput?.items);
    let chromeSkipped = { nonWeb: 0, invalid: 0 };
    if (options['chrome-login-data']) {
      const chrome = await readChromeInventory(options['chrome-login-data'], { importSqlite });
      chromeSkipped = chrome.skipped;
      inventory.push(...chrome);
    }
    if (command === 'inventory') {
      if (!options['chrome-login-data']) { output('Chrome Login Data のパスが必要です'); return 64; }
      output(JSON.stringify({ items: inventory.map(({ username, ...item }) => ({ ...item, username: maskUsername(username) })), skipped: chromeSkipped }, null, 2)); return 0;
    }
    if (command === 'card') {
      const dirs = options['plan-dir'] ? [options['plan-dir']] : config.planDirs || [];
      const plans = dirs.flatMap(loadPlans);
      const prediction = predictCard({ cardUrl: options['card-url'], inventory, config });
      const plan = findPlan(plans, { domain: prediction.domain });
      const result = plan ? predictCard({ cardUrl: options['card-url'], inventory, config, plan }) : prediction;
      output(options.json ? JSON.stringify(result, null, 2) : `${result.domain}：段取り表${result.planFound ? 'あり' : 'なし'}・${result.card?.wouldOpen || 'カードなし'}（${result.card?.usable ? '使える' : '使えない'}：${result.card?.reason || 'カード非対応'}）`); return 0;
    }
    let ledger = [], ledgerUnreadable = false;
    try {
      const dir = resolveLedgerDir({ dir: options['ledger-dir'], env, home });
      fs.accessSync(dir, fs.constants.R_OK);
      ledger = readLedger(dir);
      ledgerUnreadable = ledger.some(entry => entry.validation.problems.some(problem => /読めません/.test(problem)));
      ledger = ledger.filter(entry => !entry.validation.problems.some(problem => /読めません/.test(problem)));
    } catch { ledgerUnreadable = true; }
    const plan = buildPlan({ flow: options.flow, url: options.url, account: options.account, actor: options.actor, service: options.service,
      inventory, inventorySkipped: chromeSkipped, ledger, selfStore: options['self-store'], now, payer: options.payer,
      paymentInventory: options['payment-inventory'] ? JSON.parse(fs.readFileSync(options['payment-inventory'], 'utf8')) : null }, config);
    if (ledgerUnreadable) {
      plan.checks[2].a += '。台帳を読めなかったため、読み取れた台帳だけで計画（読めたものが無ければ空）';
      plan.unknowns.push('台帳未確認：読めなかった台帳を確認してから実行する');
    }
    let written;
    if (options.write) {
      const dir = typeof options.write === 'string' ? options.write : config.planDirs?.find(dir => fs.existsSync(dir));
      if (!dir) { output('保存できる段取り表ディレクトリがありません'); return 3; }
      written = savePlan(dir, plan);
    }
    const blocked = plan.payment && plan.payment.verdict !== 'READY';
    if (blocked) output(`支払い未整備：${plan.payment.verdict}（${plan.payment.reasons.map(reason => reason.code).join('・')}）— カートへ進まない`);
    output(options.json ? JSON.stringify(written ? { ...plan, written } : plan, null, 2) : renderPlan(plan) + (written ? `\n保存先：${written}` : ''));
    return blocked ? 2 : 0;
  } catch (error) {
    if (error?.code === 'SQLITE_UNAVAILABLE') { output('この Node では読めない'); return 3; }
    if (error instanceof CredentialPlanError) { output(`credential-plan: ${error.message}`); return error.exitCode || 64; }
    output('credential-plan: 入力または読み書きに失敗しました（秘密保護のため例外原文は出力しません）'); return 64;
  }
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = await main(); }
  catch { console.error('credential-plan: 実行に失敗しました（秘密保護のため例外原文は出力しません）'); process.exitCode = 1; }
}
