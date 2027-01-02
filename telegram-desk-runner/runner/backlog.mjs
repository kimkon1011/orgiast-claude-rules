import { homedir } from 'node:os';
import { withoutDeskKeys } from './engine.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { rm, writeFile, access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { digest, sensitive, prefix } from '../src/text.js';

const rootDir = resolve(import.meta.dirname, '../.desk-runner');
const home = process.env.ORGIAST_HOME || homedir();
const interval = 600_000;
export const exclusions = [
  ['APIエラー', /依頼名\s*:\s*API\s*エラー/i],
  ['途中停止', /依頼名\s*:\s*途中で止まった/],
  ['再開待ち', /【再開の判断待ち】/],
  ['headless', /headless:claude/i],
  ['PR停滞', /\[stuck-pr:/i],
  ['台帳通知', /followup-ledger\s*エスカレーション/i],
  ['監視', /秘書アプリの監視/],
  ['停止', /が(?:停止し|止まっ)ています/],
  ['Discord', /\[Discord\s*判断待ち/i],
  ['停滞作業', /kimの判断が必要な停滞作業/i],
  ['夜間', /夜間(?:ジョブ|バッチ)/],
  ['朝', /朝バッチ/],
  ['毎日のお知らせ', /^毎日のお知らせ/],
  ['fleet', /fleet\s*追跡/i],
  ['定期報告', /(?:週次|毎日|日次|週間|毎週).{0,12}(?:報告|レポート)|日報|週報/],
  ['不具合', /【\[不具合\]/],
  ['参照のみ', /上の(?:質問|[\d一二三四五六七八九十]+(?:点|件|つ)|全文|判断|どちら|内容|選択肢|問い|回答)/],
];

function substance(text) {
  return text.split('\n').slice(1).map(line => line.trim())
    .filter(line => line && !/^(?:[(（](?:元の約束|次の手)|(?:原因|対処|自動起票)[:：])/.test(line))
    .join('\n');
}

function missingItems(text, normalized, rangeEnd) {
  const count = normalized.match(/次の([\d一二三四五六七八九十]+)(?:件|枚|点|つ)/)?.[1] ?? rangeEnd;
  if (!count) return false;
  const digits = count.replace(/[一二三四五六七八九]/g, c => '一二三四五六七八九'.indexOf(c) + 1);
  const [tens, ones] = digits.split('十');
  const expected = ones == null ? Number(digits) : Number(tens || 1) * 10 + Number(ones);
  // 丸数字は NFKC で普通の数字になるので元の行で数える。
  const items = text.split('\n').filter(line =>
    /^(?:・|[-－](?![-－])|[0-9０-９]+[.．]|[（(][0-9０-９]+[)）]|[①-⑳])\s*\S/.test(line.trim().replace(/^\*\*/, '')));
  return items.length < expected;
}

function deadline(text, created) {
  const base = new Date(created + 9 * 3600_000);
  let due = Infinity;
  for (const m of text.matchAll(/(?:(\d{4})\/)?(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{1,2})\s*まで/g)) {
    const [, year, month, day, hour, minute] = m.map(Number);
    const delta = month - base.getUTCMonth() - 1;
    const y = year || base.getUTCFullYear() + (delta < -6 ? 1 : delta > 6 ? -1 : 0);
    const date = new Date(Date.UTC(y, month - 1, day, hour, minute));
    if (date.getUTCMonth() === month - 1 && date.getUTCDate() === day && hour < 24 && minute < 60)
      due = Math.min(due, date.getTime() - 9 * 3600_000);
  }
  return due;
}

export function promotedReport(row) {
  return row.kind === 'ask' && row.kindPromotedFrom === 'info'
    && !/はい[\/・]いいえ|(?:よいですか|よいか|よろしいですか|許可してください)[。?\s]*$/m.test(row.text.normalize('NFKC'));
}

export function selectAsks(rows, now = Date.now(), displayed = new Set()) {
  const excluded = {}, unique = new Map();
  const skip = reason => { excluded[reason] = (excluded[reason] ?? 0) + 1; };
  for (const row of rows) {
    const { kind, status, createdAt, id, text, kindPromotedFrom } = row;
    if (kind !== 'ask' || status !== 'open') { skip('対象外'); continue; }
    if (promotedReport(row)) { skip('報告'); continue; }
    const created = Date.parse(createdAt);
    if (!(created <= now && now - created <= 48 * 3600_000)) { skip('期間外'); continue; }
    const normalized = text.normalize('NFKC');
    const reason = exclusions.find(([, re]) => re.test(normalized));
    if (reason) { skip(reason[0]); continue; }
    const first = normalized.split('\n', 1)[0];
    const rangeEnd = first.match(/(?<![\w./-])1\s*[〜~-]\s*(\d+)(?![\w./-]|月|日|時|年)/)?.[1];
    // 「承認済み 0件」のような集計は回答対象を指していない。
    const reference = rangeEnd || /受信箱|kim-inbox|カード|[1-9一二三四五六七八九十][\d一二三四五六七八九十]*(?:件|枚|点|つ)/i.test(first);
    if ((reference && !substance(text))
        || /(?:全文|本文|中身|詳細|送信文).{0,20}(?:受信箱|kim-inbox|カード|別紙|別のカード)に(?:あります|ある|載せ)/i.test(normalized)
        || missingItems(text, normalized, rangeEnd)) { skip('参照のみ'); continue; }
    if (kindPromotedFrom !== 'info' && !/よい(?:です)?か|はい[\/・]いいえ|許可して|承認/.test(normalized)) { skip('問いなし'); continue; }
    const due = deadline(normalized, created);
    if (due < now) { skip('期限切れ'); continue; }
    if (sensitive(text)) { skip('認証情報'); continue; }
    const key = Array.from(text.replace(/[\p{Nd}\s]/gu, '')).slice(0, 80).join('');
    const prev = unique.get(key);
    if (prev) {
      skip('重複');
      if (prev.created >= created) continue;
    }
    // Telegram は CR を取り除いて送る。CR を含む文は先に整える（revision は元の文のまま）。
    const card = text.includes('\r') ? text.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim() : text;
    unique.set(key, { askId:id, text:card, revision:digest(text), due, created });
  }
  const all = [...unique.values()].sort((a,b) => a.due - b.due || b.created - a.created || a.askId.localeCompare(b.askId));
  const asks = all.slice(0, 10).map(({ askId, text, revision }) => ({ askId, text, revision }));
  // 順位が下がった表示中の質問だけ、本文だけの変更を窓口で検出できるようにする。
  const overflow = all.slice(10).map(({ askId, revision, text }) =>
    displayed.has(askId) ? { askId, revision, text } : { askId, revision });
  return { asks, overflow, waiting:overflow.length, excluded };
}

// --list は Gmail の検索と台帳更新を伴うため、読み取り専用の listItems を子プロセスで実行する。
export function inboxCli(base = home, script = join(base, '.claude/nightly-repo/tools/kim-inbox.mjs')) {
  function validId(id) {
    if (!/^ki-\d{14}-[a-f0-9]{4}$/.test(id)) throw Error();
    return id;
  }
  const run = async args => {
    const { stdout } = await promisify(execFile)(process.execPath, args, {
      timeout:args[0] === '--input-type=module' ? 540_000 : 120_000, maxBuffer:128 * 1024 * 1024, windowsHide:true,
      env:{ ...withoutDeskKeys(), ORGIAST_HOME:base },
    });
    return stdout;
  };
  return {
    async list() {
      await access(join(base, '.claude/kim-inbox'));
      const code = 'import { listItems } from ' + JSON.stringify(pathToFileURL(script).href)
        + ';console.log(JSON.stringify(listItems(process.env.ORGIAST_HOME,{status:"open"})))';
      return JSON.parse(await run(['--input-type=module', '-e', code]));
    },
    show: async id => JSON.parse(await run([script, '--show', validId(id), '--json'])),
    answer: (id, file) => run([script, '--answer', validId(id), '--body-file', file]),
  };
}

export function counts(plan, ids = []) {
  const selected = plan.asks.length + plan.waiting;
  const visible = new Set(ids);
  const waiting = [...plan.asks, ...plan.overflow].filter(i => !visible.has(i.askId)).length;
  return { selected, displayed:ids.length, waiting, ok:selected === ids.length + waiting && ids.length <= 10 };
}

export function openBacklog(root, { call, cli, now = Date.now, log = console.log, signal, bridge,
  pc = process.env.RUNNER_PC || process.env.FOLLOWUP_PC || '000' }) {
  const db = new DatabaseSync(join(root, 'backlog.sqlite'));
  db.exec(`CREATE TABLE IF NOT EXISTS snapshot (id INTEGER PRIMARY KEY, hash TEXT, cards TEXT);
    CREATE TABLE IF NOT EXISTS answers (id TEXT PRIMARY KEY, answer TEXT, at TEXT, revision TEXT,
      attempts INTEGER DEFAULT 0, retry INTEGER DEFAULT 0, wrote INTEGER DEFAULT 0)`);
  const snapshot = () => db.prepare('SELECT * FROM snapshot WHERE id=1').get();
  const cards = () => JSON.parse(snapshot()?.cards ?? '[]');
  const api = (op, data) => {
    const timeout = AbortSignal.timeout(25_000);
    return call(op, data, signal ? AbortSignal.any([signal, timeout]) : timeout);
  };
  let nextSync = 0, nextFetch = 0, collecting, draining, syncing;
  async function sync() {
    const rows = await cli.list();
    const { excluded, ...plan } = selectAsks(rows, now(), new Set(cards().map(i => i.askId)));
    log(excluded);
    const hash = digest('numbered-parts-body:' + JSON.stringify(plan));
    try {
      if (snapshot()?.hash !== hash) await publish(plan,hash);
    } finally {
      if (bridge) {
        // 同期失敗時は前回のカードがまだ開いている。
        const visible = new Set(cards().map(i => i.askId));
        await bridge(rows.filter(r => !visible.has(r.id))).catch(() => log({ 連絡再試行:1 }));
      }
    }
  }
  async function publish(plan,hash) {
    const ids = await api('syncAsks', plan);
    if (!counts(plan, ids).ok) throw Error();
    const published = [...plan.asks, ...plan.overflow].filter(i => ids.includes(i.askId))
      .map(({ askId, revision }) => ({ askId, revision }));
    db.prepare('INSERT OR REPLACE INTO snapshot VALUES (1,?,?)').run(hash, JSON.stringify(published));
  }
  async function collect() {
    const rows = await api('askAnswers', { includeRevision:true });
    const published = cards();
    for (const { askId, answer, answeredAt, revision } of rows) {
      if (!/^[\w-]+$/.test(askId) || !answer?.trim() || sensitive(answer) || answer.length > 4000) continue;
      const expected = revision ?? published.find(i => i.askId === askId)?.revision;
      db.prepare('INSERT OR IGNORE INTO answers(id,answer,at,revision) VALUES (?,?,?,?)')
        .run(askId, answer, answeredAt, expected ?? null);
    }
  }
  async function deliver(row) {
    const { id, answer } = row;
    let item = await cli.show(id);
    const confirmed = () => item.id === id && item.status === 'answered' && item.answer === answer;
    if (!row.wrote && !confirmed()) {
      if (item.id !== id || item.kind !== 'ask' || item.status !== 'open'
          || (row.revision && digest(item.text) !== row.revision)) throw Error();
      const file = join(root, randomUUID() + '.txt');
      try {
        await writeFile(file, answer, { encoding:'utf8', mode:0o600, flag:'wx' });
        await cli.answer(id, file);
        db.prepare('UPDATE answers SET wrote=1 WHERE id=?').run(id);
      } finally { await rm(file, { force:true }); }
      item = await cli.show(id);
    }
    if (!confirmed()) throw Error();
    const ack = { askId:id, answeredAt:row.at };
    if (!existsSync(join(root, 'ask-followup.off'))) {
      const field = (value, limit) => typeof value === 'string' && !sensitive(value)
        ? Array.from(value).slice(0, limit).join('') : '';
      ack.followup = { pc, source:field(item.source, 200), question:field(item.text, 3000),
        sessionId:typeof item.sessionId === 'string' && /^[\w-]{1,64}$/.test(item.sessionId) ? item.sessionId : '' };
    }
    const accepted = await api('ackAskAnswer', ack).catch(error => {
      if (!ack.followup || error.status !== 400) throw error;
      return api('ackAskAnswer', { askId:id, answeredAt:row.at });
    });
    if (!accepted) throw Error();
    db.prepare('DELETE FROM answers WHERE id=?').run(id);
    nextSync = 0;
  }
  async function drain() {
    for (const row of db.prepare('SELECT * FROM answers WHERE retry<=?').all(now())) {
      if (signal?.aborted) return;
      try { await deliver(row); }
      catch {
        const delay = Math.min(3600_000, 10_000 * 2 ** row.attempts);
        db.prepare('UPDATE answers SET attempts=attempts+1,retry=? WHERE id=?').run(now()+delay, row.id);
        log({ 回答再試行:1 });
      }
    }
  }
  function tick(changed = false) {
    if (signal?.aborted) return;
    if (changed) nextFetch = 0;
    if (!collecting && now() >= nextFetch) {
      nextFetch = now() + 1800_000;
      collecting = collect().catch(() => { nextFetch = 0; log({ 回収失敗:1 }); })
        .finally(() => { collecting = null; });
    }
    draining ??= Promise.resolve(collecting).then(drain).catch(() => log({ 回答待ち:1 }))
      .finally(() => { draining = null; });
    if (!syncing && now() >= nextSync) {
      nextSync = now() + interval;
      syncing = draining.then(sync).catch(() => log({ 同期失敗:1 })).finally(() => { syncing = null; });
    }
    return Promise.all([collecting, draining, syncing]);
  }
  return { tick, async close() { await Promise.allSettled([collecting, draining, syncing]); db.close(); } };
}

function lastIds() {
  const file = join(rootDir, 'backlog.sqlite');
  if (!existsSync(file)) return [];
  const db = new DatabaseSync(file, { readOnly:true });
  try {
    return JSON.parse(db.prepare('SELECT cards FROM snapshot WHERE id=1').get()?.cards ?? '[]').map(i => i.askId);
  } finally { db.close(); }
}

if (import.meta.main) {
  try {
    const mode = process.argv[2];
    if (!['--count', '--dry'].includes(mode)) throw Error();
    const plan = selectAsks(await inboxCli().list());
    if (mode === '--dry') {
      console.log(JSON.stringify(plan.excluded));
      for (const item of plan.asks) console.log(item.askId, prefix(item.text.replace(/\s+/g,' '), 80));
    } else {
      const result = counts(plan, lastIds());
      console.log('選別後', result.selected, '表示中（最終同期）', result.displayed, '順番待ち', result.waiting);
      if (!result.ok) process.exitCode = 1;
    }
  } catch { console.error('未決の読み取りに失敗しました'); process.exitCode = 1; }
}
