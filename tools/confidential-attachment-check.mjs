#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { isEntry } from './is-entry.mjs';
import { DEFAULT_KEY, mintDwdToken } from './lib/gmail-auth.mjs';
import { GMAIL_READONLY_SCOPE, DEFAULT_USER } from './gmail-draft.mjs';
import { gwsFetch } from './lib/gws-proxy.mjs';
import { checkAttachments, loadConfig } from './lib/confidential-attachment.mjs';
import { gmailJson, fetchAttachments } from './lib/confidential-attachment-gmail.mjs';

const USAGE = '使い方: node tools/confidential-attachment-check.mjs (--file <path> [--file <path> ...] | --draft <draftId> [--user <addr>]) [--json]';
export async function runCli({ argv = process.argv.slice(2), deps = {} } = {}) {
  const stdout = deps.stdout ?? console.log;
  try {
    if (argv.includes('--help')) { stdout(USAGE); return 0; }
    const args = { files: [] };
    for (let i = 0; i < argv.length; i++) {
      const key = argv[i];
      if (key === '--json') continue;
      if (!['--file', '--draft', '--user'].includes(key) || !argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(USAGE);
      const value = argv[++i];
      if (key === '--file') args.files.push(value);
      else { if (args[key]) throw new Error(USAGE); args[key] = value; }
    }
    if (Boolean(args.files.length) === Boolean(args['--draft']) || (args['--user'] && !args['--draft'])) throw new Error(USAGE);
    let attachments;
    if (args['--draft']) {
      if (!/^[A-Za-z0-9_-]+$/u.test(args['--draft'])) throw new Error(USAGE);
      const fetchImpl = deps.fetchImpl ?? gwsFetch;
      const token = await (deps.getToken ?? mintDwdToken)({ keyPath: DEFAULT_KEY, user: args['--user'] ?? DEFAULT_USER, scope: GMAIL_READONLY_SCOPE, fetchImpl });
      const user = args['--user'] ?? DEFAULT_USER;
      const config = deps.config ?? loadConfig();
      const options = { token, fetchImpl, user, allowedUsers: config.users, directFetch: deps.directFetch, localTokenOptions: deps.localTokenOptions };
      const draft = await gmailJson(`/drafts/${encodeURIComponent(args['--draft'])}?format=full`, options);
      attachments = await fetchAttachments(draft.message, options);
    } else attachments = args.files.map(file => ({ name: path.basename(file), data: (deps.readFile ?? fs.readFileSync)(file) }));
    const result = await checkAttachments(attachments, { config: deps.config ?? loadConfig(), deps: deps.extractDeps });
    stdout(argv.includes('--json') ? JSON.stringify(result) : `検出: ${result.blocked.length} / 未計測: ${result.unreadable.length} / 対象外: ${result.skipped.length}\n${JSON.stringify(result.results, null, 2)}`);
    return result.blocked.length ? 2 : result.unreadable.length ? 3 : 0;
  } catch (error) { stdout(JSON.stringify({ ok: false, errorKind: 'attachment_unreadable', error: error.message })); return 3; }
}
if (isEntry(import.meta.url)) process.exitCode = await runCli();
