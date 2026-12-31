#!/usr/bin/env node
// XC90（ユーカーパック A000113836）の「名義変更完了」連絡メールを毎日監視する。
// 発端: 2026-10-21 のセッション終了宣言「名義変更完了メールをクラウド監視 routine が引き続き監視し、届いたら拾う」。
// クラウド Routine（claude.ai）はこの PC では未ログインで作成/確認できないため、
// この PC に既にある DWD（seisaku-team@ を impersonate）で読むローカル代替として実装した。
// 既読の基準は 2026-09-25 の小永吉さん返信（規定上は 10 月末日までに完了予定）。
// それより新しい ucarpac.co.jp からのメールが 1 通でも現れたら、内容を確認して kim に Discord DM で通知する。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { searchGmail } from './gmail-search.mjs';
import { notifyKim } from './notify-kim.mjs';
import { isEntry } from './is-entry.mjs';

export const USER = 'seisaku-team@orgiast.jp';
export const QUERY = 'in:anywhere from:(ucarpac.co.jp) newer_than:60d';
// 2026-09-25 16:21 JST 小永吉さん「ただいま名義変更の完了確認を行っている状況」のメッセージID
export const BASELINE_ID = '1a0d770a13b08f14';
// 小永吉さん返信の「規定上遅くとも10月末日までには完了予定」。過ぎても新着が無ければ催促の判断材料を出す。
export const DEADLINE = '2026-10-31T23:59:59+09:00';

export function isOverdue(now = new Date(), deadline = DEADLINE) {
  return now.getTime() > new Date(deadline).getTime();
}

export function overdueText(now = new Date()) {
  return [
    '【XC90 名義変更】期限（10月末日）を過ぎても完了連絡が届いていません。',
    `最終確認: ${now.toISOString()}`,
    'ユーカーパック 小永吉さん（konagayoshi@ucarpac.co.jp）への催促連絡を検討してください。',
    '返信の起点: https://mail.google.com/mail/u/seisaku-team@orgiast.jp/#all/1a0d25266d3db465',
  ].join('\n');
}

export function statePath(home = process.env.ORGIAST_HOME || os.homedir()) {
  return path.join(home, '.claude', 'watches', 'xc90-namechange.json');
}

export function isHexId(value) {
  return /^[0-9a-f]+$/i.test(String(value || ''));
}

// Gmail のメッセージIDは同一メールボックス内で時系列に増える16進文字列。
export function isNewerThanBaseline(id, baseline = BASELINE_ID) {
  if (!isHexId(id) || !isHexId(baseline)) return false;
  return BigInt(`0x${id}`) > BigInt(`0x${baseline}`);
}

export function pickNewMessages(messages, baseline = BASELINE_ID) {
  return (Array.isArray(messages) ? messages : [])
    .filter((message) => isNewerThanBaseline(message?.id, baseline))
    .sort((a, b) => (BigInt(`0x${a.id}`) < BigInt(`0x${b.id}`) ? -1 : 1));
}

export function gmailLink(threadId, user = USER) {
  return `https://mail.google.com/mail/u/${user}/#all/${threadId}`;
}

export function notificationText(messages) {
  const target = messages[messages.length - 1];
  const lines = messages.map((m) => `- ${m.date} / ${m.subject}`);
  return [
    '【XC90 名義変更】ユーカーパックから新しい連絡が届きました。',
    `件名: ${target.subject}`,
    `差出人: ${target.from}`,
    target.snippet ? `抜粋: ${target.snippet.slice(0, 300)}` : '',
    lines.length > 1 ? `同梱の新着:\n${lines.join('\n')}` : '',
    `スレッド: ${gmailLink(target.threadId)}`,
  ].filter(Boolean).join('\n');
}

export function readState(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; }
}

export function writeState(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(temp, file);
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const home = deps.home ?? process.env.ORGIAST_HOME ?? os.homedir();
  const stdin = argv.includes('--apply');
  const shouldNotify = !argv.includes('--no-notify');
  const search = deps.searchGmail ?? searchGmail;
  const notify = deps.notifyKim ?? notifyKim;
  const stdout = deps.stdout ?? console.log;
  const now = deps.now ?? new Date();
  const file = statePath(home);
  const state = readState(file);
  const baseline = state.baselineId || BASELINE_ID;

  const result = await search({ user: USER, query: QUERY, max: 20 });
  const fresh = pickNewMessages(result.messages, baseline);

  if (fresh.length === 0) {
    // 期限超過は1回だけ知らせる（毎回DMしない）。催促するかは人が決める。
    let overdueNotified = false;
    let overdueError = '';
    if (shouldNotify && isOverdue(now) && !state.deadlineNotifiedAt && !state.detected) {
      try {
        await notify(overdueText(now));
        overdueNotified = true;
      } catch (error) {
        overdueError = String(error?.message || error);
      }
    }
    writeState(file, {
      ...state,
      baselineId: baseline,
      lastCheckedAt: now.toISOString(),
      lastMatchCount: 0,
      lastSeenId: (result.messages || []).map((m) => m.id).sort().pop() || state.lastSeenId || '',
      detected: Boolean(state.detected),
      ...(overdueNotified ? { deadlineNotifiedAt: now.toISOString() } : {}),
      ...(overdueError ? { deadlineNotifyError: overdueError } : {}),
    });
    stdout(JSON.stringify({
      detected: false,
      checked: (result.messages || []).length,
      baseline,
      overdue: isOverdue(now),
      overdueNotified,
      overdueError,
      applied: stdin,
    }));
    return 0;
  }

  const text = notificationText(fresh);
  let notified = false;
  let notifyError = '';
  if (shouldNotify && state.notifiedId !== fresh[fresh.length - 1].id) {
    try {
      await notify(text);
      notified = true;
    } catch (error) {
      notifyError = String(error?.message || error);
    }
  }

  // 通知が失敗しても人が拾えるよう、検出内容は Markdown でも残す。
  fs.writeFileSync(path.join(path.dirname(file), 'xc90-namechange-done.md'),
    `# XC90（A000113836）名義変更 完了連絡 検出\n\n検出: ${new Date().toISOString()}\n\n${text}\n`);

  writeState(file, {
    baselineId: baseline,
    detected: true,
    detectedAt: new Date().toISOString(),
    notifiedId: notified ? fresh[fresh.length - 1].id : state.notifiedId || '',
    messages: fresh.map(({ id, threadId, date, from, subject, snippet }) => ({ id, threadId, date, from, subject, snippet })),
    lastCheckedAt: new Date().toISOString(),
  });
  stdout(JSON.stringify({ detected: true, count: fresh.length, notified, notifyError, text, applied: stdin }));
  return 0;
}

if (isEntry(import.meta.url)) {
  main().catch((error) => {
    console.error(`xc90-namechange-watch: ${error?.message || error}`);
    process.exit(1);
  });
}

