#!/usr/bin/env node
export const GATE_CONTRACT = {"name":"share-before-send-gate","remedies":[{"kind":"repo-file","ref":"tools/drive-share.mjs"}]};
import fs from 'node:fs';
import path from 'node:path';
import { extractFileId } from './lib/drive-share.mjs';
import { extractShareLinks, getOwnOAuthToken, judgeShareSend } from './lib/share-perm-live.mjs';
import { extractAddresses } from './internal-recipient-gmail-guard.mjs';
import { readStdin } from './transcript-tail.mjs';
import { isEntry } from './is-entry.mjs';

export const HOOK_MATCHER = 'mcp__claude_ai_Discord[^|]*__(send_dm|send_message|reply_message)|mcp__claude_ai_Gmail(?:_\\d+)?__([^|]*send[^|]*|create_draft|reply|forward|update_draft)|mcp__beeper__send_message|mcp__claude_ai_Slack[^|]*__.*send.*|Bash|PowerShell';
const TARGET = new RegExp(`^(?:${HOOK_MATCHER})$`);
const SHELL = /^(?:Bash|PowerShell)$/;
export function fileIds(text) {
  return [...new Set((String(text).match(/https?:\/\/(?:docs|drive)\.google\.com\/[^\s<>"'\\)\]。]+/g) ?? []).map(extractFileId).filter(Boolean))];
}
/** Keep each URL: two URLs for the same ID can have different login/Office behavior. */
export function driveUrls(text) {
  return [...new Set(String(text).match(/https?:\/\/(?:docs|drive)\.google\.com(?=[/\s]|$)[^\s<>"'\\)\]。」、]+/gi) ?? [])];
}

const EXTERNAL_MIMES = new Set(['application/pdf', 'application/vnd.google-apps.folder', ...['document', 'spreadsheet', 'presentation', 'drawing', 'form'].map(type => `application/vnd.google-apps.${type}`)]);
const loginUrl = url => /(?:^|\.)accounts\.google\.com$/i.test(url.hostname) || /\/ServiceLogin(?:[/?]|$)/i.test(url.pathname);
const googleDownloadUrl = url => url.protocol === 'https:' && !url.username && !url.password && !url.port &&
  /(?:^|\.)(?:google\.com|googleusercontent\.com)$/.test(url.hostname);

/** Strict external delivery check. No ledger, individual shares or anonymous fallback prove permissions. */
export async function checkExternalLinks(text, dependencies = {}) {
  if (extractShareLinks(text).some(link => link.provider !== 'google')) return { decision: 'block', checks: [], reason: '未対応ストレージ: 本人OAuthで権限照会できないため送信停止。相手個人へ共有し、開けることを確認してください。' };
  const urls = driveUrls(text);
  if (!urls.length) return { decision: 'pass', checks: [] };
  const deadline = Date.now() + (dependencies.timeoutMs ?? 15000);
  const getToken = dependencies.getToken ?? getOwnOAuthToken;
  const fetchImpl = dependencies.fetchImpl ?? globalThis.fetch;
  const apiFetch = dependencies.apiFetch ?? fetchImpl;
  const checks = [];
  for (const originalUrl of urls) {
    const check = { url: originalUrl };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(0, deadline - Date.now()));
    const signal = controller.signal;
    const json = async (url, token) => {
      signal.throwIfAborted();
      const response = await apiFetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal });
      if (!response.ok) throw Error(`Drive API HTTP ${response.status}`);
      return response.json();
    };
    try {
      if (Date.now() >= deadline) throw Object.assign(Error(), { name: 'TimeoutError' });
      let current = new URL(originalUrl);
      const id = extractFileId(originalUrl);
      if (!id || current.protocol !== 'https:') throw Error('Drive/Docs URL が不正です');
      if ([...current.searchParams].some(([key, value]) => key.toLowerCase() === 'rtpof' && value.toLowerCase() === 'true')) throw Error('rtpof=true の Office 表示URLは送れません');
      const token = await getToken({ signal, fetchImpl, home: dependencies.home, timeoutMs: Math.max(1, deadline - Date.now()) });
      const base = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`;
      const meta = await json(`${base}?fields=mimeType,driveId&supportsAllDrives=true`, token);
      if (meta.driveId) throw Error('共有ドライブの権限を確認できません');
      check.mimeType = meta.mimeType;
      if (!EXTERNAL_MIMES.has(meta.mimeType) && !meta.mimeType?.startsWith('video/')) throw Error(`Google形式・PDF・動画・フォルダのいずれかが必要です（${meta.mimeType ?? 'MIME不明'}）`);
      // A native file can still have a URL requesting an Office download.
      if (/(?:\.|\/export\/)(?:pptx?|xlsx?|docx?)(?:$|[/?#])/i.test(current.pathname) ||
          [...current.searchParams].some(([key, value]) => /^(?:format|exportFormat|mimeType)$/i.test(key) && /^(?:pptx?|xlsx?|docx?)$|officedocument|msword|ms-excel|ms-powerpoint/i.test(value))) throw Error('Office形式の書き出しURLは送れません');
      const permissions = [], pages = new Set();
      let pageToken;
      do {
        const result = await json(`${base}/permissions?${new URLSearchParams({ fields: 'nextPageToken,permissions(type,role,allowFileDiscovery,deleted,expirationTime)', supportsAllDrives: 'true', ...(pageToken ? { pageToken } : {}) })}`, token);
        if (!Array.isArray(result.permissions)) throw Error('権限照会結果が不正です');
        permissions.push(...result.permissions); pageToken = result.nextPageToken;
        if (pageToken && (typeof pageToken !== 'string' || pages.has(pageToken))) throw Error('権限照会結果が不正です');
        pages.add(pageToken);
      } while (pageToken);
      const publicPermissions = permissions.filter(p => p.type === 'anyone' && !p.deleted && (!p.expirationTime || Date.parse(p.expirationTime) > Date.now()));
      if (publicPermissions.length !== 1 || publicPermissions[0].role !== 'reader' || publicPermissions[0].allowFileDiscovery !== false) throw Error('anyoneWithLink reader（検索非公開）が必要です');
      for (let hop = 0; ; hop++) {
        if (loginUrl(current)) throw Error('ログイン画面への転送を検出しました');
        if (!googleDownloadUrl(current)) throw Error('Google以外または不正な転送先です');
        // Do not forward API headers or cookies, even across redirects.
        const response = await fetchImpl(current.href, { redirect: 'manual', credentials: 'omit', signal });
        const location = response.headers.get('location');
        if (location && loginUrl(new URL(location, current))) throw Error('ログイン画面への転送を検出しました');
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          await response.body?.cancel();
          if (!location || hop >= 5) throw Error('転送回数超過またはLocationなし');
          current = new URL(location, current); continue;
        }
        if (response.status !== 200) throw Error(`未ログイン取得 HTTP ${response.status}`);
        if (response.url && loginUrl(new URL(response.url))) throw Error('ログイン画面を検出しました');
        const type = response.headers.get('content-type') ?? '';
        if (type.startsWith('text/') || type.includes('html') || !type) {
          const html = await response.text();
          // Public viewers include a Sign in link too; only a login page/form or redirect is a failure.
          if (/<title[^>]*>\s*(?:Sign in|Google Accounts|ログイン)/i.test(html) ||
              /<form\b[^>]*action=["'][^"']*(?:accounts\.google\.com|ServiceLogin|signin)/i.test(html) ||
              /(?:location(?:\.href)?\s*=|http-equiv=["']refresh["'])[^\n]{0,300}ServiceLogin/i.test(html)) throw Error('HTTP 200 のログイン画面を検出しました');
        } else await response.body?.cancel();
        check.httpStatus = response.status; check.finalUrl = current.href; check.ok = true; break;
      }
    } catch (error) {
      // Token/network error bodies can contain private information. Return only actionable categories.
      check.ok = false;
      check.reason = controller.signal.aborted || ['AbortError', 'TimeoutError'].includes(error?.name) ? '確認がタイムアウトしました' :
        /^(?:Drive API HTTP \d{3}|Google形式|Office形式|rtpof=true|Drive\/Docs URL|anyoneWithLink|ログイン画面|Google以外|転送回数|未ログイン取得|HTTP 200)/.test(error?.message ?? '') ? error.message : 'Drive認証・権限照会または未ログイン取得に失敗しました';
    } finally { clearTimeout(timer); }
    checks.push(check);
  }
  const failures = checks.filter(x => !x.ok);
  return { decision: failures.length ? 'block' : 'pass', checks, ...(failures.length ? { reason: failures.map(x => x.reason).join('\n') } : {}) };
}

export async function assertExternalLinks(text, dependencies) {
  const result = await checkExternalLinks(text, dependencies);
  if (result.decision === 'block') throw Error(`[SHARE-BEFORE-SEND] ${result.reason}`);
  return result;
}

export async function externalBodyFileMain(argv, dependencies) {
  try {
    if (argv.length !== 2 || argv[0] !== '--external-body-file' || !argv[1]) throw Error('Usage: --external-body-file <file>');
    const result = await checkExternalLinks(fs.readFileSync(argv[1], 'utf8'), dependencies);
    console.log(JSON.stringify(result));
    return result.decision === 'block' ? 2 : 0;
  } catch { console.error('[SHARE-BEFORE-SEND] 社外本文を検証できませんでした'); return 2; }
}
function tokens(command) {
  return (command.match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) ?? []).map(t => t.replace(/(["'])(.*?)\1/g, '$2'));
}
const SEND_SCRIPT = /\b(?:[\w-]*(?:beeper|line|messenger|slack|send-|discord-post)[\w-]*|discord-dm|gmail-draft)\.(?:mjs|ps1)\b/i;
function isTarget(input) {
  return TARGET.test(input?.tool_name ?? '') && (!SHELL.test(input.tool_name) || SEND_SCRIPT.test(String(input.tool_input?.command ?? '')));
}

export async function judge(input, deps = {}) {
  if (!input || typeof input !== 'object') throw Error('hook 入力が不正です');
  if (!isTarget(input)) return { decision: 'pass' };
  const args = input.tool_input ?? {};
  let text = JSON.stringify(args), recipients = [];
  if (SHELL.test(input.tool_name)) {
    text = String(args.command ?? '');
    const argv = tokens(text);
    const gmail = /\bgmail-draft\.mjs\b/i.test(text);
    const ambiguous = [...text.matchAll(new RegExp(SEND_SCRIPT.source, 'gi'))].length > 1;
    let unknownRecipient = false;
    for (let i = 0; i < argv.length; i++) {
      const recipient = argv[i].match(/^--(to|cc|bcc|to-email)(?:=(.*))?$/);
      if (recipient && (gmail || recipient[1] === 'to-email')) {
        const emails = extractAddresses({ to: recipient[2] ?? argv[++i] });
        if (!emails.length) unknownRecipient = true;
        recipients.push(...emails);
        continue;
      }
      const match = argv[i].match(/^--(?:body-file|message-file|content-file|text-file)(?:=(.*))?$/);
      if (!match) continue;
      const file = match[1] ?? argv[++i];
      try {
        if (!file) throw Error();
        text += '\n' + fs.readFileSync(path.resolve(input.cwd || process.cwd(), file), 'utf8');
      } catch {
        return { decision: 'block', checks: [], reason: '本文ファイルを読み取れないため送信停止。' };
      }
    }
    // Do not use a different command's recipient as proof for an unaddressed send.
    if (ambiguous || unknownRecipient) recipients = [];
  } else if (/Gmail/.test(input.tool_name)) recipients = extractAddresses(args);
  else if (typeof args.to_email === 'string' || typeof args.toEmail === 'string') recipients = extractAddresses({ to: args.to_email ?? args.toEmail });

  const result = await judgeShareSend({ text, recipients, channel: input.tool_name, deps });
  // For external mail, direct/domain permissions suffice; public-link delivery
  // retains the existing three checks. Unknown access must never fall back.
  if (recipients.some(e => !/@orgiast\.jp$/i.test(e)) && result.checks?.length &&
      result.checks.every(c => ['allowed', 'denied'].includes(c.status)) &&
      result.checks.some(c => c.access.some(r => !r.personal))) {
    const publicIds = new Set(result.checks.filter(c => c.access.some(r => !r.personal)).map(c => c.fileId));
    const publicText = extractShareLinks(text).filter(l => publicIds.has(l.id)).map(l => l.url).join('\n');
    const external = await (deps.checkExternal ?? (body => checkExternalLinks(body, { ...deps, timeoutMs: Math.min(deps.timeoutMs ?? 5000, 5000) })))(publicText);
    if (external.decision === 'pass') return external;
    return result.decision === 'block' ? result : { decision: 'block', checks: external.checks, reason: '社外向け公開リンクの3点確認に失敗しました。相手個人の共有権限を確認してください。\n' + result.checks.flatMap(c => c.access.filter(r => !r.personal).map(r => `node tools/drive-share.mjs --id ${c.fileId} --to ${r.email}（個人に付与。社内=編集者、社外=コメント可。通知メールなし）`)).join('\n') };
  }
  return result;
}

function deny(reason) {
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }));
}

export async function main({ read = readStdin, evaluate = judge } = {}) {
  let input;
  try {
    const raw = await read();
    if (!raw.trim()) return;
    input = JSON.parse(raw);
    const result = await evaluate(input);
    if (result.decision === 'block') deny(result.reason);
  } catch {
    // A target send with an unreadable body or a failed judgement is unsafe.
    if (isTarget(input)) deny('共有権限の判定に失敗したため送信停止。宛先個人への共有を確認してください。');
    else console.error('[SHARE-BEFORE-SEND] 判定をスキップ: 入力または判定エラー');
  }
}
if (isEntry(import.meta.url)) {
  if (process.argv.length > 2) process.exitCode = await externalBodyFileMain(process.argv.slice(2));
  else await main();
}
