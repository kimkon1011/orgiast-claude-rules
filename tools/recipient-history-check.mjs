#!/usr/bin/env node
/**
 * recipient-history-check.mjs — 送信前に宛先の過去取引を確認する単独コマンド
 *
 * 使い方:
 *   node tools/recipient-history-check.mjs --to <addr>[,<addr>] [--cc <addr>] --body-file <file> [--premise-source <file>]... [--user <addr>] [--json]
 *
 * 終了コード: 0=pass / 1=block / 2=引数誤り
 */
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { checkRecipientHistory, formatRecipientEvidence } from './lib/recipient-history.mjs';
import { checkOutboundPremise } from './lib/outbound-premise.mjs';
import { searchGmail } from './gmail-search.mjs';

export async function runCli({ argv = process.argv.slice(2), search = searchGmail, judge,
  read = file => fs.readFileSync(file, 'utf8'), stdout = console.log, stderr = console.error } = {}) {
  try {
    const multi = { type: 'string', multiple: true, default: [] };
    const { values } = parseArgs({ args: argv, options: {
      to: multi, cc: multi, 'body-file': { type: 'string' }, 'premise-source': multi,
      user: { type: 'string', default: 'seisaku-team@orgiast.jp' }, json: { type: 'boolean' },
    } });
    const split = fields => fields.flatMap(field => field.split(',').map(s => s.trim()));
    const to = split(values.to), cc = split(values.cc), user = values.user;
    if (!to.length || !values['body-file'] || [...to, ...cc, user].some(addr => !/^[^\s,<>@]+@[\w.-]+\.[\w-]+$/u.test(addr))) {
      throw Error('宛先・ユーザーのアドレスと --body-file を確認してください。');
    }
    const body = read(values['body-file']);
    const sources = values['premise-source'].map(file => ({ text: read(file) }));
    const recipientHistory = await checkRecipientHistory({ to, cc, body, user, search });
    const outboundPremise = [...to, ...cc].some(a => !/@(?:[^@]+\.)?orgiast\.jp$/i.test(a))
      ? await checkOutboundPremise({ body, sources, judge }) : { decision: 'pass', reason: '', findings: [] };
    const blocked = [recipientHistory, outboundPremise].filter(r => r.decision === 'block');
    const decision = blocked.length ? 'block' : 'pass';
    if (values.json) stdout(JSON.stringify({ decision, recipientHistory, outboundPremise }));
    else {
      stdout(formatRecipientEvidence(recipientHistory));
      for (const r of blocked) stderr(r.reason);
      if (!blocked.length) stdout('通過');
    }
    return blocked.length ? 1 : 0;
  } catch (error) {
    stderr(error.message);
    return 2;
  }
}

if (isEntry(import.meta.url)) process.exitCode = await runCli();
