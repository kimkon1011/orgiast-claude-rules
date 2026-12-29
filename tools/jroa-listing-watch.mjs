#!/usr/bin/env node
// JROA（一般社団法人 日本レンタルオフィス協会／レンタルオフィスナビ）への掲載依頼の自動監視と、
// 10月末の「掲載なし」確定判定を自動で出す。
// 発端: 2026-10-21/22 のセッションで「10月末の確定判定は Claude が自動で行う」と宣言したが、
// 判定がセッションの再開に依存していた（停滞すると誰も判定しない）。ここで日次実行できる形にする。
// 初回 2026-09-02 16:20 / フォロー 2026-10-05 12:01（thread 1a060fc89935b4ce）。返信は 2026-10-23 時点で0件。
// 方針: 読み取り専用。フォーム送信・メール送信はしない（外部送信は kim の承認が要る）。
// 期限を過ぎても返信が無ければ「掲載なし」で確定し、kim へ Discord DM を1回だけ送る。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { searchGmail } from './gmail-search.mjs';
import { notifyKim } from './notify-kim.mjs';
import { isEntry } from './is-entry.mjs';

export const ACCOUNTS = ['seisaku-team@orgiast.jp', 'kim@orgiast.jp', 'nishi@orgiast.jp'];
export const QUERY = '(jroa OR レンタルオフィスナビ OR レンタルオフィス協会) in:anywhere';
// 返信が来たら必ずこれで拾う（社内の言い回しに依存しない）
export const SENDER_QUERY = 'from:jroa.or.jp in:anywhere';
export const DEADLINE = '2026-10-31T23:59:59+09:00';
export const FIRST_SENT = '2026-09-02T16:20:02+09:00';
export const FOLLOW_UP = '2026-10-05T12:01:29+09:00';
export const THREAD_ID = '1a060fc89935b4ce';
// 2026-10-21 実測（rentaloffice-navi.jp/osaka/・トップの施設詳細リンクを実列挙）
export const MEDIA_FACTS = [
  '全国の施設詳細は11件（東京7・大阪1・千葉1・埼玉1）',
  '大阪の施設詳細は1〜2件で東成区のページは存在しない',
  'トップの title は【2021年度】のまま',
];

export function statePath(home = process.env.ORGIAST_HOME || os.homedir()) {
  return path.join(home, '.claude', 'watches', 'jroa-listing.json');
}

export function isOverdue(now = new Date(), deadline = DEADLINE) {
  return now.getTime() > new Date(deadline).getTime();
}

