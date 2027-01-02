#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { scanAskCards } from './lib/personal-ask-card-watch.mjs';
import { loadPlaces } from './lib/personal-auth-places.mjs';
import { parseOrders } from './order-poll-standard.mjs';
import { findRepeats, readResolved } from './remedy-repeat-guard.mjs';
import { isEntry } from './is-entry.mjs';
import { safeOrderId } from './order-pickup-ack.mjs';
import { driveDeps, fixtureDeps, formatJst, parseOrderEntries, pickedEvidence } from './order-pickup-watch.mjs';
import { parseCards, judgeDelivery } from './lib/card-delivery-watch.mjs';

const MINUTE = 60_000;
const STATE = 'order-backlog-state.json';
const config = JSON.parse(fs.readFileSync(new URL('../config/order-backlog-watch.json', import.meta.url), 'utf8'));

function parseAck(text, pc) {
  if (!text) return null;
  let ack;
  try { ack = JSON.parse(text); } catch { return null; }
  if (!ack || typeof ack !== 'object' || (ack.pc !== undefined && ack.pc !== pc)) return null;
  const lists = [ack.executed, ack.launched, ack.done].filter(v => v !== undefined);
  const hasDoneAt = ack.doneAt && typeof ack.doneAt === 'object' && !Array.isArray(ack.doneAt);
  if ((!lists.length && !hasDoneAt) || !lists.every(list => Array.isArray(list) && list.every(id => typeof id === 'string'))) return null;
  return ack;
}

