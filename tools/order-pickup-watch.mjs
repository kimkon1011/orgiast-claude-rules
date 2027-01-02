#!/usr/bin/env node
// 指示が担当PCに拾われたかを指示ID単位で監視し、未着手ならその場で出口を実行する。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { orderLines, readOrders } from './lib/order-parse.mjs';
import { isEntry } from './is-entry.mjs';
import { getOrderDriveToken, findOrderDriveFile, appendDriveOrder } from './lib/drive-order-append.mjs';
import { driveApi, getLocalGoogleToken } from './lib/drive-auth.mjs';
import { isProxyReadFailure } from './lib/confidential-attachment-gmail.mjs';
import { safeOrderId } from './order-pickup-ack.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FOLDER_ID = '1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi';
const FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const MINUTE = 60_000;
const EXPLANATION_LINE = /^- ([A-Za-z0-9._-]+)（\d{3}・期限 .*）: 理由=.* ／ 次の手=.*$/gm;
const NOTICE_WORDS = ['完了連絡', '実績報告', '追記', '補足', '復元', '常設指示', 'からの完了', 'からの実績'];

function jstMs(year, month, day, hour = 0, minute = 0) {
  return Date.UTC(+year, +month - 1, +day, +hour - 9, +minute);
}

function placedAtFromId(id) {
  const match = id.match(/^(20\d{2})(\d{2})(\d{2})-(\d{2})(\d{2})-/);
  return match ? jstMs(...match.slice(1, 6)) : null;
}

function deadlineFromText(text, placedAt) {
  const marker = text.match(/期限\s*[:：]?\s*(本日中|本日|20\d{2}[-/]\d{2}[-/]\d{2}(?:\s+\d{1,2}:\d{2})?)/)
    ?? text.match(/(本日中|本日)(?=\s*(?:が期限|まで|$))/m);
  if (!marker) return null;
  if (/^本日/.test(marker[1])) {
    if (placedAt === null) return null;
    const date = new Date(placedAt + 9 * 60 * MINUTE);
    return jstMs(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), 23, 59);
  }
  const value = marker[1].match(/(20\d{2})[-/](\d{2})[-/](\d{2})(?:\s+(\d{1,2}):(\d{2}))?/);
  return jstMs(value[1], value[2], value[3], value[4] ?? 23, value[5] ?? 59);
}

export function parseOrderEntries(text) {
  const entries = new Map();
  let current = null;
  let pendingHeading = '';
  const finish = () => {
    if (!current) return;
    const body = current.lines.join('\n').trim();
    const existing = entries.get(current.id);
    if (existing) {
      existing.body = `${existing.body}\n\n${body}`.trim();
      if (existing.deadline === null) existing.deadline = deadlineFromText(body, existing.placedAt);
    } else {
      const heading = current.heading || current.lines[0] || '';
      const placedAt = placedAtFromId(current.id);
      const isNotice = /overdue-chase|-chase-\d+|-chase$/.test(current.id)
        || current.lines[0].includes('催促') || NOTICE_WORDS.some(word => heading.includes(word));
      const kind = isNotice ? 'notice' : 'task';
      entries.set(current.id, {
        id: current.id,
        heading,
        body,
        kind,
        placedAt,
        deadline: deadlineFromText(body, placedAt),
      });
    }
    current = null;
  };
  for (const { line, id, isHeading } of orderLines(text, { notices: true })) {
    if (id) {
      if (current?.id === id) {
        current.lines.push(line);
        continue;
      }
      finish();
      current = { id, heading: isHeading ? line : pendingHeading, lines: pendingHeading && !isHeading ? [pendingHeading, line] : [line] };
      pendingHeading = '';
      continue;
    }
    if (isHeading) {
      finish();
      pendingHeading = line;
      continue;
    }
    if (current) current.lines.push(line);
  }
  finish();
  return [...entries.values()];
}

export function pickupEvidence({ id, summaryText = '', latestText = '', ack = null }) {
  if (summaryText.includes(id)) return 'summary';
  const safeId = safeOrderId(id);
  if (ack?.done?.includes(id) || ack?.done?.includes(safeId)) return 'done-unrecorded';
  if (ack?.launched?.includes(id) || pickedEvidence({ id, latestText, ack })) return 'launched';
  return null;
}

export function pickedEvidence({ id, summaryText = '', latestText = '', ack = null }) {
  if (summaryText.includes(id)) return 'summary';
  for (const line of latestText.split(/\r\n|\r|\n/)) {
    const match = line.match(/指示ID\s*[:：]\s*([A-Za-z0-9._-]+)/);
    if (match?.[1] === id) return 'latest';
  }
  if (ack?.executed?.includes(id) || ack?.launched?.includes(safeOrderId(id))) return 'ack';
  return null;
}

export function heartbeatFresh(latestModifiedMs, now, staleMinutes) {
  return Number.isFinite(latestModifiedMs) && now - latestModifiedMs <= staleMinutes * MINUTE;
}

function usageTime(line) {
  const match = line?.match(/(20\d\d-\d\d-\d\d)[ T](\d\d?:\d\d(?::\d\d(?:\.\d+)?)?)(Z|[+-]\d\d:\d\d)?/);
  if (!match) return null;
  const time = Date.parse(`${match[1]}T${match[2].replace(/^(\d):/, '0$1:')}${match[3] ?? '+09:00'}`);
  return Number.isFinite(time) ? time : null;
}