export function jstDate(now = new Date()) {
  const shifted = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

export function elapsedDays(now = new Date(), from = FIRST_SENT) {
  return Math.floor((now.getTime() - new Date(from).getTime()) / 86400000);
}

// 返信として数える下限。これより前のヒットは無関係（nishi@ に 2015-12-18 のバウンスが1件ある）。
export const MIN_REPLY_DATE = '2026-09-01T00:00:00+09:00';
const BOUNCE_FROM = /mailer-?daemon|postmaster|no-?reply/i;

// 当社が送ったメール（from に orgiast.jp を含む）とバウンスを除いたもの＝相手からの返信。
export function classifyReplies(messages, { since = MIN_REPLY_DATE } = {}) {
  const floor = new Date(since).getTime();
  return (Array.isArray(messages) ? messages : [])
    .filter((message) => message && message.id)
    .filter((message) => !/orgiast\.jp/i.test(String(message.from || '')))
    .filter((message) => !BOUNCE_FROM.test(String(message.from || '')))
    .filter((message) => {
      const at = new Date(message.date).getTime();
      return Number.isFinite(at) ? at >= floor : true;
    });
}

export function threadLink(user = ACCOUNTS[0], threadId = THREAD_ID) {
  return `https://mail.google.com/mail/u/${user}/#all/${threadId}`;
}

export function replyText(replies) {
  const target = replies[replies.length - 1];
  return [
    '【JROA／レンタルオフィスナビ】返信が届きました。',
    `差出人: ${target.from}`,
    `件名: ${target.subject}`,
    `日時: ${target.date}`,
    target.snippet ? `抜粋: ${String(target.snippet).slice(0, 240)}` : '',
    `スレッド: ${threadLink(ACCOUNTS[0], target.threadId || THREAD_ID)}`,
  ].filter(Boolean).join('\n');
}

// 10月末の確定判定。返信が無いまま期限を過ぎたときに1回だけ出す。
export function decisionText(now = new Date()) {
  return [
    '【JROA／レンタルオフィスナビ】10月末の確定判定：返信なし＝掲載なしで打ち切り',
    `初回 2026-09-02・フォロー 2026-10-05・最終確認 ${jstDate(now)}（${elapsedDays(now)}日経過）`,
    `媒体の実測: ${MEDIA_FACTS.join(' / ')}`,
    '→ 掲載が通っても流入はほぼ見込めないため、ここで打ち切るのを推奨します。',
    '別案: 連絡フォームを1回だけ送る（文面は全項目入力済み・送信の承認が必要）',
    '返信・フォーム送信が必要な場合だけ「JROAどうする」と返してください。何もしなければ打ち切りで完了です。',
    `スレッド: ${threadLink()}`,
  ].join('\n');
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

export function decisionPath(home) {
  return path.join(path.dirname(statePath(home)), 'jroa-listing-decision.md');
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const home = deps.home ?? process.env.ORGIAST_HOME ?? os.homedir();
  const dryRun = argv.includes('--dry-run');
  const shouldNotify = !dryRun && !argv.includes('--no-notify');
  const forceDetermine = argv.includes('--force-determine');
  const search = deps.searchGmail ?? searchGmail;
  const notify = deps.notifyKim ?? notifyKim;
  const stdout = deps.stdout ?? console.log;
  const now = deps.now ?? new Date();
  const file = statePath(home);
  const state = readState(file);

  const perAccount = {};
  const replies = [];
  for (const account of ACCOUNTS) {
    const result = await search({ user: account, query: QUERY, max: 20 });
    perAccount[account] = (result.messages || []).length;
    replies.push(...classifyReplies(result.messages).map((message) => ({ ...message, account })));
  }
  const senderResult = await search({ user: ACCOUNTS[0], query: SENDER_QUERY, max: 10 });
  const senderReplies = classifyReplies(senderResult.messages);
  const allReplies = [...replies, ...senderReplies]
    .filter((message, index, list) => list.findIndex((other) => other.id === message.id) === index);

  if (allReplies.length > 0) {
    const latest = allReplies.sort((a, b) => String(a.id).localeCompare(String(b.id))).slice(-1)[0];
    const text = replyText(allReplies);
    let notified = false;
    let notifyError = '';
    if (shouldNotify && state.notifiedReplyId !== latest.id) {
      try { await notify(text); notified = true; } catch (error) { notifyError = String(error?.message || error); }
    }
    if (!dryRun) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(path.join(path.dirname(file), 'jroa-listing-reply.md'),
        `# JROA 返信 検出\n\n検出: ${now.toISOString()}\n\n${text}\n`);
      writeState(file, {
        ...state,
        lastCheckedAt: now.toISOString(),
        status: 'replied',
        notifiedReplyId: notified ? latest.id : (state.notifiedReplyId || ''),
        replies: allReplies.map(({ id, threadId, date, from, subject, snippet, account }) => ({ id, threadId, date, from, subject, snippet, account })),
        ...(notifyError ? { notifyError } : {}),
      });
    }
    stdout(JSON.stringify({ status: 'replied', count: allReplies.length, notified, notifyError, text, dryRun }));
    return 0;
  }

  const overdue = isOverdue(now) || forceDetermine;
  if (!overdue) {
    if (!dryRun) {
      writeState(file, { ...state, lastCheckedAt: now.toISOString(), status: 'waiting', perAccount });
    }
    stdout(JSON.stringify({
      status: 'waiting',
      checked: perAccount,
      elapsedDays: elapsedDays(now),
      deadline: DEADLINE,
      dryRun,
    }));
    return 0;
  }

  const text = decisionText(now);
  let notified = false;
  let notifyError = '';
  if (shouldNotify && !state.determinedAt) {
    try { await notify(text); notified = true; } catch (error) { notifyError = String(error?.message || error); }
  }
  if (!dryRun) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(decisionPath(home),
      `# JROA（レンタルオフィスナビ）掲載依頼 確定判定\n\n判定: ${now.toISOString()} / 返信なし → 掲載なしで打ち切り\n\n`
      + `- 初回 2026-09-02 16:20 / フォロー 2026-10-05 12:01 / フォーム未送信\n`
      + `- 経過 ${elapsedDays(now)} 日\n`
      + `- 媒体実測: ${MEDIA_FACTS.join(' / ')}\n\n${text}\n`);
    writeState(file, {
      ...state,
      lastCheckedAt: now.toISOString(),
      status: 'determined',
      determinedAt: state.determinedAt || now.toISOString(),
      perAccount,
      ...(notified ? { determinationNotifiedAt: now.toISOString() } : {}),
      ...(notifyError ? { notifyError } : {}),
    });
  }
  stdout(JSON.stringify({ status: 'determined', notified, notifyError, text, dryRun, elapsedDays: elapsedDays(now) }));
  return 0;
}

if (isEntry(import.meta.url)) {
  main().catch((error) => {
    console.error(`jroa-listing-watch: ${error?.message || error}`);
    process.exit(1);
  });
}
