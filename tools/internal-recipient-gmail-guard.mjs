#!/usr/bin/env node
export const GATE_CONTRACT = {"name": "internal-recipient-gmail-guard", "remedies": [{"kind": "repo-file", "ref": "tools/gate-remedies.md", "section": "internal-recipient-gmail-guard"}, {"kind": "repo-file", "ref": "tools/internal-recipients.default.json"}]};
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { readStdin } from './transcript-tail.mjs';
import { loadInternalPeopleEmails, normalizePeopleEmail } from './lib/internal-people.mjs';

export const GMAIL_WRITE_ACTIONS = ['create_draft', 'send_message', 'update_draft', 'reply', 'forward'];
export const TARGET = new RegExp(`^mcp__claude_ai_Gmail(?:_\\d+)?__(${GMAIL_WRITE_ACTIONS.join('|')})$`);
const RECIPIENT_FIELD = /^(?:to|cc|bcc|recipients?|to_?recipients?|cc_?recipients?|bcc_?recipients?|to_?addresses?|cc_?addresses?|bcc_?addresses?)$/i;
const TO_FIELD = /^(?:to|recipients?|to_?recipients?|to_?addresses?)$/i;
const CC_FIELD = /^(?:cc|cc_?recipients?|cc_?addresses?)$/i;
const BCC_FIELD = /^(?:bcc|bcc_?recipients?|bcc_?addresses?)$/i;
const ADDRESS_FIELD = /^(?:email|email_?address|address|value)$/i;

