import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { searchGmail, getGmailThread } from './gmail-search.mjs';
import { addresses, EXCLUDED_ADDRESSES } from './outbound-reply-chase.mjs';
import { maskSummary } from './customer-reply-watch.mjs';
import { extractAskItems, parseExplicitDue, evaluate } from './lib/answer-pending.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const staff = new Set(JSON.parse(fs.readFileSync(path.join(here, '../config/staff-addresses.json'), 'utf8')).addresses.map(a => a.toLowerCase()));
const time = m => Number(m.internalDate) || Date.parse(m.date);
const external = a => !a.endsWith('@orgiast.jp') && !staff.has(a) && !EXCLUDED_ADDRESSES.test(a);
const empty = () => ({ pending: [], overdue: [], answered: 0, noReply: 0, scanned: 0, warnings: [], errors: [] });

async function repliesFor(sent, recipients, user, search, thread) {
  const { messages } = await thread({ user, threadId: sent.threadId });
  const replies = messages.filter(m => time(m) > time(sent) && !m.listUnsubscribe &&
    addresses(m.from).some(a => recipients.includes(a)));
  if (!replies.length) return [];
  // getGmailThread retrieves at most the last body. Fetch all matching IDs, including earlier answers.
  const ids = replies.map(r => r.id);
  const full = await search({ user, query: 'in:anywhere', pendingIds: ids, max: ids.length,
    withBody: true, concurrency: 4, bodyLimit: 50000 });
  if (full.messages.length !== ids.length) throw Error('Incomplete thread');
  return full.messages.map(m => ({ at: time(m), body: m.body })).sort((a, b) => a.at - b.at);
}

/** 返信ゼロは outbound-reply-chase.mjs の担当。 */
export async function scan({ users, daysBack, dueDays, now = Date.now() },
  { search = searchGmail, thread = getGmailThread, onAnswered } = {}) {
  const result = empty();
  for (const user of users) {
    let pageToken;
    do {
      let page;
      try {
        const options = { user, query: 'in:sent newer_than:' + daysBack + 'd', max: 100,
          withBody: true, pageToken, concurrency: 5, bodyLimit: 50000, allowPartial: true, timeoutMs: 30000 };
        page = await search(options);
        // A failed message must not discard the other messages or later pages.
        if (page.pendingIds?.length) {
          const retry = await search({ ...options, pendingIds: page.pendingIds, concurrency: 2 });
          page.messages.push(...retry.messages);
          page.skipped = (page.skipped || 0) + (retry.skipped || 0) + retry.pendingIds.length;
        }
      } catch (error) {
        result.errors.push(user + (/kim is calendar-only/.test(error.message) ? ' Gmail読み取り権限外' : ' 送信済み取得失敗'));
        break;
      }
      pageToken = page.nextPageToken;
      if (page.skipped) result.errors.push(user + ' 取得不能 ' + page.skipped + '件');
      for (const sent of page.messages) {
        result.scanned++;
        const recipients = addresses(sent.to).filter(external);
        if (!recipients.length || sent.listUnsubscribe) continue;
        const askItems = extractAskItems(sent.body);
        if (!askItems.length) continue;
        const key = sent.threadId + sent.id;
        try {
          const sentAt = new Date(time(sent)).toISOString();
          const replies = await repliesFor(sent, recipients, user, search, thread);
          const verdict = evaluate({ sentAt, askItems, replies, dueDays, now, explicitDue: parseExplicitDue(sent.body, sentAt) });
          const item = { key, threadId: sent.threadId, to: recipients.join(', '), subject: maskSummary(sent.subject),
            sentAt, askItems: askItems.map(({ kind, text }) => ({ kind, text: maskSummary(text) })), ...verdict };
          if (verdict.status === 'answered') {
            result.answered++;
            onAnswered?.(item);
          } else if (verdict.status === 'no-reply') {
            result.noReply++;
          } else if (verdict.status === 'pending') {
            result.pending.push(item);
            if (verdict.overdue) result.overdue.push(item);
          }
        } catch {
          result.errors.push(user + ' スレッド取得・判定失敗 ' + sent.threadId);
        }
      }
    } while (pageToken);
  }
  return result;
}

function run(tool, args) {
  return spawnSync(process.execPath, [path.join(here, tool + '.mjs'), ...args],
    { encoding: 'utf8', windowsHide: true, timeout: 180000 });
}

