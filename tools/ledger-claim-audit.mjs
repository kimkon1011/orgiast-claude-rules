#!/usr/bin/env node
// summary の登録報告と、ローカル退避分を含まない ledger 正本を照合する。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isEntry } from './is-entry.mjs';
import { driveDeps, fixtureDeps, formatJst } from './order-pickup-watch.mjs';
import { cmdAdd, currentPcName, isSamePc, loadConfig, loadFleetPcMap, loadStore, toIsoJst } from './followup-ledger.mjs';
import { addItem } from './kim-inbox.mjs';
import { redactAll } from './lib/redact.mjs';
import { redactSecrets } from './redact-secrets.mjs';

const SOURCE = 'ledger-claim-audit';
const STATE = SOURCE + '-state.json';
const HUMAN = /ダブルクリック|クリック|承認|人にしかできない|手作業|ログイン|コード貼り付け/;
const LEDGER = /台帳|followup-ledger/i;
const REGISTERED = /登録済み|登録した|登録しました|追加済み/;
const normalize = id => String(id).trim().toLowerCase();
const sanitize = text => redactAll(redactSecrets(text));
const excerpt = line => [...sanitize(line.trim())].slice(0, 200).join('');

// 手順と登録報告は別の箇条書きになる。隣の報告や別の登録にはまたがらない。
function humanStep(lines, index) {
  for (const direction of [1, -1]) {
    for (let distance = 0; distance <= 12; distance++) {
      const line = lines[index + direction * distance];
      if (line == null || (distance && (/^\s*(?:#{1,2}\s|---+\s*$)/.test(line) || (LEDGER.test(line) && REGISTERED.test(line))))) break;
      if (HUMAN.test(line)) return excerpt(line);
    }
  }
  return '';
}

// 年のない見出し（12/12 01:20 など）は直近の同月日として扱う。
function headingTime(line, now) {
  const match = line.match(/(?<!\d)(?:(\d{4})[-/年]|(?=\d{1,2}[/月]))(0?[1-9]|1[0-2])[-/月](0?[1-9]|[12]\d|3[01])日?(?!\d)(?:\s+(\d{1,2}):(\d{2})(?!\d))?/);
  if (!match) return null;
  const [, year, month, day, hour = 0, minute = 0] = match;
  const jst = new Date(now + 9 * 3600_000);
  const at = y => Date.UTC(y, month - 1, +day, hour - 9, +minute);
  const time = at(+(year ?? jst.getUTCFullYear()));
  return !year && time > now + 86400_000 ? at(jst.getUTCFullYear() - 1) : time;
}

export function extractClaims(pc, text, now = Date.now()) {
  const lines = text.split(/\r\n?|\n/);
  const claims = [];
  const headings = [];
  for (const [index, line] of lines.entries()) {
    const level = line.match(/^\s*(#{1,6})\s/)?.[1].length;
    if (level) {
      headings.length = Math.min(headings.length, level);
      headings[level] = headingTime(line, now) ?? headings.at(-1) ?? null;
    }
    if (!LEDGER.test(line) || !REGISTERED.test(line)) continue;
    for (const sentence of line.split('。')) {
      const registered = sentence.search(REGISTERED);
      if (registered < 0) continue;
      const before = sentence.slice(0, registered);
      let id;
      for (const [, token] of before.matchAll(/`\s*([a-z0-9][a-z0-9_-]*)\s*`/gi)) {
        if (token.includes('-') && !/^followup-ledger$/i.test(token) && sanitize(token) === token) id = token;
      }
      if (!id) continue;
      const date = sentence.match(/期限\s*[:：]?\s*(\d{4}-\d\d-\d\d \d\d:\d\d)/)?.[1]
        ?? sentence.match(/\d{4}-\d\d-\d\d \d\d:\d\d/)?.[0];
      claims.push({ id, pc, file: `summary-${pc}.md`, line: index + 1, body: excerpt(line),
        sectionTime: headings.at(-1) ?? null,
        due: date ? Date.parse(date.replace(' ', 'T') + ':00+09:00') : null, step: humanStep(lines, index) });
    }
  }
  return claims;
}

function addFlags(claim) {
  const { id, pc, due, file, line, body } = claim;
  return {
    id, upsert: true, kind: 'human', channel: 'manual', to: '金さん', 'owner-pc': pc,
    due: toIsoJst(due), 'requested-by': SOURCE, note: '自動補完',
    task: `${file}:${line} で登録済みと書かれたが正本に無かった: ${body}`,
    'done-when': '元の依頼の完了を実物または担当PCの報告で確認',
    'tema-check': '[TEMA-CHECK] 自動登録: 正本照合による補完・催促送信なし(channel=manual)・手間最小 [/TEMA-CHECK]',
  };
}

function notification(claim, now) {
  const { id, file, line, due, step } = claim;
  const ask = due < now && !!step;
  return { source: SOURCE, dedupeKey: `${SOURCE}:${id}`, kind: ask ? 'ask' : 'info',
    text: `${file}:${line} の追いかけ台帳 ${id} を正本に自動補完しました（期限 ${formatJst(due)}）。`
      + (ask ? `\n人にしかできない1点（期限超過）　${step}` : '') };
}

async function readIds({ config, sheets }) {
  const loaded = await loadStore({ storeMode: 'sheet', config, sheets, readOnly: true, loadHistory: false });
  if (loaded.mode !== 'sheet') throw new Error('台帳の正本を取得できないため照合を中止しました');
  return new Set(loaded.store.items.filter(row => row._sheetRow && !row._pendingSheet).map(row => normalize(row.id)));
}

export async function audit({ io, pcs, now = Date.now(), dryRun = true, config = loadConfig(), sheets,
  inbox = item => addItem(process.env.ORGIAST_HOME || os.homedir(), item, { localOnly: true, drain: false }) }) {
  const saved = await io.read(STATE);
  const state = { completed: {}, pending: {}, baseline: {}, ...JSON.parse(saved.text || '{}') };
  const initial = !state.initializedAt && [state.completed, state.pending, state.baseline].every(rows => !Object.keys(rows).length);
  const baselineIds = new Set();
  const save = () => io.write(STATE, JSON.stringify(state, null, 2) + '\n', 'application/json');
  const ledger = { config, sheets };
  let ids = await readIds(ledger);
  const missing = new Map(Object.entries(state.pending));
  for (const pc of pcs) {
    const summary = await io.read(`summary-${pc}.md`);
    for (const claim of extractClaims(pc, summary.text, now)) {
      const key = normalize(claim.id);
      if (ids.has(key) || Object.hasOwn(state.completed, key) || missing.has(key)) continue;
      const reported = claim.due ?? claim.sectionTime;
      if (Object.hasOwn(state.baseline, key) || (initial && reported != null && now - reported >= 72 * 3600_000)) {
        state.baseline[key] ??= toIsoJst(reported);
        baselineIds.add(key);
        continue;
      }
      claim.due ??= now + 24 * 3600_000;
      missing.set(key, claim);
    }
  }
  // 新規報告がゼロでも初回巡回を記録し、次回以降の追加分は期限に関係なく処理する。
  if (initial && !dryRun) {
    state.initializedAt = toIsoJst(now);
    await save();
  }
  const actions = [];
  const problems = [];
  for (const [key, claim] of missing) {
    const item = notification(claim, now);
    const { id, pc, file, line, due } = claim;
    const action = { id, pc, file, line, due: toIsoJst(due), kind: item.kind, add: !claim.verified && !ids.has(key) };
    if (dryRun) { actions.push(action); continue; }
    try {
      // 書込と通知の間で止まっても、次回は正本を再照合して未完の処理だけを行う。
      if (!Object.hasOwn(state.pending, key)) {
        state.pending[key] = claim;
        await save();
      }
      if (action.add) {
        const code = await cmdAdd(addFlags(claim), { ...ledger, now: new Date(now), onlyIfMissing: true, log() {} });
        if (code !== 0) throw new Error(`followup-ledger add exit ${code}`);
        ids = await readIds(ledger);
        if (!ids.has(key)) throw new Error('補完後の正本にIDがありません');
      }
      if (!claim.verified) {
        claim.verified = true;
        await save();
      }
      await inbox(item);
      state.completed[key] = toIsoJst(now);
      delete state.pending[key];
      await save();
      actions.push(action);
    } catch (error) {
      problems.push({ id, error: sanitize(error.message) });
    }
  }
  return { ok: !problems.length, dryRun, baseline: baselineIds.size, baselineIds: [...baselineIds], actions, problems };
}

export async function runCli(argv = process.argv.slice(2), injected = {}) {
  const { values } = parseArgs({ args: argv, options: {
    act: { type: 'boolean' }, 'dry-run': { type: 'boolean' }, json: { type: 'boolean' },
    'hub-only': { type: 'boolean' }, 'reports-dir': { type: 'string' }, pcs: { type: 'string' },
  } });
  const watch = JSON.parse(fs.readFileSync(new URL('../config/order-pickup-watch.json', import.meta.url), 'utf8'));
  const config = injected.config ?? loadConfig();
  const hubPc = watch.hubPc ?? '000';
  if (values['hub-only'] && !isSamePc(hubPc, injected.pc ?? currentPcName(), { pcMap: loadFleetPcMap(), pcAliases: config.pcAliases })) {
    return { ok: true, skipped: 'not-hub', baseline: 0, baselineIds: [], actions: [], problems: [] };
  }
  const dir = values['reports-dir'] || process.env.GB_REPORTS_DIR;
  if (dir && !fs.statSync(dir).isDirectory()) throw new Error('--reports-dir にフォルダを指定してください');
  const io = injected.io ?? (dir ? fixtureDeps(path.resolve(dir)) : await driveDeps(injected));
  return audit({ ...injected, io, config, pcs: values.pcs?.split(',') ?? watch.pcs, dryRun: !values.act || values['dry-run'] === true });
}

if (isEntry(import.meta.url)) {
  try {
    const result = await runCli();
    if (process.argv.includes('--json')) console.log(JSON.stringify(result));
    else {
      console.log(`台帳照合 ${result.skipped ?? (result.dryRun ? '予定' : '完了')} ${result.actions.length}件`);
      for (const action of result.actions) console.log(`${action.file}:${action.line} ${action.id} ${action.kind}`);
      for (const problem of result.problems) console.error(problem.id, problem.error);
    }
    if (!result.ok) process.exitCode = 2;
  } catch (error) {
    console.error(JSON.stringify({ ok: false, error: sanitize(error.message) }));
    process.exitCode = 1;
  }
}
