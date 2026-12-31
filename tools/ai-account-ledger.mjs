#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { loadAccountConfig, resolveLedgerDir, readLedger, findAccount, writeCard, secretKey, suggestNextAction, sweepOverdue, interceptorAccountEvents, sweepMissingCards, renderOverdueTable } from './lib/ai-account-ledger.mjs';
import { redactSecrets } from './lib/need-resolver.mjs';

export function main(args = process.argv.slice(2), { output = console.log, env = process.env, home, now = new Date().toISOString(), notify } = {}) {
  if (args.some(arg => arg.startsWith('--') && secretKey(arg.split('=')[0]))) { output('秘密の引数は受け付けません'); return 64; }
  const options = {};
  for (let i = 1; i < args.length; i += 2) {
    if (!args[i].startsWith('--') || args[i + 1] == null || args[i + 1].startsWith('--')) { output('引数が不正です'); return 64; }
    options[args[i].slice(2)] = args[i + 1];
  }
  const config = loadAccountConfig(), dir = resolveLedgerDir({ dir: options.dir, env, home, config });
  const say = text => output(redactLedgerOutput(text));
  const query = { domain: options.domain, username: options.username };
  if (!['add', 'prove', 'check', 'list', 'next', 'sweep'].includes(args[0])) { say('使い方: add | prove | check | list | next | sweep'); return 64; }
  if (args[0] !== 'list' && args[0] !== 'sweep' && !options.domain) { say('ドメインが必要です'); return 64; }
  if (args[0] === 'add') {
    if (!options.service || !options['created-by']) { say('サービス・作成者が必要です'); return 64; }
    const fields = { service: options.service, domain: options.domain };
    for (const [flag, key] of Object.entries({ 'login-url': 'loginUrl', username: 'username', 'signup-email': 'signupEmail', owner: 'owner', 'created-by': 'createdBy', store: 'store', 'password-origin': 'passwordOrigin' })) if (options[flag]) fields[key] = options[flag];
    if (fields.store && !config.stores.includes(fields.store)) { say('保存先が未対応です'); return 64; }
    if (fields.passwordOrigin && !['ai-generated', 'mail-initial', 'human-typed', 'unknown'].includes(fields.passwordOrigin)) { say('パスワードの出どころが不正です'); return 64; }
    const existing = findAccount(readLedger(dir, config), query).find(e => (e.card.username || e.card.signupEmail) === (fields.username || fields.signupEmail));
    fields.createdAt = options['created-at'] || existing?.card.createdAt || now;
    say(writeCard(dir, fields)); return 0;
  }
  if (args[0] === 'next') {
    const entries = findAccount(readLedger(dir, config), query);
    if (!entries.length) { say('台帳カードなし'); return 3; }
    const entry = entries.length === 1 ? entries[0] : entries.find(e => {
      const c = e.card; return [c.username, c.signupEmail].some(v => v && String(v).toLowerCase() === String(options.username || '').toLowerCase());
    });
    if (!entry) { say('アカウントを一意に指定してください'); return 64; }
    const result = suggestNextAction(entry.card, config);
    say(result.message);
    return result.exitCode;
  }
  if (args[0] === 'sweep') {
    try {
      const allEntries = readLedger(dir, config);
      if (allEntries.some(entry => entry.file === dir && entry.validation.problems.includes('台帳ディレクトリを読めません'))) throw new Error('台帳ディレクトリを読めません');
      const overdueMinutes = options['overdue-minutes'] ? Number(options['overdue-minutes']) : undefined;
      if (overdueMinutes != null && (!Number.isFinite(overdueMinutes) || overdueMinutes < 0)) { say('overdue-minutes が不正です'); return 64; }
      const { overdue: cardOverdue } = sweepOverdue(allEntries, config, { now, overdueMinutes });
      const interceptorStatePath = options['interceptor-state'] || path.join(home || env.USERPROFILE || os.homedir(), '.claude', 'ai-ask-interceptor', 'state.json');
      let missingCards = [], interceptorWarning = '';
      if (fs.existsSync(interceptorStatePath)) {
        try {
          const interceptorState = JSON.parse(fs.readFileSync(interceptorStatePath, 'utf8'));
          missingCards = sweepMissingCards(interceptorAccountEvents(interceptorState), allEntries, config, { now, overdueMinutes });
        } catch { interceptorWarning = '見張りの状態を読めない'; }
      }
      const overdue = [...cardOverdue, ...missingCards];
      fs.mkdirSync(dir, { recursive: true });
      const overdueFile = path.join(dir, '_overdue.md');
      const table = renderOverdueTable(overdue, now, config) + (interceptorWarning ? `\n${interceptorWarning}\n` : '');
      fs.writeFileSync(overdueFile, table);
      say(table.trimEnd());
      // kim-inbox: check existing writer patterns
      let state = {};
      const statePath = options.state || path.join(home || env.USERPROFILE || os.homedir(), '.claude', 'state', 'account-ledger-sweep.json');
      try { state = JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch { state = {}; }
      const written = state.written || {};
      const inboxPath = options.inbox;
      for (const entry of overdue) {
        const card = entry.card;
        const key = entry.missingCard ? `event:${entry.eventKey}` : `${card.domain}__${card.username || card.signupEmail}`;
        const lastWritten = written[key];
        const twentyFourHours = 24 * 60 * 60 * 1000;
        if (!lastWritten || Date.parse(now) - Date.parse(lastWritten) >= twentyFourHours) {
          written[key] = now;
          const next = entry.missingCard ? '`ai-account-ledger add --password-origin <分かる値か unknown>` でカードを作り、next の手順で保存まで' : suggestNextAction(card, config).message;
          const line = `${entry.missingCard ? '台帳カードなし' : '保存漏れ'}: ${card.service || '?'}・${card.domain}・${maskUsernameLocal(card.username || card.signupEmail || '')}（${card.createdBy || '?'}・${card.createdAt}）→ ${next}`;
          if (inboxPath) fs.appendFileSync(inboxPath, `${now}: ${line}\n`);
          else (notify || notifyKimInbox)({ home, env, line, key });
          say(line);
        }
      }
      // Remove resolved cards from state
      const currentKeys = new Set(overdue.map(e => e.missingCard ? `event:${e.eventKey}` : `${e.card.domain}__${e.card.username || e.card.signupEmail}`));
      for (const key of Object.keys(written)) { if (!currentKeys.has(key)) delete written[key]; }
      state.written = written;
      fs.mkdirSync(path.dirname(statePath), { recursive: true }); fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n');
      return overdue.length ? 2 : 0;
    } catch (error) {
      say(`台帳の一覧を読めません: ${error.message}`);
      return 1;
    }
  }
  const entries = args[0] === 'list' ? readLedger(dir, config) : findAccount(readLedger(dir, config), query);
  if (args[0] === 'prove') {
    if (entries.length !== 1) { say(entries.length ? 'アカウントを一意に指定してください' : '台帳カードなし'); return entries.length ? 64 : 3; }
    if (!config.stores.includes(options.store) || !options.proof || !options['fresh-signin-context']) { say('保存先・保存の証拠・別ブラウザでのサインイン確認状況が必要です'); return 64; }
    say(writeCard(dir, { ...entries[0].card, store: options.store, storeProof: options.proof, storedAt: options['stored-at'] || now, freshSigninAt: options['fresh-signin-at'] || now, freshSigninContext: options['fresh-signin-context'] }));
    return main(['check', '--dir', dir, '--domain', options.domain, ...(options.username ? ['--username', options.username] : [])], { output, env, home, now });
  }
  if (!entries.length && args[0] === 'check') { say('台帳カードなし'); return 3; }
  for (const entry of entries) say(`${entry.file}: ${entry.validation.complete ? '完全' : `不完全（不足: ${[...entry.validation.missing, ...entry.validation.problems].join('、')}）`}`);
  return entries.every(e => e.validation.complete) ? 0 : 2;
}

function redactLedgerOutput(value) {
  const publicValues = [];
  const protect = match => {
    const marker = `__LEDGER_PUBLIC_${String.fromCharCode(65 + publicValues.length)}__`;
    publicValues.push([marker, match]);
    return marker;
  };
  const protectedText = String(value)
    .replace(/\b\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:\d{2}))?\b/g, protect)
    .replace(/(?<!\d)\d+分\b/g, protect)
    .replace(/(?:[A-Za-z]:\\|\/)[^\s|、。]+/g, protect);
  let redacted = redactSecrets(protectedText);
  for (const [marker, original] of publicValues) redacted = redacted.split(marker).join(original);
  return redacted;
}

function maskUsernameLocal(value) {
  const name = String(value || '');
  const at = name.indexOf('@');
  return (at < 0 ? name : name.slice(0, at)).slice(0, 2) + '***' + (at < 0 ? '' : name.slice(at));
}

function notifyKimInbox({ home, env, line, key }) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-ledger-sweep-'));
  const bodyFile = path.join(tempDir, 'body.txt');
  try {
    fs.writeFileSync(bodyFile, `${line}\n`, { mode: 0o600 });
    const result = spawnSync(process.execPath, [fileURLToPath(new URL('./kim-inbox.mjs', import.meta.url)), '--add', 'info', '--body-file', bodyFile,
      '--dedupe-key', `account-ledger-sweep:${key}`, '--source', 'account-ledger-sweep'], { encoding: 'utf8', windowsHide: true, env: { ...env, ...(home ? { USERPROFILE: home, HOME: home } : {}) } });
    if (result.status !== 0) throw new Error('kim-inbox への記録に失敗しました');
  } finally { fs.rmSync(tempDir, { recursive: true, force: true }); }
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = main(); } catch { console.error('ai-account-ledger: 実行に失敗しました（秘密保護のため例外原文は出力しません）'); process.exitCode = 1; }
}