function register(item, id, summary) {
  const labels = { date: '日程・時期', amount: '金額・数量', yesno: '可否', free: '具体的な内容' };
  const kinds = [...new Set(item.askItems.map(a => labels[a.kind]))].join('・');
  const child = run('followup-ledger', ['add', '--id', id, '--to', item.to, '--channel', 'メール',
    '--chat', item.threadId, '--task', item.subject + ' / ' + summary,
    '--done-when', kinds + 'の回答が本文に書かれた返信を受領', '--kind', 'human', '--requested-by', 'ai',
    '--scope', 'external', '--requested-at', item.sentAt, '--due', item.dueAt,
    '--tema-check', '[TEMA-CHECK] 候補: 既存メールの自動照合 / 人による再確認。既存メールを自動照合し追加連絡・訪問・人の作業は不要。 [/TEMA-CHECK]']);
  // add itself checks the live ledger for the same ID before inserting. Never upsert.
  return child.status === 0 || child.stderr?.includes('同じ依頼IDが既にあります: ' + id);
}

function notify(item, id, summary, now) {
  const day = new Date(Date.parse(item.sentAt) + 9 * 3600000).toISOString().slice(0, 10);
  const last = item.lastReplyStatus === 'ack-only' ? '受領確認のみ' : item.lastReplyStatus ? '回答に該当せず' : '返信なし';
  const line = [item.to, item.subject, day + '送信', item.elapsedDays + '日経過', '未回収 ' + summary, '最終返信 ' + last].join('／');
  const file = path.join(os.tmpdir(), id + '-' + randomUUID() + '.txt');
  fs.writeFileSync(file, line, { flag: 'wx', mode: 0o600 });
  try {
    return run('kim-inbox', ['--add', '--kind', 'info', '--force-kind', '--source', 'outbound-answer-watch',
      '--dedupe-key', id + ':' + Math.floor(now / 86400000), '--body-file', file]).status === 0;
  } finally {
    fs.unlinkSync(file);
  }
}

export function persist(result, answered, file, { now = Date.now(), add = register, alert = notify } = {}) {
  const state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const stamp = new Date(now).toISOString();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (const item of [...answered, ...result.pending]) {
    const { key, status, dueAt } = item;
    if (status === 'no-reply') continue;
    const row = state[key] ??= { key, firstSeen: stamp, notifiedAt: null };
    Object.assign(row, { status, dueAt });
    if (status !== 'pending') continue;
    const id = 'ans-' + createHash('sha256').update(key).digest('hex').slice(0, 12);
    const summary = maskSummary(item.askItems.map(a => a.text).join('; '));
    if (!row.registered) {
      try { row.registered = !!add(item, id, summary); } catch { row.registered = false; }
      if (!row.registered) result.warnings.push(id + ' 台帳登録失敗');
    }
    if (item.overdue && !(now - Date.parse(row.notifiedAt) < 86400000)) {
      try {
        if (!alert(item, id, summary, now)) throw Error();
        row.notifiedAt = stamp;
      } catch { result.warnings.push(id + ' 通知失敗'); }
    }
  }
  const temp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(state), { flag: 'wx', mode: 0o600 });
  fs.renameSync(temp, file);
}

async function main() {
  const { values: args } = parseArgs({ options: {
    user: { type: 'string' }, 'days-back': { type: 'string', default: '30' },
    'due-days': { type: 'string', default: '3' }, json: { type: 'boolean' },
    'dry-run': { type: 'boolean' }, state: { type: 'string', default: path.join(os.homedir(), '.claude/answer-pending/state.json') },
  } });
  const daysBack = Number(args['days-back']), dueDays = Number(args['due-days']);
  if (!Number.isSafeInteger(daysBack) || daysBack < 1 || !Number.isSafeInteger(dueDays) || dueDays < 0) throw Error();
  const users = args.user ? [args.user] : ['kim@orgiast.jp', 'seisaku-team@orgiast.jp'];
  const answered = [];
  const result = await scan({ users, daysBack, dueDays }, { onAnswered: item => answered.push(item) });
  if (!args['dry-run']) {
    try { persist(result, answered, args.state); } catch { result.errors.push('状態ファイル処理失敗'); }
  }
  console.log(JSON.stringify(result, null, args.json ? 0 : 2));
  process.exitCode = result.errors.length ? 2 : result.overdue.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    console.log(JSON.stringify({ ...empty(), errors: ['引数または実行エラー'] }));
    process.exitCode = 2;
  });
}
