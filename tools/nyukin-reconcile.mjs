// REQUESTED-BY: 金さん 2026-12-24（指示ID 20261224-1320-018-booth-profit-freee-nyukin-to000）
// 振込名義の対応表は <home>/.claude/nyukin-reconcile/payer-aliases.json に置く。
// 会社名ごとに名義を配列で指定する。架空例: {"ＡＢＣサンプル株式会社":["エービーシーサンプル"]}
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { CASES_SHEET, readSheet, companyName, normalize } from './lib/inquiry-sheet.mjs';
import { freeeGet, listPartners } from './freee-query.mjs';
import { getAccessToken } from './lib/freee-auth.mjs';

const DAY = 86400000;
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const shift = (date, days) => iso(Date.parse(date) + days * DAY);
const paid = '入金済み', bank = '入金済み（freee未消込）', check = '要確認';
const unpaid = '未入金', missing = 'freeeに請求なし（入金も見当たらない）', blank = '請求書発行欄が空';
const groups = new Set(['オージャスト', 'nextfoward', 'nextforward', '東邦鋼業']);
const company = value => companyName(value).replaceAll('様', '');
const clean = value => String(value ?? '').trim().replace(/[\r\n]+/g, ' ');

export function sheetDate(value) {
  const s = normalize(value);
  if (/^\d{1,5}(?:\.\d+)?$/.test(s) && Number(s) > 0) return iso((Math.floor(Number(s)) - 25569) * DAY);
  const m = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?(?:[ t(].*)?$/.exec(s);
  if (!m) return null;
  const date = [m[1], m[2].padStart(2, '0'), m[3].padStart(2, '0')].join('-');
  return Number.isFinite(Date.parse(date)) && iso(Date.parse(date)) === date ? date : null;
}

export function selectRows(rows, today, groupNames = groups) {
  const targets = [], blanks = [];
  rows.forEach((r, index) => {
    if (!index || normalize(r[22]) || !['確定', '納品完了'].includes(normalize(r[1]))) return;
    const due = sheetDate(r[14]);
    const amount = Number(normalize(r[15]).replace(/[,¥円\s]/g, ''));
    if (!due || due >= today || !Number.isFinite(amount) || amount <= 0) return;
    const flag = normalize(r[21]);
    const item = { row: index + 1, code: clean(r[8]), company: clean(r[9]), project: clean(r[10]),
      issue: sheetDate(r[13]), due, amount, days: (Date.parse(today) - Date.parse(due)) / DAY };
    if (/^[○◯]/.test(flag)) targets.push(item);
    else if (!flag && !groupNames.has(company(item.company))) blanks.push({ ...item, status: blank });
  });
  const advance = r => Number(r.project.endsWith('前金'));
  targets.sort((a, b) => (a.issue || '9999').localeCompare(b.issue || '9999') || advance(b) - advance(a));
  return { targets, blanks };
}

export function payer(value) {
  return normalize(value).replace(/\s/g, '').replace(/^振込/, '')
    .replace(/^\(?[カユドガメイザシエ][).]|\([カユドガメイザシエ]\)?$/g, '')
    .replace(/[・.]/g, '').replace(/[-−―‐ー]/g, 'ー')
    .replace(/[ァィゥェォッャュョヮヵヶ]/g, c => 'アイウエオツヤユヨワカケ'['ァィゥェォッャュョヮヵヶ'.indexOf(c)]);
}

function amounts(n) {
  return new Set([n, Math.floor(n * 11 / 10), Math.round(n * 11 / 10)]);
}

function compatible(row, deal) {
  const opposite = row.project.endsWith('前金') ? '残金' : row.project.endsWith('残金') ? '前金' : '';
  return !opposite || !deal.details?.some(d => d.description?.includes(opposite));
}

function lastPayment(deal) {
  return deal.payments?.map(p => sheetDate(p.date)).filter(Boolean).sort().at(-1) ?? null;
}

function settlementMatches(deal, members) {
  const issued = sheetDate(deal.issue_date);
  const last = lastPayment(deal);
  return issued && last && members.every(r => r.issue && issued >= shift(r.issue, -60) && last >= r.issue);
}

export function reconcile({ rows, deals, partners, walletTxns, aliases = {}, today }) {
  const { targets, blanks } = selectRows(rows, today);
  const names = new Map(partners.map(p => [String(p.id), company(p.name)]));
  const companyDeals = new Map();
  for (const deal of deals) {
    const key = names.get(String(deal.partner_id));
    if (!key || (deal.type && deal.type !== 'income')) continue;
    if (!companyDeals.has(key)) companyDeals.set(key, []);
    companyDeals.get(key).push(deal);
  }
  const aliasMap = new Map(Object.entries(aliases).map(([key, values]) => [company(key), values.map(payer)]));
  const byCompany = new Map();
  for (const row of targets) {
    const key = company(row.company);
    if (!byCompany.has(key)) byCompany.set(key, []);
    byCompany.get(key).push(row);
  }
  const available = walletTxns.filter(t => t.due_amount > 0 && t.date <= today && (!t.entry_side || t.entry_side === 'income'));
  const usedDeals = new Set(), usedTxns = new Set();
  const plans = [];
  for (const row of targets) {
    const key = company(row.company);
    const all = byCompany.get(key);
    const variants = [[row]];
    if (key && all.length > 1 && row === all[0]) variants.push(all);
    const kana = /^[\p{Script=Katakana}ー・.−―‐-]+$/u.test(key) ? [payer(key)] : aliasMap.get(key) || [];
    const matches = t => {
      const name = payer(t.description);
      return kana.some(k => k.length > 2 ? name.includes(k) : name === k && !!k);
    };
    for (const members of variants) {
      const values = amounts(members.reduce((sum, r) => sum + r.amount, 0));
      const valid = t => members.every(r => r.issue && t.date >= r.issue);
      const findDeal = (status, accept = () => true) => companyDeals.get(key)?.find(d => !usedDeals.has(d.id) &&
        d.status === status && values.has(Number(d.amount)) && members.every(r => compatible(r, d)) && accept(d, members));
      plans.push({ members, values, valid, matches, findDeal });
    }
  }

  // 優先順位ごとに全行を走査し、先の行の手数料候補が後の完全一致を奪わないようにする。
  for (const status of [paid, bank, check, unpaid]) {
    for (const { members, values, valid, matches, findDeal } of plans) {
      if (members.some(r => r.status)) continue;
      let deal, txn;
      const notes = members.length > 1 ? ['まとめ払い'] : [];
      if (status === paid || status === unpaid) {
        deal = status === paid ? findDeal('settled', settlementMatches) : findDeal('unsettled');
        if (!deal) continue;
      } else {
        txn = available.find(t => !usedTxns.has(t.id) && valid(t) && matches(t) &&
          (status === bank ? values.has(Number(t.amount)) :
            [...values].some(v => v - t.amount >= 1 && v - t.amount <= 1100)));
        if (!txn) continue;
        usedTxns.add(txn.id);
        if (status === check) notes.push('振込手数料差引の可能性');
        deal = findDeal('unsettled');
      }
      if (deal) usedDeals.add(deal.id);
      const paidDate = status === paid
        ? lastPayment(deal)
        : txn?.date ?? null;
      for (const r of members) Object.assign(r, { status, paidDate, dealId: deal?.id ?? null,
        walletTxnId: txn?.id ?? null, note: notes.join('、') });
    }
  }
  // 明細・未決済取引でも説明できない行だけ、日付の合わない決済を確認候補にする。
  for (const { members, findDeal } of plans) {
    if (members.some(r => r.status)) continue;
    const deal = findDeal('settled');
    if (!deal) continue;
    usedDeals.add(deal.id);
    const note = (members.length > 1 ? 'まとめ払い、' : '') + '過去の同額取引の可能性';
    for (const r of members) Object.assign(r, { status: check, paidDate: null, dealId: deal.id, walletTxnId: null, note });
  }
  for (const { members: [row], values, valid, matches } of plans.filter(p => p.members.length === 1)) {
    if (row.status) continue;
    const others = available.filter(t => !usedTxns.has(t.id) && valid(t) && values.has(Number(t.amount)) && !matches(t));
    const note = others.length === 1 ? '同額の別名義入金あり: ' + others[0].date + '・' + clean(others[0].description) : '';
    Object.assign(row, { status: missing, paidDate: null, dealId: null, walletTxnId: null, note });
  }
  const summary = [paid, bank, check, unpaid, missing, blank].map(status => {
    const items = (status === blank ? blanks : targets).filter(r => r.status === status);
    return { status, count: items.length, total: items.reduce((sum, r) => sum + r.amount, 0) };
  });
  return { today, results: targets, blanks, summary };
}

export async function fetchFreee(targets, today, deps = {}) {
  if (!targets.length) return { deals: [], walletTxns: [], partners: [] };
  const token = await (deps.getAccessToken ?? getAccessToken)();
  // 全行で請求日が不明な場合だけ開始日を省略する。
  const first = targets.map(r => r.issue).filter(Boolean).sort()[0];
  async function pages(resource, params) {
    const out = [];
    for (let offset = 0; ; offset += 100) {
      const page = await (deps.freeeGet ?? freeeGet)(token, '/api/1/' + resource,
        { company_id: 11975741, limit: 100, offset, ...params });
      const items = page[resource];
      if (!Array.isArray(items)) throw Error('取得失敗');
      out.push(...items);
      if (items.length < 100) return out;
    }
  }
  const [deals, walletTxns, partners] = await Promise.all([
    pages('deals', { type: 'income', start_issue_date: first ? shift(first, -60) : undefined }),
    pages('wallet_txns', { entry_side: 'income', start_date: first ? shift(first, -7) : undefined, end_date: today }),
    (deps.listPartners ?? listPartners)(token),
  ]);
  if (!Array.isArray(partners)) throw Error('取得失敗');
  return { deals, walletTxns, partners };
}

const yen = value => value.toLocaleString('ja-JP') + '円';
const label = r => `${r.row}行 ${r.company} / ${r.project} ${yen(r.amount)}`;
const escapeCell = value => clean(value).replaceAll('|', '\\|');

const aliasWarning = '振込名義の対応表が無いため、カタカナ以外の会社の入金を見落とす可能性があります';

export function markdown({ today, summary, results, blanks, aliasesMissing }) {
  const lines = ['# 入金突合 ' + today, '',
    ...(aliasesMissing ? [aliasWarning, ''] : []),
    '## 区分別集計（税抜）', '',
    ...summary.map(s => `- ${s.status}　${s.count}件 合計${yen(s.total)}`), '',
    '|行|コード|会社|案件|金額税抜|入金予定日|経過日数|区分|入金日|根拠|',
    '|---:|---|---|---|---:|---|---:|---|---|---|'];
  for (const r of results) {
    const evidence = [r.dealId != null && 'deal ' + r.dealId, r.walletTxnId != null && '明細 ' + r.walletTxnId,
      r.note, !r.issue && '請求日不明（明細照合不可）'].filter(Boolean).join('、');
    lines.push('|' + [r.row, r.code, r.company, r.project, yen(r.amount), r.due, r.days, r.status,
      r.paidDate, evidence].map(escapeCell).join('|') + '|');
  }
  function section(title, items) {
    lines.push('', '## ' + title, '', ...items.map(r => `- ${label(r)}（入金予定日 ${r.due}）`));
    if (!items.length) lines.push('該当なし');
  }
  section('売上計上漏れの候補（freeeに請求なし）', results.filter(r => r.status === missing));
  section(blank, blanks);
  return lines.join('\n') + '\n';
}

export function notification(report, previous = {}) {
  const rows = [...report.results, ...report.blanks];
  const state = Object.fromEntries(rows.map(r => [JSON.stringify([r.row, r.company, r.project, r.amount]),
    { label: label(r), status: r.status }]));
  const changes = [];
  for (const [key, item] of Object.entries(state)) {
    const before = previous[key]?.status;
    if (before !== item.status) changes.push(`${item.label}　${before ?? '新規'} → ${item.status}`);
  }
  for (const [key, item] of Object.entries(previous)) {
    if (!state[key]) changes.push(`${item.label}　${item.status} → 対象外`);
  }
  const { count, total } = report.summary.find(s => s.status === unpaid);
  const headline = `未入金${count}件 合計${yen(total)}`;
  const text = changes.length ? ['入金突合: 変更行', ...changes, '未入金一覧（' + headline + '）',
    ...rows.filter(r => r.status === unpaid).map(r => label(r) + ' 予定日 ' + r.due)].join('\n')
    : `入金突合: 変化なし（${headline}）`;
  return { state, text: report.aliasesMissing ? aliasWarning + '\n' + text : text };
}

async function save(report, dir, home, addItem) {
  await mkdir(dir, { recursive: true });
  const path = join(dir, 'state.json');
  let previous;
  try { previous = JSON.parse(await readFile(path, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  const { state, text } = notification(report, previous);
  await writeFile(join(dir, report.today + '.md'), markdown(report));
  const notify = addItem ?? (await import('./kim-inbox.mjs')).addItem;
  await notify(home, { kind: 'info', forceKind: true, source: 'nyukin-reconcile', text,
    dedupeKey: 'nyukin-reconcile:' + report.today, replaceExisting: true }, { drain: false, localOnly: true });
  const tmp = path + '.' + process.pid + '.tmp';
  await writeFile(tmp, JSON.stringify(state, null, 2) + '\n');
  await rename(tmp, path);
}

function failure(json, kind, err, stage) {
  const code = typeof err?.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(err.code) ? err.code : undefined;
  const http = stage && typeof err?.message === 'string' ? /\bHTTP [1-5]\d{2}\b/.exec(err.message)?.[0] : undefined;
  const reason = code ?? http;
  if (json) return JSON.stringify({ error: kind, stage, reason });
  const detail = [stage, reason].filter(Boolean).join(': ');
  return '入金突合: ' + kind + (detail ? '（' + detail + '）' : '');
}

export async function main(args = process.argv.slice(2), deps = {}) {
  const log = deps.log ?? console.log;
  const error = deps.error ?? console.error;
  const home = deps.home ?? process.env.ORGIAST_HOME ?? homedir();
  let options;
  try {
    options = parseArgs({ args, options: {
      'dry-run': { type: 'boolean' }, json: { type: 'boolean' },
      date: { type: 'string', default: iso(Date.now() + 9 * 3600000) },
      'out-dir': { type: 'string', default: join(home, 'gb-reports', 'nyukin-reconcile') },
    } }).values;
    if (sheetDate(options.date) !== options.date || !options['out-dir']) throw Error();
  } catch {
    error('引数エラー [--dry-run] [--date YYYY-MM-DD] [--json] [--out-dir DIR]');
    return 2;
  }
  const today = options.date;
  let report, stage = '設定読込';
  try {
    let aliases = deps.aliases;
    let aliasesMissing = false;
    if (aliases == null) {
      const path = join(home, '.claude', 'nyukin-reconcile', 'payer-aliases.json');
      try {
        aliases = JSON.parse(await readFile(path, 'utf8'));
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
        aliases = {};
        aliasesMissing = true;
      }
    }
    if (!aliases || typeof aliases !== 'object' || Array.isArray(aliases) ||
        !Object.values(aliases).every(names => Array.isArray(names) && names.every(name => typeof name === 'string'))) {
      throw Error();
    }
    stage = '案件一覧';
    const rows = await (deps.readSheet ?? readSheet)(CASES_SHEET, '案件一覧');
    if (!Array.isArray(rows) || !rows.length || !rows.every(Array.isArray)) throw Error();
    const { targets } = selectRows(rows, today);
    stage = 'freee';
    const data = await fetchFreee(targets, today, deps);
    report = reconcile({ rows, aliases, today, ...data });
    if (aliasesMissing) report.aliasesMissing = true;
  } catch (err) {
    error(failure(options.json, '取得失敗', err, stage));
    return 1;
  }
  try {
    if (!options['dry-run']) await save(report, options['out-dir'], home, deps.addItem);
    if (options.json) log(JSON.stringify(report, null, 2));
    else if (options['dry-run']) log(markdown(report));
    else log(join(options['out-dir'], today + '.md'));
    return 0;
  } catch (err) {
    error(failure(options.json, '出力失敗', err));
    return 1;
  }
}

if (isEntry(import.meta.url)) process.exitCode = await main();
