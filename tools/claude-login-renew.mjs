import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';

export function settings() {
  try { return JSON.parse(fs.readFileSync(new URL('../config/recover-apps.json', import.meta.url), 'utf8')); }
  catch { return null; }
}

export function expiryMs(auth) {
  const raw = auth.loginExpiresAt ?? auth.expiresAt ?? auth.expires_at ?? auth.tokenExpiresAt;
  return typeof raw === 'number' ? raw * (raw < 1e12 ? 1000 : 1) : Date.parse(raw);
}

export async function renew({ dryRun = false, launch = spawn, env = process.env, timeout = 90000,
  buttons = settings()?.approvalButtons, now = Date.now } = {}) {
  if (dryRun) return { steps: ['auth status', 'auth login --claudeai', '承認画面の確認・承認のみ', '期限延長の確認'] };
  const failure = screen => ({ state: 'needs-login', screen, detail: '本人かグロボの操作が要る' });
  if (!Array.isArray(buttons) || !buttons.length || !buttons.every(x => typeof x === 'string' && x.trim())) return failure('config');
  const end = now() + Math.min(timeout, 90000);
  const children = new Set();
  function start(file, args, extra = {}, onData = () => {}) {
    if (now() >= end) throw Error();
    const child = launch(file, args, { env: { ...env, ...extra }, windowsHide: true, stdio: ['ignore','pipe','pipe'] });
    children.add(child);
    let data = '';
    for (const pipe of [child.stdout, child.stderr]) pipe.on('data', chunk => {
      if (pipe === child.stdout) data = (data + chunk).slice(-65536);
      onData(String(chunk));
    });
    const done = new Promise(resolve => {
      child.once('error', () => resolve({ code: -1 }));
      // ブラウザがパイプを継承しても、終了した子の出力待ちは短時間で切り上げる。
      let drain;
      child.once('exit', code => {
        children.delete(child);
        drain = setTimeout(() => resolve({ code, data }), 250);
      });
      child.once('close', code => { clearTimeout(drain); children.delete(child); resolve({ code, data }); });
    });
    return done;
  }
  async function wait(promise, reserve = 0) {
    let timer;
    try {
      return await Promise.race([promise, new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('timeout')), Math.max(0, end - now() - reserve));
      })]);
    } finally { clearTimeout(timer); }
  }
  async function status() {
    const result = await wait(start('claude', ['auth','status','--json']));
    if (![0,1].includes(result.code)) throw Error();
    const auth = JSON.parse(result.data);
    if (typeof auth.loggedIn !== 'boolean') throw Error();
    return auth;
  }
  try {
    const before = await status();
    let capture, buffer = '';
    const state = new Promise(resolve => { capture = resolve; });
    // Bind the browser document to this particular CLI login. Never persist its URL.
    const login = start('claude', ['auth','login','--claudeai'], {}, chunk => {
      buffer = (buffer + chunk).slice(-32768);
      const match = buffer.match(/https:\/\/claude\.ai\/oauth\/authorize\?(?:[^\s]*?&)?state=([\w~-]{8,})(?:&|\s|\x1b)/);
      if (match) capture(match[1]);
    });
    const nonce = await wait(Promise.race([state, login.then(() => null)]), 6000);
    let screen = 'unknown';
    if (nonce) {
      const ps = fileURLToPath(new URL('./claude-login-approve.ps1', import.meta.url));
      const ui = await wait(start('powershell.exe', ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',ps],
        { LOGIN_STATE: nonce, LOGIN_BUTTONS: JSON.stringify(buttons) }), 6000);
      const label = ui.data?.trim();
      if (ui.code === 0 && ['approved','input','account','no-button','unknown'].includes(label)) screen = label;
      if (screen === 'approved') await wait(login, 5000);
    }
    const after = await status();
    const expiry = expiryMs(after);
    if (!['input','account','no-button'].includes(screen) && after.loggedIn && expiry > now() && expiry > expiryMs(before) && Number.isFinite(new Date(expiry).getTime()))
      return { state: 'fixed', screen, loginExpiresAt: new Date(expiry).toISOString() };
    return failure(screen);
  } catch (e) { return failure(e.message === 'timeout' ? 'timeout' : 'unknown'); }
  finally { for (const child of children) child.kill(); }
}

if (isEntry(import.meta.url)) {
  const dryRun = process.argv.includes('--dry-run');
  const result = process.platform === 'win32' || dryRun ? await renew({ dryRun }) : { state: 'skipped' };
  const code = result.state === 'needs-login' ? 10 : 0;
  process.stdout.write(JSON.stringify(result)+'\n', () => process.exit(code));
}
