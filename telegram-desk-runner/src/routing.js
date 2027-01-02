import { failureNotice, shareCauses } from './failure-notice.js';
import config from '../config/routing.json' with { type: 'json' };
import { sensitive } from './text.js';
import { queue } from './outbox.js';

export function validateRouting({ accounts, businesses }) {
  const invalid = () => { throw Error('担当表が不正です'); };
  if (!accounts || Array.isArray(accounts) || !Array.isArray(businesses)) invalid();
  for (const [pc, account] of Object.entries(accounts)) {
    if (!/^\d{3}$/.test(pc) || typeof account !== 'string' || !/^[a-z]{1,24}$/.test(account) || sensitive(account)) invalid();
  }
  const ids = new Set(), owners = new Set();
  for (const { id, name, pc, fallback } of businesses) {
    if (typeof id !== 'string' || !/^[a-z-]+$/.test(id) || ids.has(id) || owners.has(pc)
      || typeof name !== 'string' || !name.trim() || !Array.isArray(fallback)
      || new Set([pc,...fallback]).size !== fallback.length + 1
      || ![pc,...fallback].every(p => typeof p === 'string' && Object.hasOwn(accounts,p))) invalid();
    ids.add(id);
    owners.add(pc);
  }
  if (!ids.has('general')) invalid();
  const event = businesses.find(b => b.id === 'event');
  if (event && businesses.some(b => b.fallback.includes(event.pc))) invalid();
  return { accounts, businesses };
}

export const { accounts, businesses } = validateRouting(config);
export const business = id => businesses.find(b => b.id === id) ?? businesses.find(b => b.id === 'general');
export const defaultPc = business().pc;
export const knownPc = pc => typeof pc === 'string' && Object.hasOwn(accounts,pc);
const minute = 60_000, hour = 60 * minute;
export const urgent = (row, now) => Date.parse(row.dueAt) <= now + 24 * hour;
const fields = (obj, names) => obj && typeof obj === 'object' && !Array.isArray(obj)
  && Object.keys(obj).every(k => names.includes(k));
const stamp = v => v === null || (Number.isSafeInteger(v) && v >= 0 && v < 8.64e15)
  || (typeof v === 'string' && /^\d{4}-\d\d-\d\dT[\d:.+-]+Z?$/.test(v) && Number.isFinite(Date.parse(v)));
const time = v => typeof v === 'number' ? v : Date.parse(v);
const count = n => Number.isSafeInteger(n) && n >= 0;

export function validReport(body) {
  if (!body || (body.op !== undefined && body.op !== 'heartbeat')) return false;
  const { pc, account, login, pace, share, version } = body;
  return fields(body,['op','pc','account','login','pace','share','version'])
    && knownPc(pc) && accounts[pc] === account
    && fields(login,['loggedIn','expiresAt']) && typeof login.loggedIn === 'boolean' && stamp(login.expiresAt)
    && fields(pace,['status','hold','until','fiveHourPct','sevenDayPct','measuredAt'])
    && typeof pace.status === 'string' && /^[a-z_-]{1,24}$/i.test(pace.status) && !sensitive(pace.status)
    && typeof pace.hold === 'boolean' && stamp(pace.until) && stamp(pace.measuredAt)
    && [pace.fiveHourPct,pace.sevenDayPct].every(p => p === null || Number.isFinite(p) && p >= 0 && p <= 100)
    && (['off','on'].includes(share) || fields(share,['skipped','failures','consecutive','cause'])
      && (!Object.hasOwn(share,'cause') || typeof share.cause === 'string' && Object.hasOwn(shareCauses,share.cause))
      && [share.skipped,share.failures,share.consecutive].every(count))
    && typeof version === 'string' && /^[a-z0-9._-]{1,32}$/i.test(version) && !sensitive(version);
}

export function state(report, now) {
  if (!report) return '準備中';
  if (now - report.receivedAt > 10 * minute) return '応答なし';
  if (!report.login.loggedIn || time(report.login.expiresAt) <= now) return 'ログイン切れ';
  if (report.pace.hold && !(time(report.pace.until) <= now)) return '使用量の調整中';
  return '動いている';
}

export function pcSummary(tx, now) {
  return Object.keys(accounts).sort().map(pc => {
    const r = tx.get('pcs',pc);
    const last = r ? new Date(r.receivedAt + 9 * hour).toISOString().slice(5,16).replace('T',' ') : 'なし';
    return pc + '　' + state(r,now) + '　最終応答 ' + last + '　週 ' + (r?.pace.sevenDayPct == null ? '不明' : r.pace.sevenDayPct + '%');
  }).join('\n');
}

function availableFallback(tx, b, owner, pace, now) {
  return b.fallback.find(pc => pc !== owner
    && (!pace || accounts[pc] !== accounts[owner]) && state(tx.get('pcs',pc),now) === '動いている');
}

