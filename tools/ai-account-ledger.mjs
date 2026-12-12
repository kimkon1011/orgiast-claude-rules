#!/usr/bin/env node
import { isEntry } from './is-entry.mjs';
import { loadAccountConfig, resolveLedgerDir, readLedger, findAccount, writeCard, secretKey } from './lib/ai-account-ledger.mjs';
import { redactSecrets } from './lib/need-resolver.mjs';

export function main(args = process.argv.slice(2), { output = console.log, env = process.env, home, now = new Date().toISOString() } = {}) {
  if (args.some(arg => arg.startsWith('--') && secretKey(arg.split('=')[0]))) { output('秘密の引数は受け付けません'); return 64; }
  const options = {};
  for (let i = 1; i < args.length; i += 2) {
    if (!args[i].startsWith('--') || args[i + 1] == null || args[i + 1].startsWith('--')) { output('引数が不正です'); return 64; }
    options[args[i].slice(2)] = args[i + 1];
  }
  const config = loadAccountConfig(), dir = resolveLedgerDir({ dir: options.dir, env, home, config });
  const say = text => output(redactSecrets(text));
  const query = { domain: options.domain, username: options.username };
  if (!['add', 'prove', 'check', 'list'].includes(args[0])) { say('使い方: add | prove | check | list'); return 64; }
  if (args[0] !== 'list' && !options.domain) { say('ドメインが必要です'); return 64; }
  if (args[0] === 'add') {
    if (!options.service || !options['created-by']) { say('サービス・作成者が必要です'); return 64; }
    const fields = { service: options.service, domain: options.domain };
    for (const [flag, key] of Object.entries({ 'login-url': 'loginUrl', username: 'username', 'signup-email': 'signupEmail', owner: 'owner', 'created-by': 'createdBy' })) if (options[flag]) fields[key] = options[flag];
    const existing = findAccount(readLedger(dir, config), query).find(e => (e.card.username || e.card.signupEmail) === (fields.username || fields.signupEmail));
    fields.createdAt = options['created-at'] || existing?.card.createdAt || now;
    say(writeCard(dir, fields)); return 0;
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

if (isEntry(import.meta.url)) {
  try { process.exitCode = main(); } catch { console.error('ai-account-ledger: 実行に失敗しました（秘密保護のため例外原文は出力しません）'); process.exitCode = 1; }
}