// GitHub の @メンションは「誰に届くか」が GitHub 側の通知になるため、内部ハンドルを同じ台帳で塞ぐ。
// 2026-09-18 実害: PR #413/#417/#424 で `gh pr comment --body '@kimkon1011 …'` が素通りした。
// 対象は gh の書き込み系コマンドだけ（読み取りや無関係な Bash では判定しない）。
export const SHELL_TOOLS = 'Bash|PowerShell';
export const SHELL_TOOL = new RegExp(`^(?:${SHELL_TOOLS})$`);
// register-hooks.mjs は add() がスクリプト名(basename)で重複判定し、syncMatcherFor が
// 同スクリプトを含む全 group の matcher をこの値へ上書きする。よって「Gmail 用」「Bash 用」の
// 2本登録はできない（2本目は no-op になり、1本目の matcher も潰れる）。matcher は1本に合成する。
export const HOOK_MATCHER = `${TARGET.source.replace(/^\^/, '').replace(/\$$/, '')}|${SHELL_TOOLS}`;
// gh の書き込み系。`--body` を伴う PR/Issue 本文・レビュー・コメントが該当する。
// 境界には引用符・バッククォートも含める。`bash -c "gh pr comment …"` の引用符の中や
// `` `gh pr comment …` `` のコマンド置換は「実行される gh」であり、`"` を境界から外すと
// 素通りする（2026-09-27 実測: LIVE 版で backtick / bash -lc / bash -c が pass していた）。
const GH_WRITE = /(?:^|[\s;&|("'`])gh\s+(?:pr|issue)\s+(?:comment|create|review|edit)\b/i;
// `gh api repos/o/r/issues/1/comments -f body='…'` のような REST 経由の投稿。
const GH_API_COMMENT = /(?:^|[\s;&|("'`])gh\s+api\b[^\n]*\/comments\b/i;
// 境界付きハンドル抽出。直後が英数/- なら長い別ハンドルの一部、直前がメールのローカル部
// （[A-Za-z0-9._%+-]）ならメールアドレスなので拾わない。
const MENTION = /(?<![\w.%+-])@([A-Za-z0-9][A-Za-z0-9-]{0,38})(?![A-Za-z0-9-])/g;
const EMAIL_ADDRESS = /[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+/gi;
const GMAIL_REST_WRITE_ENDPOINT = /https?:\/\/gmail\.googleapis\.com\/(?:upload\/)?gmail\/v1\/users\/[^/\s"'?]+\/(?:drafts|messages\/send)\b/i;
const GMAIL_REST_WRITE_INTENT = /(?:-X\s*POST\b|--request(?:[ =])POST\b|-d\b|--data(?:-raw|-binary)?\b|\/messages\/send\b)/i;

export function extractAddresses(toolInput) {
  const addresses = new Set();
  function visit(value, recipient = false) {
    if (typeof value === 'string') {
      if (recipient) for (const match of value.matchAll(new RegExp(EMAIL_ADDRESS.source, EMAIL_ADDRESS.flags))) addresses.add(match[0].toLowerCase());
    } else if (Array.isArray(value)) {
      for (const item of value) visit(item, recipient);
    } else if (value && typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) visit(item, RECIPIENT_FIELD.test(key) || (recipient && ADDRESS_FIELD.test(key)));
    }
  }
  visit(toolInput);
  return [...addresses];
}

export function isInternal(addr, ledger) {
  const normalized = String(addr).trim().toLowerCase();
  const domain = normalized.slice(normalized.lastIndexOf('@') + 1);
  return ledger.addresses.some((item) => item.trim().toLowerCase() === normalized)
    || ledger.peopleEmails?.has(normalizePeopleEmail(addr))
    || (normalized.includes('@') && ledger.domains.some((item) => item.trim().toLowerCase() === domain));
}

function internalLabel(internal, ledger) {
  return internal.some(addr => ledger.peopleEmails?.has(normalizePeopleEmail(addr)))
    ? '該当するメールアドレス' + internal.length + '件' : internal.join(', ');
}

function recipientAddresses(value) {
  return extractAddresses({ recipients: value });
}

function splitRecipientFields(input) {
  const fields = { to: [], cc: [], bcc: [] };
  function visit(value) {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (TO_FIELD.test(key)) fields.to.push(item);
      else if (CC_FIELD.test(key)) fields.cc.push(item);
      else if (BCC_FIELD.test(key)) fields.bcc.push(item);
      else visit(item);
    }
  }
  visit(input);
  return fields;
}

/**
 * 社内向け Gmail を止める共通判定。
 * To に外部宛が1件でもあれば社外向けメールなので、Cc/Bcc の社内宛は許可する。
 */
export function shouldBlockInternal({ to, cc, bcc } = {}, ledger) {
  const toAddresses = recipientAddresses(to);
  const allAddresses = [...new Set([
    ...toAddresses,
    ...recipientAddresses(cc),
    ...recipientAddresses(bcc),
  ])];
  return allAddresses.some((addr) => isInternal(addr, ledger))
    && !toAddresses.some((addr) => !isInternal(addr, ledger));
}

export function judge(hookInput, ledger) {
  if (!TARGET.test(hookInput?.tool_name || '')) return { decision: 'pass', addresses: [], internal: [] };
  if (/__forward$/u.test(hookInput.tool_name)) return { decision: 'pass', addresses: extractAddresses(hookInput.tool_input), internal: [] };
  const { to, cc, bcc } = splitRecipientFields(hookInput.tool_input);
  const addresses = extractAddresses({ to, cc, bcc });
  const internal = addresses.filter((addr) => isInternal(addr, ledger));
  if (!shouldBlockInternal({ to, cc, bcc }, ledger)) return { decision: 'pass', addresses, internal };
  const reason = `[INTERNAL-RECIPIENT] ${internal.join(', ')} は内部（社内・グループ会社・スタッフ）宛です。Claude が Discord の DM で送り、Gmail の下書き・送信は作らないでください。既存メールの転送は node tools/gmail-draft.mjs --forward <messageId> --to <宛先> で可能です。Discord で送れない時だけ、チャット本文に「宛先／用件／本文」をコピペできる完成形で表示してください。Gmail 下書きは顧客・取引先・外部の人宛だけ有効です。台帳: ~/.claude/internal-recipients.json`;
  return { decision: 'block', addresses, internal, reason: reason.replace(internal.join(', '), internalLabel(internal, ledger)) };
}

export function githubHandles(ledger) {
  const handles = ledger?.githubHandles;
  return Array.isArray(handles) ? handles.map((item) => String(item).trim().toLowerCase()).filter(Boolean) : [];
}

// 実行されない文字列（heredoc 本文・引用符の中身）を除いた「実行される文字列」を返す。
export function executableText(command) {
  const raw = String(command ?? '');
  const lines = raw.split(/\r?\n/);
  const resultLines = [];

  let inHeredoc = false;
  let delimiter = '';
  let dashOption = false;
  let keepHeredoc = false;

  const heredocRegex = /(<<|<<-)\s*(?:'([A-Za-z_]\w*)'|"([A-Za-z_]\w*)"|([A-Za-z_]\w*))/;
  const shellRegex = /\b(?:bash|sh|zsh|dash|ksh|pwsh|powershell)\b/i;

  for (const line of lines) {
    if (inHeredoc) {
      const lineNoCr = line.replace(/\r$/, '');
      const checkLine = dashOption ? lineNoCr.replace(/^\t+/, '') : lineNoCr;
      if (checkLine === delimiter) {
        inHeredoc = false;
        resultLines.push(line);
      } else {
        if (keepHeredoc) {
          resultLines.push(line);
        }
      }
    } else {
      resultLines.push(line);
      const match = line.match(heredocRegex);
      if (match) {
        inHeredoc = true;
        dashOption = (match[1] === '<<-');
        delimiter = match[2] || match[3] || match[4];
        const before = line.slice(0, match.index);
        keepHeredoc = shellRegex.test(before);
      }
    }
  }

  const processedText = resultLines.join('\n');

  // シングルクォート '...'（エスケープなし）とダブルクォート "..."（\ エスケープを考慮）を
  // 1個の空白に置換する。
  return processedText.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, ' ');
}

export function isGhWriteCommand(command) {
  const raw = String(command ?? '');
  const scan = executableText(raw);

  // 設計上の割り切り：
  // python -c / node -e のようなインタプリタのペイロード内は、テキストだけでは「データ」と
  // 「実行されるコード」を区別できないため除去側に倒す。これは意図した既知の割り切りで、
  // 直接の gh 呼び出しとシェル -c / heredoc 実行は引き続き塞ぐ。
  //
  // シェルの実行オプションは `-c` だけではない。`bash -lc '…'` / `sh -ec '…'` / `pwsh -Command`
  // のように引用符の中身が「実行される」形があるため、c を含むオプション束（`-[A-Za-z]*c[A-Za-z]*`）
  // と `-Command`（/i により同パターンに含まれる）をまとめて拾う。ここは fail-closed 側に倒す。
  const hasShellC = /\b(?:bash|sh|zsh|dash|ksh|pwsh|powershell)\b[^\n]*?\s-[A-Za-z]*c[A-Za-z]*\b/i.test(raw);
  const hasEval = /\b(?:eval|iex|Invoke-Expression)\b/i.test(raw);

  const scanCheck = (text) => {
    if (!/\bgh\b/.test(text)) return false;
    return GH_WRITE.test(text) || GH_API_COMMENT.test(text);
  };

  if (scanCheck(scan)) return true;
  if (hasShellC || hasEval) {
    if (scanCheck(raw)) return true;
  }
  return false;
}

export function extractMentions(command) {
  const handles = new Set();
  for (const match of String(command ?? '').matchAll(new RegExp(MENTION.source, MENTION.flags))) handles.add(match[1].toLowerCase());
  return [...handles];
}

export function isGmailRestWriteCommand(command) {
  const raw = String(command ?? '');
  return GMAIL_REST_WRITE_ENDPOINT.test(raw) && GMAIL_REST_WRITE_INTENT.test(raw);
}

export function extractCommandAddresses(command) {
  const addresses = new Set();
  for (const match of String(command ?? '').matchAll(new RegExp(EMAIL_ADDRESS.source, EMAIL_ADDRESS.flags))) {
    // form/query 風の `to=address@example.com` は、`=` が RFC 上ローカル部に使えるため
    // 素のメール正規表現では `to=address@example.com` 全体になる。宛先キーだけを除く。
    addresses.add(match[0].replace(/^(?:to|cc|bcc)=/i, '').toLowerCase());
  }
  return [...addresses];
}

export function judgeBash(hookInput, ledger) {
  if (!SHELL_TOOL.test(hookInput?.tool_name || '')) return { decision: 'pass', mentions: [], internal: [] };
  const command = String(hookInput?.tool_input?.command ?? '');
  if (isGmailRestWriteCommand(command)) {
    const addresses = extractCommandAddresses(command);
    const internal = addresses.filter((addr) => isInternal(addr, ledger));
    if (addresses.length && internal.length === addresses.length) {
      const reason = `[INTERNAL-RECIPIENT] ${internal.join(', ')} は内部（社内・グループ会社・スタッフ）宛です。Gmail REST API を使った下書き・送信は行わず、Claude が Discord の DM で送ってください。Discord で送れない時だけ、チャット本文に「宛先／用件／本文」をコピペできる完成形で表示してください。台帳: ~/.claude/internal-recipients.json`;
      return { decision: 'block', addresses, internal, reason: reason.replace(internal.join(', '), internalLabel(internal, ledger)) };
    }
  }
  if (!isGhWriteCommand(command)) return { decision: 'pass', mentions: [], internal: [] };
  const mentions = extractMentions(command);
  const internal = mentions.filter((handle) => githubHandles(ledger).includes(handle));
  if (!internal.length) return { decision: 'pass', mentions, internal };
  const reason = `[INTERNAL-MENTION] @${internal.join(', @')} は内部ハンドルです。GitHub のコメント・PR/Issue 本文で @メンションすると通知が GitHub 側に飛び、内部連絡が外部サービス経由になります（2026-09-18 実害: PR #413/#417/#424）。@ を外して名前はプレーンテキスト（例: kim）で書き、相手に渡すのは URL をチャットに出す形にしてください。台帳: ~/.claude/internal-recipients.json の githubHandles`;
  return { decision: 'block', mentions, internal, reason };
}

export function loadLedger({ home = process.env.ORGIAST_HOME || os.homedir() } = {}) {
  const read = (file) => {
    const ledger = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    if (!ledger || !['domains', 'addresses'].every((key) => Array.isArray(ledger[key]) && ledger[key].every((item) => typeof item === 'string'))) throw new Error('台帳の形式が不正です');
    // githubHandles は任意項目。既に ~/.claude/internal-recipients.json を持つ他PCを壊さないため
    // 未定義を許容する（欠けていてもキーを足さず、参照側で [] に倒す）。
    if (ledger.githubHandles !== undefined && (!Array.isArray(ledger.githubHandles) || !ledger.githubHandles.every((item) => typeof item === 'string'))) throw new Error('台帳の形式が不正です (githubHandles)');
    const peopleEmails = loadInternalPeopleEmails({ home });
    if (peopleEmails.size) ledger.peopleEmails = peopleEmails;
    return ledger;
  };
  try {
    return read(path.join(home, '.claude', 'internal-recipients.json'));
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('[INTERNAL-RECIPIENT] 台帳を読めないため default 台帳を使用します。');
    return read(new URL('./internal-recipients.default.json', import.meta.url));
  }
}

async function main() {
  try {
    const raw = await readStdin();
    if (!raw.trim()) return;
    const input = JSON.parse(raw);
    const toolName = input?.tool_name || '';
    const result = TARGET.test(toolName) ? judge(input, loadLedger())
      : SHELL_TOOL.test(toolName) ? judgeBash(input, loadLedger())
        : null;
    if (result?.decision === 'block') console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: result.reason } }));
  } catch {
    console.error('[INTERNAL-RECIPIENT] 入力または台帳を読めないため判定をスキップしました。');
  }
}

if (isEntry(import.meta.url)) await main();