export function stalledPcs(tx, now, { loginSoon = false } = {}) {
  const result = [];
  for (const pc of Object.keys(accounts).sort()) {
    const report = tx.get('pcs',pc);
    const reason = state(report,now);
    const expiresAt = loginSoon === true && (reason === '動いている' || reason === '使用量の調整中')
      && report.login.loggedIn === true ? time(report.login.expiresAt) : null;
    const soon = Number.isSafeInteger(expiresAt) && expiresAt > now && expiresAt - now <= 72 * hour;
    if (!soon && reason === '動いている') continue;
    const b = businesses.find(b => b.pc === pc);
    // 個別の依頼の待ち時間とは独立に、今使える代替PCを示す。
    const fallback = b && availableFallback(tx,b,pc,reason === '使用量の調整中',now);
    result.push({ pc, reason:soon ? 'ログイン期限間近' : report ? reason : '未導入',
      ...(soon ? { loginExpiresAt:expiresAt } : {}),
      sinceMinutes:report ? Math.max(0,Math.floor((now-report.receivedAt)/minute)) : null,
      lastSeenAt:report?.receivedAt ?? null, version:report?.version ?? null, fallback:fallback ?? null });
  }
  return result;
}

export function route(tx, row, now) {
  const b = business(row.business);
  const owner = row.ownerPc || b.pc;
  const r = tx.get('pcs',owner);
  const reason = state(r,now);
  const age = now - Date.parse(row.requestedAt);
  const pace = reason === '使用量の調整中';
  // 一度も応答が無いPC（作業役が未導入）は待っても戻らないので、すぐ非常用へ回す。
  let emergency = reason === '準備中' || (reason !== '動いている' && age >= 10 * minute);
  if (pace) {
    const due = Date.parse(row.dueAt);
    const limit = Number.isFinite(due) ? due - Math.max(hour,(due-now)*0.2) : now - age + 6 * hour;
    const until = time(r.pace.until);
    emergency = Number.isFinite(until) ? until > limit : age >= 2 * hour;
  }
  const fallback = emergency && availableFallback(tx,b,owner,pace,now);
  return { owner, reason, emergency, fallback, age };
}

export function eligible(tx,row,pc,now,urgentOnly,legacy) {
  if (urgentOnly && !urgent(row,now)) return false;
  const r = route(tx,row,now);
  if (pc !== r.owner) return pc === r.fallback;
  // 旧作業役は状態報告を送らない。本人から取得要求があれば稼働の証拠になる。
  if (r.reason === '準備中' || r.reason === '応答なし') return !r.emergency || (legacy && !r.fallback && !tx.get('pcs',pc));
  if (r.reason === '使用量の調整中') {
    const p = tx.get('pcs',pc).pace;
    return !r.emergency && urgent(row,now) && p.fiveHourPct < 85 && p.sevenDayPct < 95;
  }
  return r.reason === '動いている';
}

export function dailyNotice(tx, now, chatId, threadId, key, text) {
  const day = new Date(now + 9 * hour).toISOString().slice(0,10);
  if (!chatId || tx.get('daily',key) === day) return false;
  queue(tx,{ type:'message',chatId:String(chatId),threadId,card:{ text } });
  tx.put('daily',key,day);
  return true;
}

export function monitor(tx, now, chatId, threadId) {
  const counts = new Map();
  let sent = false;
  for (const row of tx.list('rows')) {
    if (row.status !== '依頼中' && row.statusReason !== '心拍切れ') continue;
    const { owner, reason, age, emergency, fallback } = route(tx,row,now);
    const last = tx.get('pcs',owner)?.receivedAt ?? Date.parse(row.requestedAt);
    if (['準備中','応答なし'].includes(reason) && now-last >= 30*minute)
      counts.set(owner,(counts.get(owner) ?? 0)+1);
    if (emergency && !fallback && age >= 30*minute)
      sent = dailyNotice(tx,now,chatId,threadId,'stuck/'+row.id,
        failureNotice('担当の'+owner+'も非常用も使えません。'+row.caseName+'の件が止まっています',
          '担当は'+reason+'で、引き継げる非常用PCがありません',
          '窓口が次の監視時に担当と非常用PCの稼働状況を再確認します。')) || sent;
  }
  for (const [pc,n] of counts) sent = dailyNotice(tx,now,chatId,threadId,'offline/'+pc,
    failureNotice(pc+'の作業役が30分応答していません。'+n+'件が待っています',
      'そのPCから30分以上状態報告がありません（停止の理由は窓口から確認できません）',
      '応答のある非常用PCがあれば依頼をそちらへ回します。戻らない場合は、そのPCの定期タスク OrgiastTelegramDeskRunner の状態と ~/.claude/telegram-desk/run.log を確かめて起動し直します。')) || sent;
  return sent;
}