function usageSample(block) {
  const lines = block.replaceAll('*', '').split(/\r?\n/);
  const timestamp = pattern => lines.filter(line => pattern.test(line)).map(usageTime).find(Number.isFinite);
  const acquired = timestamp(/取得時刻|取得日時|取得日|最終取得|取得\s*[:：]|更新日時|最終更新/) ?? timestamp(/自動取得/);
  const attempt = timestamp(/最終試行/);
  const failed = /未取得|\b429\b/i.test(block);
  const weeklyPattern = /(?:週間|weekly_all)[^%]*?(\d+(?:\.\d+)?)\s*%/i;
  const index = lines.findIndex(line => weeklyPattern.test(line));
  const weeklyLine = lines[index];
  const weekly = weeklyLine?.match(weeklyPattern);
  const resetAt = usageTime(weeklyLine?.match(/(?:週間|weekly_all).*?((?:リセット|reset).*)/i)?.[1])
    ?? timestamp(/週間(?:枠)?(?:の)?リセット/)
    ?? usageTime(lines.slice(index + 1).find(line => /^\s*[-|]?\s*リセット/.test(line)));
  const pair = block.match(/(?:追加枠|追加使用量|extra)[^\n]*?(?:USD\s*|\$)?([\d,.]+)\s*\/\s*(?:USD\s*|\$)?([\d,.]+)/i);
  const details = block.split(/^###\s*extra_usage/im)[1];
  const amount = value => Number(value?.replaceAll(',', ''));
  const used = amount(pair?.[1] ?? details?.match(/使用額\s*[:：]\s*([\d,.]+)/)?.[1]);
  const limit = amount(pair?.[2] ?? details?.match(/上限\s*[:：]\s*([\d,.]+)/)?.[1]);
  const extra = Number.isFinite(used) && Number.isFinite(limit) ? { used, limit } : null;
  return { at: failed ? (attempt ?? acquired) : acquired, failed, weekly: weekly ? Number(weekly[1]) : null, resetAt, extra };
}

function usageBlocks(text) {
  const blocks = [...text.matchAll(/<!--\s*USAGE-SUMMARY:START\s*-->([\s\S]*?)(?:<!--\s*USAGE-SUMMARY:END\s*-->|$)/gi)].map(m => m[1]);
  // 旧形式は先頭の取得時刻から始まる。指示実行ログや他モデルの集計は含めない。
  const sections = text.split(/(?=^#{1,2}\s|^###\s+[^\n]*自動取得|^<!--)/m);
  if (!blocks.length && !/^#|^<!--/.test(sections[0])) blocks.push(sections[0]);
  for (const section of sections) {
    if (/^#{1,3}\s+[^\n]*(?:自動取得|自分で取得)/.test(section)) blocks.push(section);
  }
  return blocks;
}

export async function readUsageCap(pc, { io, now = Date.now() } = {}) {
  const unknown = { capped: false, unknown: true };
  let text;
  try {
    ({ text } = await (io ?? await driveDeps()).read(`usage-${pc}.md`));
  } catch (error) {
    if (error.status === 429 || /\b429\b/.test(error.message)) return unknown;
    throw error;
  }
  const samples = usageBlocks(text).map(usageSample)
    .filter(s => s.at != null && s.at <= now && now - s.at <= 360 * MINUTE)
    .sort((a, b) => b.at - a.at || Number(b.failed) - Number(a.failed));
  // サマリに追加枠がないPCでは自動取得の値を使う。失敗前の値には遡らない。
  const failure = samples.findIndex(s => s.failed);
  const valid = failure < 0 ? samples : samples.slice(0, failure);
  const weekly = valid.find(s => s.weekly != null);
  const extra = valid.find(s => s.extra)?.extra ?? null;
  if (!weekly && !extra) return unknown;
  return { unknown: false, weekly: weekly?.weekly ?? null, resetAt: weekly?.resetAt ?? null, extra,
    capped: weekly?.weekly >= 98 || !!(extra && extra.used >= extra.limit) };
}

function capDescription(cap) {
  if (!cap || cap.unknown) return '使用量不明';
  const extra = cap.extra ? `・追加枠 USD ${cap.extra.used}/${cap.extra.limit}` : '';
  return `週間${cap.weekly == null ? '不明' : cap.weekly + '%'}・リセット ${formatJst(cap.resetAt)}${extra}`;
}

async function notifyNoTarget(entry, { pcs, freshByPc, usageByPc, pendingByPc, fixtureDir, inbox }) {
  const status = pcs.map(pc => {
    const cap = usageByPc[pc];
    return `${pc} 心拍${freshByPc[pc] ? 'あり' : '停止'}・${cap.capped ? '上限到達' : cap.unknown ? '上限不明' : '上限未満'}（${capDescription(cap)}・未着手${pendingByPc[pc]}件）`;
  });
  const item = { kind: 'info', source: 'order-pickup-watch', dedupeKey: `order-pickup-watch:noTarget:${entry.id}`,
    text: [`${entry.id}（担当${entry.pc}）の振り替え先がありません。`, '全PCの心拍・上限の状態', ...status, '次に金さんがすること：担当PCの復旧待ち'].join('\n') };
  if (inbox) return inbox(item);
  if (fixtureDir) return fs.appendFileSync(path.join(fixtureDir, 'inbox-log.jsonl'), JSON.stringify(item) + '\n');
  const { addItem } = await import('./kim-inbox.mjs');
  return addItem(process.env.ORGIAST_HOME || os.homedir(), item, { localOnly: true, drain: false });
}

export function pickAliveTarget(pc, { config, freshByPc, pendingByPc, usageByPc }) {
  const fallback = config.fallback?.[pc];
  const available = target => !usageByPc?.[target]?.capped && (pendingByPc?.[target] ?? 0) <= (config.targetMaxPending ?? 10);
  if (!freshByPc) return fallback && available(fallback) ? fallback : null;
  const candidates = new Set([fallback, ...(config.hubOrder ?? ['000'])]);
  for (const target of candidates) {
    if (target && target !== pc && freshByPc[target] === true && available(target)) return target;
  }
  return null;
}

function reachedDeadlineThreshold({ placedAt, deadline }, now) {
  return Number.isFinite(placedAt) && Number.isFinite(deadline) && now >= placedAt + 0.8 * (deadline - placedAt);
}

function graceMinutes({ placedAt, deadline }, minutes) {
  if (!Number.isFinite(deadline) || !Number.isFinite(placedAt)) return minutes;
  return Math.max(10, Math.min(minutes, (deadline - placedAt) / MINUTE / 4));
}

export function classifyEntry(entry, options) {
  const result = classifyPickup(entry, options);
  if (options.recordsMissing && result.exit !== 'done') {
    return { state: 'waiting', exit: 'none', actionPlan: { type: 'list-only' },
      recordsMissing: true, reason: '受領の記録が未設置（自動振り替え対象外）' };
  }
  if (Number.isFinite(entry.deadline) || result.exit === 'done') return result;
  const excluded = entry.id.includes('-inbound-')
    || options.now - entry.placedAt > (options.config.actionLookbackHours ?? 24) * 60 * MINUTE;
  if (!excluded && result.actionPlan?.type !== 'takeover-request') return result;
  return { ...result, exit: 'none', actionPlan: { type: 'list-only' }, reason: result.reason + '（自動振り替え対象外）' };
}

function classifyPickup(entry, { now, picked, evidence, launchedAt = null, heartbeatFresh: fresh, skippedPast = null, ackDeployed = false, resolved, actions = [], config, freshByPc, pendingByPc, usageByPc, doneOn = null }) {
  if (entry.kind === 'notice') return { state: 'notice', exit: 'done', actionPlan: null, reason: '追跡対象外の連絡' };
  if (resolved) return { state: 'resolved', exit: 'done', actionPlan: null, reason: `解消記録あり: ${resolved.evidence}` };
  if (evidence === 'summary' || (evidence === undefined && picked)) {
    return { state: 'picked', exit: 'done', actionPlan: null, reason: doneOn ? `${doneOn} の受領記録で完了済み` : `${evidence ?? picked} に指示IDあり` };
  }
  if (evidence === 'done-unrecorded') return { state: 'done-unrecorded', exit: 'done', actionPlan: null, reason: '終了コード0だが summary に記録なし' };

  const launched = evidence === 'launched';
  const launchReason = '起動したが summary に記録なし';
  // 起動を繰り返しても、配置からの猶予を延長しない。
  const start = entry.placedAt ?? launchedAt;
  if (launched && start !== null && now - start < graceMinutes(entry, config.launchGraceMinutes ?? 45) * MINUTE) {
    return { state: 'launched', exit: 'none', actionPlan: null, reason: launchReason };
  }

  const reasonFor = reason => launched ? `${launchReason}（${reason}）` : reason;
  const pickupMinutes = config.pickupMinutes ?? 30;
  const threshold = graceMinutes(entry, pickupMinutes);
  const atEightyPercent = reachedDeadlineThreshold(entry, now);
  const cap = usageByPc?.[entry.pc];
  const blockedUntilDeadline = !launched && cap?.capped && Number.isFinite(entry.deadline)
    && cap.resetAt > entry.deadline && cap.resetAt > now;
  if (entry.placedAt === null || (!blockedUntilDeadline && !atEightyPercent && now - entry.placedAt < threshold * MINUTE)) {
    return { state: 'waiting', exit: 'none', actionPlan: null, reason: reasonFor(`配置後${Math.max(0, Math.floor((now - entry.placedAt) / MINUTE))}分（しきい値${threshold}分）`) };
  }
  const overdue = entry.deadline !== null && now > entry.deadline;
  const state = overdue ? 'unpicked-overdue' : 'unpicked';
  const reissue = actions.find(action => action.type === 'reissue-canonical');
  const reassign = actions.find(action => action.type === 'reassign');
  if (reassign) {
    return { state, exit: 'action', actionPlan: { type: 'wait-after-action', since: reassign.at }, reason: reasonFor('振り替え済み') };
  }

  function transfer(reason, transferState = state, allowFallback = true) {
    const pc = allowFallback ? pickAliveTarget(entry.pc, { config, freshByPc, pendingByPc, usageByPc }) : null;
    return pc
      ? { state: transferState, exit: 'action', actionPlan: { type: 'reassign', pc }, reason: reasonFor(reason) }
      : { state: transferState, exit: 'escalation', actionPlan: { type: 'takeover-request', to: 'fuwa' }, reason: reasonFor(`${reason}、振り替え先なし`) };
  }

  if (blockedUntilDeadline) return transfer(`担当PCが使用量上限（${capDescription(cap)}）`);
  if (overdue || (entry.deadline !== null && entry.deadline - now < (config.takeoverMinutes ?? 120) * MINUTE)) {
    // 心拍一覧を渡さない旧呼び出しでは、期限間際は従来どおり引き取りを要請する。
    return transfer(overdue ? '期限超過かつ未着手' : '期限間近かつ未着手', state, !!freshByPc);
  }
  if (atEightyPercent) return transfer('配置から期限までの80%が経過', fresh && !skippedPast && !reissue ? 'backlog' : state);
  if (!reissue && fresh && skippedPast) {
    return { state, exit: 'action', actionPlan: { type: 'reissue-canonical', pc: entry.pc }, reason: reasonFor(`読み飛ばし（後の指示 ${skippedPast.id} は拾われている）`) };
  }
  const reissueExpired = reissue && now - Date.parse(reissue.at) >= pickupMinutes * MINUTE;
  if (!fresh || reissueExpired) return transfer(!fresh ? '心拍が古い' : '再発行も未着手');
  if (!reissue) {
    const backlogMinutes = config.backlogMinutes ?? 180;
    if (ackDeployed && now - entry.placedAt >= backlogMinutes * MINUTE) {
      return transfer(`順番待ちが${backlogMinutes}分を超過`, 'backlog');
    }
    return { state: 'backlog', exit: 'action', actionPlan: { type: 'wait-backlog' }, reason: reasonFor(`順番待ち（${entry.pc} は前の指示を処理中）`) };
  }
  return { state, exit: 'action', actionPlan: { type: 'wait-after-action', since: reissue.at }, reason: reasonFor('実行後の待機時間内') };
}

export function buildReissueBlock({ entry, newId, pc, reason, jst = new Date(), reassign = false }) {
  const cause = reason.includes('心拍が古い') ? 'のポーラー停止のため' : 'からの振り替えにより';
  const reassignment = reassign ? `担当 ${entry.pc} ${cause} ${pc} で代行。` : '';
  const preface = `元の指示 ${entry.id} が ${entry.pc} のポーラーに拾われていません（理由: ${reason}）。${reassignment}着手前に summary-${pc}.md・order-${pc}.md の後続の追記・完了連絡と実物を確認し、既に完了またはふわが引き取り済みなら何もせず DONE.txt を作り、summary-${pc}.md に『${entry.id} は対応済み（根拠）』と書いて終わること。社外送信・支払い・登録・削除は元の指示どおり承認ゲートに従う。完了報告は summary-${pc}.md に元ID ${entry.id} と再発行ID ${newId} の両方を書く。`;
  // extractIds は接頭辞を見ないため「元の指示ID:」でも拾う。コロンも除き、
  // 元見出しは標準ポーラーに別指示として分割されない形にする。
  const originalBody = entry.body.trim()
    .replace(/^(\s*)#{1,6}(?=\s)/gm, '$1■')
    .replace(/指示ID\s*[:：]/g, '元の指示ID');
  return `## 再発行指示 ${newId}（order-pickup-watch・元ID ${entry.id}）\n指示ID: ${newId}\n${preface}\n\n--- 以下、元の指示の本文 ---\n${originalBody}\n`;
}

export function formatJst(ms) {
  if (!Number.isFinite(ms)) return '-';
  const parts = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));
  return `${parts} JST`;
}

export function renderStatus(rows, { now, undeployedPcs = [] }) {
  const rank = row => row.state === 'unpicked-overdue' ? 0 : row.actionPlan?.type === 'takeover-request' ? 1 : row.state === 'unpicked' ? 2 : row.state === 'waiting' ? 3 : 4;
  const visible = rows.filter(row => !['picked', 'notice'].includes(row.state)).sort((a, b) => rank(a) - rank(b) || (a.deadline ?? Infinity) - (b.deadline ?? Infinity));
  const lines = undeployedPcs.length
    ? [`受領記録が未配備のPC: ${undeployedPcs.join(', ')}（order-pickup-ack を配備すると判定が正確になる）`, '', '# 指示受領監視']
    : ['# 指示受領監視'];
  lines.push('', `最終更新: ${formatJst(now)}`, '', '| 指示ID | PC | 配置 | 期限 | 状態 | 出口 | 実行物（識別子） | 理由 |', '|---|---|---|---|---|---|---|---|');
  for (const row of visible) lines.push(`| ${row.id} | ${row.pc} | ${formatJst(row.placedAt)} | ${formatJst(row.deadline)} | ${row.state} | ${row.exit} | ${row.artifact ?? '-'} | ${String(row.reason).replaceAll('|', '｜')} |`);
  const pickedCount = rows.filter(row => row.state === 'picked').length;
  const noticeCount = rows.filter(row => row.state === 'notice').length;
  const launchedCount = rows.filter(row => row.state === 'launched').length;
  const doneUnrecordedCount = rows.filter(row => row.state === 'done-unrecorded').length;
  lines.push('', `picked: ${pickedCount}件 / notice: ${noticeCount}件 / launched: ${launchedCount}件 / done-unrecorded: ${doneUnrecordedCount}件`, '');
  return lines.join('\n');
}

export function lintChaseReport(text, { statusRows = [] }) {
  const problems = [];
  const mentioned = new Set();
  const idRe = /20\d{6}-\d{4}-[A-Za-z0-9._-]+/g;
  for (const line of text.split(/\r\n|\r|\n/)) {
    for (const id of line.match(idRe) ?? []) {
      mentioned.add(id);
      if (/(働きかけ|促し|引き続き|様子を見|確認中|待ち|未起動|未着手)/.test(line)
        && !/-r\d+|-to\d{3}-r\d+|takeover:|DONE|完了（|https?:\/\//.test(line)) problems.push({ line, id, problem: 'report-only' });
    }
  }
  for (const row of statusRows) if (['unpicked', 'unpicked-overdue'].includes(row.state) && !mentioned.has(row.id)) problems.push({ id: row.id, problem: 'missing' });
  return problems;
}

function parseArgs(argv) {
  const value = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const act = argv.includes('--act') && !argv.includes('--dry-run');
  return { act, dryRun: !act, pcs: value('--pcs')?.split(',').filter(Boolean), now: value('--now'), fixtureDir: value('--fixture-dir'), resolve: value('--resolve'), by: value('--by'), evidence: value('--evidence'), lintReport: value('--lint-report') };
}

function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
function writeAtomic(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); const temp = `${file}.${process.pid}.tmp`; fs.writeFileSync(temp, value, 'utf8'); fs.renameSync(temp, file); }

function summaryDeps(filePath, injected) {
  if (injected.appendSummary) return { appendSummary: injected.appendSummary };
  return {
    readExplainedIds() {
      const file = filePath();
      if (!fs.existsSync(file)) return new Set();
      const matches = fs.readFileSync(file, 'utf8').matchAll(EXPLANATION_LINE);
      return new Set(Array.from(matches, match => match[1]));
    },
    appendSummary(text) {
      const file = filePath();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, text, 'utf8');
    },
  };
}

export function fixtureDeps(dir, injected = {}) {
  return {
    async read(name) { try { return { text: fs.readFileSync(path.join(dir, name), 'utf8'), modifiedMs: Date.parse(fs.readFileSync(path.join(dir, `${name.replace(/\.md$/, '')}.modified`), 'utf8').trim()) }; } catch { try { return { text: fs.readFileSync(path.join(dir, name), 'utf8'), modifiedMs: null }; } catch { return { text: '', modifiedMs: null, missing: true }; } } },
    async write(name, text) {
      if (injected.write) return injected.write(name, text);
      writeAtomic(path.join(dir, name), text); return name;
    },
    ...summaryDeps(() => path.join(dir, 'summary-000-append.md'), injected),
    async append(pc, block) {
      if (injected.append) return injected.append(pc, block);
      const file = path.join(dir, `order-${pc}.md`);
      const orderId = readOrders(block)[0]?.id;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (orderId && fs.existsSync(file) && parseOrderEntries(fs.readFileSync(file, 'utf8')).some(entry => entry.id === orderId)) {
        throw new Error(`指示ID ${orderId} は既に存在する`);
      }
      fs.appendFileSync(file, `\n---\n${block}`, 'utf8');
      return { fileId: file, orderId, pc };
    },
  };
}

export async function driveDeps(injected = {}) {
  const token = await (injected.getOrderDriveToken ?? getOrderDriveToken)(injected);
  const api = injected.driveApi ?? driveApi;
  return {
    async read(name) {
      const file = await (injected.findOrderDriveFile ?? findOrderDriveFile)({ name, token, deps: { driveApi: api } });
      if (!file) return { text: '', modifiedMs: null, missing: true };
      const mediaUrl = `${FILES_URL}/${file.id}?alt=media&supportsAllDrives=true`;
      let response;
      try {
        response = await api(token, mediaUrl);
      } catch (error) {
        if (!isProxyReadFailure(error)) throw error;
        // Fallback 1: local SA token direct fetch
        let localToken;
        try {
          localToken = await (injected.getLocalGoogleToken ?? getLocalGoogleToken)({
            impersonate: 'seisaku-team@orgiast.jp', scope: 'https://www.googleapis.com/auth/drive',
          });
        } catch {
          // Fallback 2: chunked read through proxy (with Range header support)
          return readDriveFileChunked(mediaUrl, file, { api, token });
        }
        if (!localToken) {
          // Fallback 2: chunked read through proxy
          return readDriveFileChunked(mediaUrl, file, { api, token });
        }
        try {
          response = await (injected.directFetch ?? globalThis.fetch)(mediaUrl, {
            method: 'GET', headers: { Authorization: `Bearer ${localToken}` }, redirect: 'error',
          });
          if (!response.ok) throw new Error(`Drive API GET 失敗 (${response.status})`);
        } catch {
          return readDriveFileChunked(mediaUrl, file, { api, token });
        }
      }
      return { text: await response.text(), modifiedMs: Date.parse(file.modifiedTime) };
    },
    async write(name, text, mimeType = 'text/markdown') {
      let parentId = FOLDER_ID;
      let leafName = name;
      if (name.includes('/')) {
        const [folderName, ...rest] = name.split('/');
        leafName = rest.join('/');
        const params = new URLSearchParams({ q: `'${FOLDER_ID}' in parents and name='${folderName.replaceAll("'", "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`, fields: 'files(id)', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' });
        const found = await (await api(token, `${FILES_URL}?${params}`)).json();
        if (found.files?.[0]?.id) parentId = found.files[0].id;
        else {
          const created = await api(token, `${FILES_URL}?supportsAllDrives=true&fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify({ name: folderName, parents: [FOLDER_ID], mimeType: 'application/vnd.google-apps.folder' }) });
          parentId = (await created.json()).id;
        }
      }
      const file = parentId === FOLDER_ID
        ? await (injected.findOrderDriveFile ?? findOrderDriveFile)({ name: leafName, token, deps: { driveApi: api } })
        : (await (await api(token, `${FILES_URL}?${new URLSearchParams({ q: `'${parentId}' in parents and name='${leafName.replaceAll("'", "\\'")}' and trashed=false`, fields: 'files(id)', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' })}`)).json()).files?.[0];
      if (file) { await api(token, `${UPLOAD_URL}/${file.id}?uploadType=media&supportsAllDrives=true`, { method: 'PATCH', headers: { 'Content-Type': `${mimeType}; charset=UTF-8` }, body: text }); return file.id; }
      const boundary = `order-pickup-${Date.now()}`;
      const res = await api(token, `${UPLOAD_URL}?uploadType=multipart&supportsAllDrives=true&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary="${boundary}"` }, body: `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: leafName, parents: [parentId], mimeType })}\r\n--${boundary}\r\nContent-Type: ${mimeType}; charset=UTF-8\r\n\r\n${text}\r\n--${boundary}--\r\n` }); return (await res.json()).id;
    },
    ...summaryDeps(() => path.join(process.env.USERPROFILE, 'gb-reports', 'summary-000.md'), injected),
    async append(pc, block) { return (injected.appendDriveOrder ?? appendDriveOrder)({ pc, block, deps: injected }); },
  };
}

// Chunked read for large Drive files through GWS proxy (requires server-side Range header support).
// Reads the file in 2MB chunks and concatenates them. Used as fallback when proxy returns 413.
async function readDriveFileChunked(baseUrl, file, { api, token }) {
  const CHUNK_SIZE = 2_000_000; // 2MB per chunk (under 2.8MB proxy limit)
  const chunks = [];
  let offset = 0;
  let total;
  for (let attempt = 0; ; attempt++) {
    if (attempt === 20) throw new Error('Chunked read exceeded 20 chunks');
    const end = offset + CHUNK_SIZE - 1;
    const range = `bytes=${offset}-${end}`;
    const res = await api(token, baseUrl, { headers: { Range: range } });
    if (res.status !== 416 && (!res.ok || (offset > 0 && res.status === 200))) {
      throw new Error(`Chunked read failed at byte ${offset}: HTTP ${res.status}`);
    }
    const size = res.headers?.get?.('content-range')?.match(/\/(\d+)$/);
    if (size) {
      if (total !== undefined && total !== Number(size[1])) throw new Error('Content-Range total changed');
      total = Number(size[1]);
    }
    if (res.status === 416) break;
    const chunk = Buffer.from(await res.arrayBuffer());
    chunks.push(chunk);
    offset += chunk.length;
    if (res.status === 200 || chunk.length < CHUNK_SIZE || (total !== undefined && offset >= total)) break;
  }
  if (total !== undefined && offset !== total) {
    throw new Error(`Content-Range mismatch: expected ${total} bytes, received ${offset}`);
  }
  return { text: Buffer.concat(chunks).toString('utf8'), modifiedMs: Date.parse(file.modifiedTime) };
}

function nextId(entry, pc, actions, reassign) {
  const n = actions.filter(a => a.type === (reassign ? 'reassign' : 'reissue-canonical')).length + 1;
  return reassign ? `${entry.id}-to${pc}-r${n}` : `${entry.id}-r${n}`;
}

function explanationLine(row) {
  const plan = row.actionPlan;
  let next = plan?.type ?? row.state;
  if (next === 'reassign') next = `${plan.pc} へ振り替え（新ID ${row.newId}）`;
  else if (next === 'takeover-request' || row.noTarget) {
    const reason = row.usageBlocked ? '心拍・使用量上限・未着手件数から候補なし' : '全PCの心拍停止または未着手が上限超過';
    next = `振り替え先なし（${reason}）→ 000 の summary で金さん・ふわに見える状態。担当PCの復旧待ち`;
  }
  return `- ${row.id}（${row.pc}・期限 ${formatJst(row.deadline)}）: 理由=${row.reason.replace(/[\r\n]+/g, ' ')} ／ 次の手=${next}`;
}

async function appendExplanations(rows, now, state, io) {
  const pending = new Map();
  for (const row of rows) {
    if (row.recordsMissing || state.explained[row.id] || ['picked', 'resolved', 'notice', 'done-unrecorded'].includes(row.state)) continue;
    if (row.actionPlan?.type === 'takeover-request' || reachedDeadlineThreshold(row, now)) pending.set(row.id, explanationLine(row));
  }
  if (!pending.size) return;
  // 追記成功後に state 保存だけが失敗していた場合は、追記済みの行を再利用する。
  const written = io.readExplainedIds?.();
  const lines = [...pending].filter(([id]) => !written?.has(id)).map(([, line]) => line);
  if (lines.length) {
    const header = `## 期限前の自動明示 ${formatJst(now)}（order-pickup-watch）`;
    await io.appendSummary(`\n\n${header}\n${lines.join('\n')}\n`);
  }
  for (const id of pending.keys()) state.explained[id] = new Date(now).toISOString();
}

export async function runCli(argv = process.argv.slice(2), injected = {}) {
  const args = parseArgs(argv);
  const config = { ...readJson(path.join(ROOT, 'config', 'order-pickup-watch.json'), {}), ...(injected.config ?? {}) };
  const pcs = args.pcs ?? config.pcs;
  const now = args.now ? Date.parse(args.now) : Date.now();
  const io = args.fixtureDir ? fixtureDeps(path.resolve(args.fixtureDir), injected) : await driveDeps(injected);
  const stateName = 'order-pickup-state.json';
  const stateRead = await io.read(stateName);
  const state = stateRead.text ? JSON.parse(stateRead.text) : { actions: {}, resolved: {} };
  state.actions ??= {}; state.resolved ??= {}; state.explained ??= {};
  if (args.resolve) {
    if (!args.by || !args.evidence) throw new Error('--resolve には --by と --evidence が必要です');
    state.resolved[args.resolve] = { by: args.by, evidence: args.evidence, at: new Date(now).toISOString() };
    if (args.act) await io.write(stateName, JSON.stringify(state, null, 2) + '\n');
    return { ok: true, pcs, counts: { resolved: 1 }, actions: [], problems: [] };
  }

  const latestByPc = Object.fromEntries(await Promise.all(pcs.map(async pc => [pc, await io.read(`latest-order-poll-${pc}.md`)])));
  const freshByPc = Object.fromEntries(pcs.map(pc => [pc, heartbeatFresh(latestByPc[pc].modifiedMs, now, config.staleMinutes)]));

  const usageByPc = Object.fromEntries(await Promise.all(pcs.map(async pc => [pc, await readUsageCap(pc, { io, now })])));
  const rows = [];
  const executed = [];
  const actionProblems = [];
  const undeployedPcs = [];
  let actionCount = 0;
  let takeoverCount = 0;
  const reassignCounts = new Map();
  const pendingByPc = Object.fromEntries(pcs.map(pc => [pc, 0]));
  const inputs = [];

  const filesByPc = Object.fromEntries(await Promise.all(pcs.map(async pc => [pc, await Promise.all([io.read(`order-${pc}.md`), io.read(`summary-${pc}.md`), io.read(`order-pickup-ack-${pc}.json`)])])));
  const doneByPc = new Map();
  const safeConflictIds = new Set();
  for (const pc of pcs) {
    const [, , ackRead] = filesByPc[pc];
    let ack = null;
    try { if (ackRead.text) ack = JSON.parse(ackRead.text); } catch {}
    doneByPc.set(pc, new Set(ack?.done ?? []));
  }
  const allOrderTexts = pcs.map(pc => filesByPc[pc][0].text);
  const allEntries = allOrderTexts.flatMap(text => parseOrderEntries(text));
  const safeToRaw = new Map();
  for (const entry of allEntries) {
    const safe = safeOrderId(entry.id);
    if (!safeToRaw.has(safe)) safeToRaw.set(safe, new Set());
    safeToRaw.get(safe).add(entry.id);
  }
  for (const [safe, rawIds] of safeToRaw) {
    if (rawIds.size >= 2) safeConflictIds.add(safe);
  }
  const doneElsewhere = (id, pc) => {
    const safe = safeOrderId(id);
    for (const [otherPc, done] of doneByPc) {
      if (otherPc === pc) continue;
      if (done.has(id)) return otherPc;
      if (!safeConflictIds.has(safe) && done.has(safe)) return otherPc;
    }
    return null;
  };

  for (const pc of pcs) {
    const [order, summary, ackRead] = filesByPc[pc];
    // 000 の summary に同期された自動明示を、担当者の着手記録として拾わない。
    const summaryText = pc === '000' ? summary.text.replace(EXPLANATION_LINE, '') : summary.text;
    let ack = null;
    try { if (ackRead.text) ack = JSON.parse(ackRead.text); } catch {}
    const ackDeployed = ack !== null;
    if (!ackDeployed) undeployedPcs.push(pc);
    // 再発行ID自体は元IDの action 履歴で追跡する。監視対象へ再投入すると
    // 「-r1-r1」を作る自己増殖になるため、元の指示だけを分類する。
    const entries = parseOrderEntries(order.text)
      .filter(entry => !/(?:-to\d{3})?-r\d+$/.test(entry.id))
      .map(entry => ({ ...entry, pc }));
    const evidenceFor = id => pickupEvidence({ id, summaryText, latestText: latestByPc[pc].text, ack });
    const evidenceById = new Map(entries.map(entry => [entry.id, evidenceFor(entry.id)]));
    const orderedEntries = [...entries].sort((a, b) => (a.deadline ?? Infinity) - (b.deadline ?? Infinity) || (a.placedAt ?? Infinity) - (b.placedAt ?? Infinity));
    for (const entry of orderedEntries) {
      if (entry.placedAt === null || now - entry.placedAt > config.lookbackHours * 60 * MINUTE) continue;
      const history = state.actions[entry.id] ?? [];
      const doneOn = [entry.id, ...history.map(action => action.newId).filter(Boolean)].map(id => doneElsewhere(id, pc)).find(Boolean) ?? null;
      const records = [evidenceById.get(entry.id), ...history.filter(action => action.newId).map(action => evidenceFor(action.newId))];
      const evidence = doneOn ? 'summary' : (['summary', 'done-unrecorded', 'launched'].find(kind => records.includes(kind)) ?? null);
      const skippedPast = entries.filter(other => other.kind === 'task' && other.placedAt > entry.placedAt
        && ['summary', 'done-unrecorded'].includes(evidenceById.get(other.id))).sort((a, b) => a.placedAt - b.placedAt)[0] ?? null;
      const options = { now, recordsMissing: latestByPc[pc].missing && ackRead.missing, evidence, launchedAt: null, heartbeatFresh: freshByPc[pc], skippedPast, ackDeployed, resolved: state.resolved[entry.id], actions: history, config, freshByPc, usageByPc, doneOn };
      // 振り替え先は state に影響しない。全PCの件数が揃ってから行動を決める。
      const classification = classifyEntry(entry, options);
      if (['unpicked', 'unpicked-overdue', 'backlog', 'launched'].includes(classification.state)) pendingByPc[pc]++;
      inputs.push({ entry, options });
    }
  }

  for (const { entry, options } of inputs) {
    const { pc } = entry;
    const history = state.actions[entry.id] ?? options.actions;
    const classification = classifyEntry(entry, { ...options, actions: history, pendingByPc });
    const row = { ...entry, ...classification, artifact: history.at(-1)?.orderId ?? history.at(-1)?.newId ?? (history.some(a => a.type === 'takeover-request') ? `takeover:${entry.id}` : '-') };
    if (row.actionPlan?.type === 'takeover-request') row.usageBlocked = pcs.some(target => usageByPc[target].capped);
    if (args.act && ['reassign', 'reissue-canonical', 'takeover-request'].includes(classification.actionPlan?.type)) {
      const type = classification.actionPlan.type;
      if (!history.some(action => action.type === type)) {
        const targetCount = reassignCounts.get(classification.actionPlan.pc) ?? 0;
        const capped = actionCount >= (config.maxActionsPerRun ?? 6)
          || (type === 'takeover-request' && takeoverCount >= (config.maxTakeoverPerRun ?? 3))
          || (type === 'reassign' && targetCount >= (config.maxReassignPerTargetPerRun ?? 2));
        if (capped) {
          row.reason = `${row.reason}; 上限のため次回`;
          row.noTarget = type === 'takeover-request';
          row.actionPlan = { type: 'wait-limit' };
          rows.push(row);
          continue;
        }
        try {
          let record = { type, pc: classification.actionPlan.pc ?? pc, at: new Date(now).toISOString() };
          if (type === 'reissue-canonical' || type === 'reassign') {
            const targetPc = classification.actionPlan.pc;
            const newId = nextId(entry, targetPc, history, type === 'reassign');
            row.newId = newId;
            const block = buildReissueBlock({ entry, newId, pc: targetPc, reason: classification.reason, jst: new Date(now), reassign: type === 'reassign' });
            let orderId;
            try {
              const result = await io.append(targetPc, block);
              orderId = result.orderId;
            } catch (error) {
              if (!String(error?.message ?? error).includes('既に存在する')) throw error;
              orderId = newId;
            }
            record = { ...record, newId, orderId };
            row.artifact = orderId;
          } else {
            const content = `# ふわ引き取り要: ${entry.id}\n\nPC: ${pc}\n期限: ${formatJst(entry.deadline)}\n理由: ${classification.reason}\n\n${entry.body}\n`;
            await io.write(`push-outbox/order-pickup-${entry.id}.md`, content);
            await notifyNoTarget(entry, { pcs, freshByPc, usageByPc, pendingByPc, fixtureDir: args.fixtureDir, inbox: injected.inbox });
            row.artifact = `takeover:${entry.id}`;
          }
          history.push(record); state.actions[entry.id] = history; executed.push({ id: entry.id, ...record });
          actionCount++;
          if (type === 'takeover-request') takeoverCount++;
          if (type === 'reassign') reassignCounts.set(classification.actionPlan.pc, targetCount + 1);
          // 行動を1件実行するたびに、その場で state を書き込む
          await io.write(stateName, JSON.stringify(state, null, 2) + '\n');
        } catch (error) {
          const message = String(error?.message ?? error);
          row.actionError = message;
          row.reason = `${row.reason}; 実行失敗: ${message}`;
          actionProblems.push({ id: entry.id, problem: 'action-failed', error: message });
          // 1件の指示で行動が失敗しても、その指示の row に actionError を付けて次の指示へ進む
        }
      }
    }
    rows.push(row);
  }

  const problems = [...actionProblems, ...(args.lintReport ? lintChaseReport(fs.readFileSync(args.lintReport, 'utf8'), { statusRows: rows }) : [])];
  if (args.act) {
    await appendExplanations(rows, now, state, io);
    await io.write(stateName, JSON.stringify(state, null, 2) + '\n');
    await io.write('order-pickup-status.md', renderStatus(rows, { now, undeployedPcs }));
  }
  const counts = Object.fromEntries(['picked', 'resolved', 'notice', 'waiting', 'backlog', 'unpicked', 'unpicked-overdue', 'launched', 'done-unrecorded'].map(key => [key, rows.filter(row => row.state === key).length]));
  // 1件の指示で行動が失敗しても、その指示の row に actionError を付けて次の指示へ進む。最後に ok:false と problems に action-failed を入れる
  return { ok: problems.length === 0, pcs, counts, actions: executed.length ? executed : rows.filter(row => row.actionPlan).map(row => ({ id: row.id, state: row.state, ...row.actionPlan })), problems };
}

async function main() {
  const lock = path.join(os.tmpdir(), 'order-pickup-watch.lock');
  let lockFd;
  try {
    if (fs.existsSync(lock) && Date.now() - fs.statSync(lock).mtimeMs >= 10 * MINUTE) fs.unlinkSync(lock);
    try { lockFd = fs.openSync(lock, 'wx'); } catch (error) { if (error.code === 'EEXIST') throw new Error('別の order-pickup-watch が実行中です'); throw error; }
    fs.writeFileSync(lockFd, `${process.pid}\n`, 'utf8');
    const result = await runCli();
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 2;
  } catch (error) { console.error(JSON.stringify({ ok: false, error: error.message })); process.exitCode = 1; }
  finally { try { if (lockFd !== undefined) fs.closeSync(lockFd); } catch {} try { if (lockFd !== undefined) fs.unlinkSync(lock); } catch {} }
}

if (isEntry(import.meta.url)) await main();
