#!/usr/bin/env node
import fs from 'node:fs';
import { isEntry } from './is-entry.mjs';
import { secretKey } from './lib/ai-account-ledger.mjs';
import { loadPlanConfig } from './lib/credential-plan.mjs';
import { merchantAllowed } from './lib/payment-readiness.mjs';
import { runOp, paymentToken, paymentPayer, paymentReference, listPaymentItems } from './lib/payment-inventory.mjs';

function localUrl(value, protocols) {
  const url = new URL(value);
  if (!protocols.includes(url.protocol) || !['127.0.0.1', 'localhost'].includes(url.hostname)
    || url.username || url.password || url.search || url.hash) throw new Error('接続先が不正です');
  return url;
}

export async function connectCdp(url) {
  const ws = new WebSocket(url);
  let nextId = 0;
  const pending = new Map();
  const fail = () => {
    for (const { reject, timer } of pending.values()) { clearTimeout(timer); reject(new Error('CDP 接続に失敗しました')); }
    pending.clear();
  };
  ws.addEventListener('close', fail);
  ws.addEventListener('error', fail);
  ws.addEventListener('message', event => {
    let message;
    try { message = JSON.parse(event.data); } catch { fail(); ws.close(); return; }
    const request = pending.get(message.id);
    if (!request) return;
    clearTimeout(request.timer); pending.delete(message.id);
    if (message.error) request.reject(new Error('CDP 操作に失敗しました'));
    else request.resolve(message.result);
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { ws.close(); reject(new Error('CDP 接続に失敗しました')); }, 10_000);
    ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP 接続に失敗しました')); }, { once: true });
  });
  return {
    send(method, params) {
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP 操作に失敗しました')); }, 10_000);
        pending.set(id, { resolve, reject, timer });
        try { ws.send(JSON.stringify({ id, method, params })); }
        catch { clearTimeout(timer); pending.delete(id); reject(new Error('CDP 操作に失敗しました')); }
      });
    },
    close() { fail(); ws.close(); },
  };
}

export async function main(args = process.argv.slice(2), { config = loadPlanConfig(), env = process.env, home, output = console.log,
  executeOp = runOp, fetchPages = async url => {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error('ページ一覧を取得できません');
    return response.json();
  }, connect = connectCdp } = {}) {
  // 対応表の欄名は許すが、CLI へ秘密の値を渡す引数は受け付けない。
  const flags = ['payer', 'cdp', 'page-host', 'map', 'item', 'dry-run'];
  if (args.some(arg => arg.startsWith('--') && secretKey(arg.split('=')[0]))) { output('秘密の引数は受け付けません'); return 64; }
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const key = args[i].slice(2);
    if (!args[i].startsWith('--') || !flags.includes(key) || Object.hasOwn(options, key)) { output('引数が不正です'); return 64; }
    if (key === 'dry-run') options[key] = true;
    else {
      if (!args[i + 1] || args[i + 1].startsWith('--')) { output('引数が不正です'); return 64; }
      options[key] = args[++i];
    }
  }
  let cdp;
  try {
    const payer = paymentPayer(config, options.payer);
    const endpoint = localUrl(options.cdp, ['http:']);
    if (endpoint.pathname !== '/') throw new Error('接続先が不正です');
    const host = String(options['page-host'] || '').toLowerCase();
    if (!/^[a-z0-9.-]+$/.test(host) || !merchantAllowed(host, payer)) throw new Error('買い先が不正です');
    const map = JSON.parse(fs.readFileSync(options.map, 'utf8'));
    if (!map || typeof map !== 'object' || Array.isArray(map) || !Object.keys(map).length
      || Object.entries(map).some(([field, selector]) => !payer.requiredFields.includes(field)
        || typeof selector !== 'string' || !selector.trim())) throw new Error('対応表が不正です');
    const token = paymentToken(payer, env, { home });
    if (!options['dry-run'] && !token) { output('支払い保管庫のトークンがありません'); return 3; }
    const pages = await fetchPages(new URL('/json', endpoint).href);
    const matching = pages.filter(page => {
      try { const url = new URL(page.url); return page.type === 'page' && ['http:', 'https:'].includes(url.protocol)
        && !url.username && !url.password && url.hostname === host && merchantAllowed(url.hostname, payer); } catch { return false; }
    });
    if (matching.length !== 1) throw new Error('対象ページを一意に選べません');
    const page = matching[0];
    const socketUrl = localUrl(page.webSocketDebuggerUrl, ['ws:']);
    if (socketUrl.port !== endpoint.port) throw new Error('接続先が不正です');
    if (options['dry-run']) {
      output(`対象ページ：${host}`);
      for (const [field, selector] of Object.entries(map)) output(`${field}：${selector}`);
      return 0;
    }
    const opEnv = { ...env, OP_SERVICE_ACCOUNT_TOKEN: token };
    const items = await listPaymentItems(payer, { executeOp, env: opEnv });
    const item = options.item ? items.find(item => item.id === options.item) : items[0];
    if (!item) throw new Error('支払い項目がありません');
    cdp = await connect(socketUrl.href);
    for (const [field, selector] of Object.entries(map)) {
      let value = '', result;
      try {
        result = await executeOp(['read', paymentReference(payer, item.id, field)], { env: opEnv, stdio: ['ignore', 'pipe', 'pipe'] });
        if (result.status !== 0 || typeof result.stdout !== 'string') throw new Error('参照に失敗しました');
        value = result.stdout.replace(/[\r\n]+$/, ''); result.stdout = undefined;
        if (!value) throw new Error('参照に失敗しました');
        // 値は式へ埋め込まない。遷移・要素不在・非表示・無効な入力欄は挿入前に止める。
        const focused = await cdp.send('Runtime.evaluate', { expression: `(() => { if (location.hostname !== ${JSON.stringify(host)}) return false; const e = document.querySelector(${JSON.stringify(selector)}); if (!(e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement) || e.disabled || e.readOnly || !e.getClientRects().length) return false; e.focus(); return document.activeElement === e; })()`, returnByValue: true });
        if (focused?.exceptionDetails || focused?.result?.value !== true) throw new Error('入力欄を選べません');
        await cdp.send('Input.insertText', { text: value });
        output(`${field}：入力済み`);
      } catch { output(`${field}：失敗`); return 1; }
      finally { value = ''; if (result) result.stdout = undefined; }
    }
    return 0;
  } catch { output('op-fill：実行できません（秘密保護のため例外原文は出力しません）'); return 64; }
  finally { try { cdp?.close(); } catch {} }
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = await main(); }
  catch { console.error('op-fill：実行できません（秘密保護のため例外原文は出力しません）'); process.exitCode = 1; }
}