async function measure(pc, io, previous, now) {
  const safeRead = async name => {
    try { return await io.read(name); }
    catch (error) { return { text: '', modifiedMs: null, unreadable: true, error: error?.message ?? String(error), name }; }
  };
  const [order, latest, ackFile, summary, usageFile] = await Promise.all([
    safeRead(`order-${pc}.md`), safeRead(`latest-order-poll-${pc}.md`), safeRead(`order-pickup-ack-${pc}.json`),
    safeRead(`summary-${pc}.md`), safeRead(`usage-${pc}.md`),
  ]);
  const unreadableFiles = [order, latest, ackFile, summary].filter(file => file.unreadable);
  const inactive = !unreadableFiles.length && Boolean(order.missing && latest.missing);
  const ack = parseAck(ackFile.text, pc);
  const measurable = !inactive && !unreadableFiles.length && ack !== null;
  const entries = parseOrderEntries(order.text)
    .filter(e => e.kind === 'task' && e.placedAt !== null && now - e.placedAt <= config.lookbackHours * 60 * MINUTE)
    .filter(e => !/(?:-to\d{3})?-r\d+$/.test(e.id))
    .sort((a, b) => a.placedAt - b.placedAt);
  const done = new Set(ack?.done);
  const summaryText = ((summary.text ?? '').match(/^##.*$/gm) ?? []).join('\n');
  // 再発行の元IDは滞留判定だけに使い、実行時刻を追跡する seenDone には混ぜない。
  const completed = new Set(done);
  for (const key of [...done, ...Object.keys(ack?.doneAt ?? {})]) {
    const original = key.replace(/-(?:(?:to\d{3}-)?r\d+|reissue)$/, '');
    if (original !== key) completed.add(original);
  }
  const waiting = entries.filter(({ id }) =>
    !pickedEvidence({ id, summaryText, latestText: latest.text, ack }) &&
    !completed.has(id) && !completed.has(safeOrderId(id)));

  // 初回の done は基準集合。旧版の executed と lastExecAt には summary 等の証跡も含まれる。
  const seenDone = new Set(previous?.seenDone);
  let observedDoneAt = previous?.observedDoneAt ?? null;
  if (ack && previous?.seenDone && ack.done?.some(id => !seenDone.has(id))) {
    observedDoneAt = new Date(now).toISOString();
  }
  for (const id of done) seenDone.add(id);
  const last = Math.max(...[ack?.lastDoneAt, observedDoneAt].map(Date.parse).filter(Number.isFinite));
  const age = ms => Number.isFinite(ms) ? Math.floor((now - ms) / MINUTE) : null;
  const pending = waiting.length;
  const oldest = waiting[0];
  const oldestPendingMin = age(oldest?.placedAt);
  const lastExecAt = Number.isFinite(last) ? new Date(last).toISOString() : null;
  const sinceLastExecMin = age(last);
  const heartbeatAgeMin = age(latest.modifiedMs);
  const usageAgeMin = age(usageFile.modifiedMs);
  const issues = {};
  if (unreadableFiles.length) {
    const failures = unreadableFiles.map(file => `${file.name}: ${file.error}`).join('／');
    issues.unreadable = `受領記録や指示の取得に失敗（${failures}）で点検できない`;
  } else if (!inactive && !ack) {
    issues.noack = `受領記録 order-pickup-ack-${pc}.json が Drive に無く、未実行件数を正確に数えられない（推定${pending}件）`;
  }
  if (measurable && pending > config.pendingMax) issues.count = `未実行${pending}件（上限${config.pendingMax}件）`;
  if (measurable && pending) {
    if (lastExecAt && now - last > config.idleMinutes * MINUTE) {
      issues.idle = `実行記録なし${sinceLastExecMin}分で未実行${pending}件`;
    } else if (!lastExecAt && now - oldest.placedAt > config.idleMinutes * MINUTE) {
      issues.unknown = `実行記録が取れず最古の未実行が${oldestPendingMin}分前`;
    }
  }
  if (!inactive) {
    if (heartbeatAgeMin === null) issues.missing = '心拍ファイルなし';
    else if (now - latest.modifiedMs > config.heartbeatStaleMinutes * MINUTE) {
      issues.stale = `ポーラー心拍が${heartbeatAgeMin}分前で停止`;
    }
    if (Number.isFinite(usageFile.modifiedMs) && now - usageFile.modifiedMs >= config.usageStaleMinutes * MINUTE) {
      issues.usageStale = `Drive上の usage-${pc}.md が${usageAgeMin}分前から更新なし（Drive同期停止の疑い）`;
    }
  }
  const reasons = Object.values(issues);
  const alert = reasons.length > 0;
  const row = { pc, measurable, inactive, pending, oldestPendingId: oldest?.id ?? null, oldestPendingMin,
    lastExecAt, sinceLastExecMin, heartbeatAgeMin, usageAgeMin, alert, reasons };
  const lastAlertAt = previous?.lastAlertAt ?? {};
  const due = [];
  let needsAction = false;
  for (const [type, reason] of Object.entries(issues)) {
    const repeat = type === 'noack' || type === 'unreadable' ? config.noackRepeatMinutes : config.repeatAlertMinutes;
    if (!lastAlertAt[type] || now - Date.parse(lastAlertAt[type]) >= repeat * MINUTE) {
      due.push(reason);
      if (type !== 'noack') needsAction = true;
      lastAlertAt[type] = new Date(now).toISOString();
    }
  }
  let line = null;
  if (due.length) {
    line = `- ${pc}: ${due.join('／')}`;
    if (measurable && oldest) {
      const ids = waiting.slice(0, 5).map(e => e.id).join(', ');
      const elapsed = oldestPendingMin >= 60 ? `${Math.floor(oldestPendingMin / 60)}時間` : `${oldestPendingMin}分`;
      line += ` — 最古 ${oldest.id}（${elapsed}前）、先頭: ${ids}`;
    }
  } else if (!inactive && !alert && previous?.alert) {
    line = `- ${pc}: 指示滞留アラート解消（未実行${pending}件）`;
  }
  const state = { alert, lastAlertAt, lastExecAt, observedDoneAt };
  if (ack?.done || previous?.seenDone) state.seenDone = [...seenDone];
  return { row, line, state, needsAction, summary, orders: parseOrders(order.text ?? '') };
}

function renderStatus(pcs, now) {
  const lines = [`最終計測: ${formatJst(now)}`, '',
    '| PC | 未実行件数 | 最古未実行 | 最後の実行記録 | 心拍経過 | usage経過 | 判定 |', '|---|---:|---|---|---|---|---|'];
  for (const r of pcs) {
    if (r.inactive) {
      lines.push(`| ${r.pc} | - | - | - | - | - | 未稼働 |`);
      continue;
    }
    const status = r.reasons.some(reason => reason.includes('取得に失敗'))
      ? r.reasons.join('／')
      : r.measurable ? r.reasons.join('／') || '正常' : `受領記録なし（推定${r.pending}件・計測不能）`;
    const oldest = r.measurable && r.pending ? `${r.oldestPendingId}（${r.oldestPendingMin}分前）` : '-';
    const last = r.lastExecAt ? formatJst(Date.parse(r.lastExecAt)) : '不明';
    const beat = r.heartbeatAgeMin === null ? '心拍ファイルなし' : `${r.heartbeatAgeMin}分`;
    const usage = r.usageAgeMin === null ? 'なし' : `${r.usageAgeMin}分`;
    lines.push(`| ${r.pc} | ${r.measurable ? r.pending : '-'} | ${oldest} | ${last} | ${beat} | ${usage} | ${status} |`);
  }
  return lines.join('\n') + '\n';
}

function limitedSearch(searchCards, fixture) {
  let count = 0;
  let expired = false;
  const deadline = performance.now() + 45_000;
  const timeout = new Error('検索時間上限（45秒）');
  const search = searchCards ?? (async query => {
    if (fixture) throw new Error('fixtureで検索未指定');
    const { searchMessages } = await import('./beeper-api.mjs');
    if (performance.now() >= deadline) throw timeout;
    return searchMessages(query, { limit: 20 });
  });
  return async query => {
    if (count >= 30) throw new Error('検索回数上限（30回）');
    const remaining = deadline - performance.now();
    if (expired || remaining <= 0) throw timeout;
    count++;
    let timer;
    try {
      const limit = new Promise((_, reject) => {
        timer = setTimeout(() => {
          expired = true;
          reject(timeout);
        }, Math.ceil(remaining));
      });
      return await Promise.race([search(query), limit]);
    } finally {
      clearTimeout(timer);
    }
  };
}

async function checkDelivery(summaries, now, searchCards, fixture) {
  const settings = JSON.parse(fs.readFileSync(new URL('../config/card-delivery-watch.json', import.meta.url), 'utf8'));
  if (!settings.enabled) return { undelivered: [], notes: ['- 未検査: 設定で無効'] };
  const cards = [];
  const notes = [];
  for (const { pc, summary } of summaries) {
    if (summary.unreadable || summary.missing) {
      notes.push(`- 未検査: ${pc}（報告ファイル取得不可）`);
      continue;
    }
    const parsed = parseCards({ pc, text: summary.text });
    for (const card of parsed) {
      if (!card.closed && card.audience && card.issuedAt === null) {
        notes.push(`- 未検査: ${pc} ${card.id}（発行日時不明）`);
      }
      cards.push(card);
    }
  }
  const result = await judgeDelivery({ cards, now, search: limitedSearch(searchCards, fixture),
    kimChats: settings.kimChats, groboChats: settings.groboChats, graceMs: settings.graceHours * 60 * MINUTE });
  for (const { pc, id, reason } of result.unchecked) {
    notes.push(`- 未検査: ${pc} ${id}（${reason.replace(/[\r\n]+/g, ' ')}）`);
  }
  return { undelivered: result.undelivered, notes };
}

export async function runCli(args = process.argv.slice(2), injected = {}) {
  const { values } = parseArgs({ args, options: {
    'dry-run': { type: 'boolean' }, 'fixture-dir': { type: 'string' }, 'summary-file': { type: 'string' },
    now: { type: 'string' }, pcs: { type: 'string' },
  } });
  const now = values.now === undefined ? Date.now() : Date.parse(values.now);
  const measuredAt = new Date(now).toISOString();
  const targets = new Set(values.pcs?.split(',') ?? config.pcs);
  for (const pc of targets) if (!/^\d{3}$/.test(pc)) throw new Error(`不正なPC番号: ${pc}`);
  const io = injected.io ?? (values['fixture-dir'] !== undefined ? fixtureDeps(values['fixture-dir'], injected) : await driveDeps(injected));
  const state = JSON.parse((await io.read(STATE)).text || '{}');
  state.pcs ??= {};
  const pcs = [];
  const orders = [];
  const lines = [];
  let needsAction = false;
  const askCards = [];
  const file = values['summary-file'] ?? path.join(process.env.USERPROFILE || os.homedir(), 'gb-reports', 'summary-000.md');
  let notificationLines;
  function hasNotification(prefix) {
    if (!notificationLines) {
      try { notificationLines = fs.readFileSync(file, 'utf8').split('\n'); }
      catch { notificationLines = []; }
    }
    return notificationLines.some(line => line.startsWith(prefix));
  }
  const previousCards = new Set(state.askCardKeys);
  const cardKeys = new Set();
  const scanned = new Set();
  let places = injected.places;
  const summaries = [];
  for (const pc of targets) {
    const result = await measure(pc, io, state.pcs[pc], now);
    summaries.push({ pc, summary: result.summary });
    pcs.push(result.row);
    orders.push(...result.orders);
    state.pcs[pc] = result.state;
    if (result.line) {
      lines.push(result.line);
      if (result.needsAction) needsAction = true;
    }
    if (result.summary.unreadable || result.summary.missing) continue;
    try {
      places ??= loadPlaces();
      const { findings } = scanAskCards({ pc, text: result.summary.text, now, places });
      scanned.add(pc);
      for (const card of findings) {
        askCards.push(card);
        if (cardKeys.has(card.key)) continue;
        const prefix = `- 金さんへの依頼の様式違反（R-1682）: ${pc} ${card.label} — `;
        if (!previousCards.has(card.key) || !hasNotification(prefix)) {
          lines.push(`${prefix}${card.codes.join('+')}。金さんへ渡さず、担当PCが道筋を実測して【場所】行つきで出し直す`);
        }
        cardKeys.add(card.key);
      }
    } catch (error) {
      lines.push(`- 依頼様式の走査に失敗: ${pc} ${error?.message ?? String(error)}`);
    }
  }
  for (const key of previousCards) {
    if (!scanned.has(key.split('/')[0])) cardKeys.add(key);
  }
  state.askCardKeys = [...cardKeys];
  // Driveから取得済みの全PC分をまとめ、宛先を変えた再依頼も検出する。
  const repeats = findRepeats(orders, { now, resolved: readResolved() });
  const previous = new Set(state.repeatKeys);
  state.repeatKeys = [];
  const repeatLines = repeats.map(r => {
    const key = [r.id, r.target, r.kind].join('/');
    state.repeatKeys.push(key);
    const line = `- 同じ対策の繰り返し: ${r.id}（対象${r.target}、${r.kind}、${r.count}回目、前回 ${r.priorIds.at(-1)}）`;
    if (!previous.has(key)) lines.push(line);
    return line;
  });
  let delivery;
  try {
    delivery = await checkDelivery(summaries, now, injected.searchCards, values['fixture-dir'] !== undefined);
  } catch (error) {
    delivery = { undelivered: [], notes: [`- 未検査: 配達確認に失敗（${error.message}）`] };
  }
  let appended = false;
  if (!values['dry-run']) {
    const details = repeatLines.length ? '\n' + repeatLines.join('\n') + '\n' : '';
    const cardStatus = [
      `## 金さんへ渡してはいけない依頼（R-1682・現在 ${askCards.length} 件）`,
      ...askCards.map(card => `- ${card.pc} ${card.label}: ${card.messages.join('／')}`),
      ...[...targets].filter(pc => !scanned.has(pc)).map(pc => `- 未検査: ${pc}`),
    ];
    const deliveryStatus = [`## 書いたのに届いていないカード（R-1684・現在 ${delivery.undelivered.length} 件）`];
    const label = '書いたのに届いていないカード（R-1684）';
    const day = 24 * 60 * MINUTE;
    const notified = { ...state.cardDelivery?.notified };
    for (const key of Object.keys(notified)) {
      if (now - notified[key] >= day) delete notified[key];
    }
    const seen = new Set();
    for (const card of delivery.undelivered) {
      const { pc, id, key } = card;
      const audience = card.audience === 'kim' ? '金さん宛' : 'グロボ宛';
      const note = card.mentionedOnly ? '・IDの言及だけで本文は未達' : '';
      const detail = `${audience}・発行から${card.ageHours}時間・次の担当=カードを書いた${pc}${note}`;
      deliveryStatus.push(`- ${pc} ${id}: ${detail}`);
      const prefix = `- ${label}: ${pc} ${id} — `;
      if (!seen.has(key) && (notified[key] === undefined || !hasNotification(prefix))) {
        lines.push(`${prefix}${detail}。書いた席が届けて、届いた時刻を記録する`);
        notified[key] = now;
      }
      seen.add(key);
    }
    state.cardDelivery = { notified };
    delete state.undeliveredCards;
    const sections = [...cardStatus, ...deliveryStatus, ...delivery.notes];
    await io.write('order-backlog-status.md', renderStatus(pcs, now) + details + '\n' + sections.join('\n') + '\n');
    if (lines.length) {
      const header = `## 指示滞留アラート ${formatJst(now)}（order-backlog-watch）`;
      if (needsAction) {
        lines.push('- 対応のお願い（ふわ）: 該当PCのポーラーと実行中セッションを確認し、回収物を先に回すか別PCへ振り替える');
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, `\n\n${header}\n${lines.join('\n')}\n`, 'utf8');
      appended = true;
    }
    await io.write(STATE, JSON.stringify(state, null, 2) + '\n');
  }
  return { ok: true, measuredAt, pcs, appended, repeats, askCards };
}

if (isEntry(import.meta.url)) {
  try { console.log(JSON.stringify(await runCli())); }
  catch (error) { console.error(JSON.stringify({ ok: false, error: error.message })); process.exitCode = 1; }
}
