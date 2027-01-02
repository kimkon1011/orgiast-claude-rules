#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { isEntry } from './is-entry.mjs';
import { orderLines, hasOrderIdField, launchTimeFromId, placedAtFromId, readOrders, findUnreadable } from './lib/order-parse.mjs';
import { resolvePcNumber } from './lib/pc-number.mjs';
import { pickupEvidence } from './order-pickup-watch.mjs';
import { findOrderDriveFile, getOrderDriveToken } from './lib/drive-order-append.mjs';
import { driveApi } from './lib/drive-auth.mjs';
import { evaluateOwnerBasis, findOwnerChurn, targetPcOf } from './lib/owner-basis.mjs';

const LOG = 'order-format-guard-log.md';
const HOME = process.env.ORGIAST_HOME || os.homedir();
const hash = text => createHash('sha256').update(text).digest('hex');
const conflict = error => error.status === 412 || /^412\b/.test(error.message);
const heartbeat = pc => `order-format-guard-heartbeat-${pc}.json`;

const OWNER_REPORT = 'owner-basis-findings.md';

// 発行者がIDに少し先の時刻を付けることがあるため、未来側も同じ幅まで対象にする（2027-01-01 実測）。
export function findMissingIdHeadings(text, { now = Date.now(), maxAgeHours = 24, pickedIds = [] } = {}) {
  const rows = orderLines(text);
  const excluded = new Set(pickedIds);
  const targets = [];
  for (const { lineIndex, line: heading, previous, next, id, isHeading } of rows) {
    if (!isHeading || !id || excluded.has(id)) continue;
    const age = now - launchTimeFromId(id);
    if (maxAgeHours !== null && !(Math.abs(age) <= maxAgeHours * 3600000)) continue;
    const hasId = hasOrderIdField(heading, id) || hasOrderIdField(next, id);
    const separator = previous && previous.trim() !== '---';
    if (hasId && !separator) excluded.add(id);
    else targets.push({ lineIndex, id, heading });
  }
  return targets.filter(({ id }) => !excluded.has(id));
}

export function findUnparsableHeadings(text, { now = Date.now(), maxAgeHours = null } = {}) {
  const prefix = /^#{1,6}\s*(?:【[^】]*】\s*)?(?:指示|依頼)(?:ID)?\s*[:：]?\s*(20\d{4,7})-(?:(\d{4})(?!\d))?/;
  const result = [];
  const unreadable = new Set(findUnreadable(text).map(item => item.lineIndex));
  for (const [lineIndex, heading] of text.split(/\r?\n/).entries()) {
    const line = heading.trimStart();
    const match = unreadable.has(lineIndex) ? /(20\d{6})-(?:(\d{4})(?!\d))?/.exec(line) : prefix.exec(line);
    if (!match || (!unreadable.has(lineIndex) && /20\d{6}-[A-Za-z0-9._-]+/.test(line))) continue;
    // --check-file では桁不足も報告する。通知では時刻なしを当日0時（JST）として扱う。
    if (maxAgeHours !== null) {
      const date = match[1].slice(0, 8);
      const age = now - placedAtFromId(`${date}-${match[2] ?? '0000'}`);
      if (!(age >= 0 && age <= maxAgeHours * 3600000)) continue;
    }
    result.push({ lineIndex, heading });
  }
  return result;
}

export function insertIdLines(text, targets) {
  const byLine = new Map(targets.map(t => [t.lineIndex, t.id]));
  const rows = orderLines(text);
  const fallback = text.match(/\r?\n/)?.[0] ?? '\n';
  return text.split(/(?<=\n)/).map((line, index) => {
    if (!byLine.has(index)) return line;
    const id = byLine.get(index);
    const { previous, next, line: heading } = rows[index];
    const eol = line.match(/\r?\n$/)?.[0] ?? fallback;
    let prefix = '';
    if (previous && previous.trim() !== '---') {
      prefix = (rows[index - 1].line.trim() ? eol : '') + '---' + eol;
    }
    if (hasOrderIdField(heading, id) || hasOrderIdField(next, id)) return prefix + line;
    const added = '指示ID: ' + id;
    return prefix + (line.endsWith('\n') ? line + added + eol : line + eol + added);
  }).join('');
}

export function verifyOnlyInserted(before, after, ids) {
  // 再生成との一致だけでなく、元の各行と改行コードが順序どおり残ることも確認する。
  const original = before.split(/(?<=\n)/);
  let index = 0;
  for (const line of after.split(/(?<=\n)/)) {
    if (line === original[index] || (index === original.length - 1 && line.replace(/\r?\n$/, '') === original[index])) {
      index++;
    } else if (!/^(?:---|指示ID: [A-Za-z0-9._-]+)?(?:\r?\n)?$/.test(line)) return false;
  }
  if (index !== original.length || before.endsWith('\n') !== after.endsWith('\n')) return false;
  // 元の見出しと対象IDから許可された挿入を再構成し、改行も含め全文照合する。
  const targets = findMissingIdHeadings(before, { maxAgeHours: null })
    .filter(target => ids.includes(target.id));
  return targets.length === ids.length && targets.every((t, i) => t.id === ids[i])
    && insertIdLines(before, targets) === after;
}

export function statusStale(modifiedMs, now, staleMinutes) {
  return !Number.isFinite(modifiedMs) || now - modifiedMs > staleMinutes * 60000;
}

function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(temp, text);
  fs.renameSync(temp, file);
}

export function fixtureDeps(dir, injected = {}) {
  const file = name => path.join(dir, name);
  async function read(name) {
    if (!fs.existsSync(file(name))) return { missing: true, text: '', modifiedMs: null };
    const text = fs.readFileSync(file(name), 'utf8');
    const stamp = file(name.replace(/\.md$/, '') + '.modified');
    const modifiedMs = fs.existsSync(stamp) ? Date.parse(fs.readFileSync(stamp, 'utf8').trim()) : fs.statSync(file(name)).mtimeMs;
    return { text, modifiedMs, etag: hash(text), id: name };
  }
  return {
    read: injected.read ?? read,
    write: injected.write ?? (async (name, text, previous) => {
      if (previous?.etag && (await read(name)).etag !== previous.etag) throw new Error('412 conflict');
      writeAtomic(file(name), text);
    }),
    inbox: injected.inbox ?? (item => fs.appendFileSync(file('inbox-log.jsonl'), JSON.stringify(item) + '\n')),
    runPickupWatch: injected.runPickupWatch ?? (() => fs.appendFileSync(file('pickup-runs.log'), 'run\n')),
  };
}

class RevisionError extends Error {}

export async function driveDeps(injected = {}) {
  const token = await (injected.getOrderDriveToken ?? getOrderDriveToken)(injected);
  const api = injected.driveApi ?? driveApi;
  const find = name => (injected.findOrderDriveFile ?? findOrderDriveFile)({ name, token, deps: { driveApi: api } });
  const files = 'https://www.googleapis.com/drive/v3/files';
  const upload = 'https://www.googleapis.com/upload/drive/v3/files';
  async function metadata(id, fields) {
    return (await api(token, `${files}/${id}?fields=${fields}&supportsAllDrives=true`)).json();
  }
  async function verifyRevision(id, expected, written) {
    if (!written) throw new RevisionError('PATCH 応答に版IDがなく検証不能');
    const revisions = [];
    let pageToken;
    do {
      const page = pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '';
      const url = `${files}/${id}/revisions?fields=nextPageToken,revisions(id,modifiedTime)${page}`;
      const data = await (await api(token, url)).json();
      revisions.push(...(data.revisions ?? []));
      pageToken = data.nextPageToken;
    } while (pageToken);
    // 同時刻の版は一覧の順序を保つ。PATCH 後にさらに更新されていても自分の版を基準にする。
    revisions.sort((a, b) => Date.parse(a.modifiedTime) - Date.parse(b.modifiedTime));
    const index = revisions.findIndex(r => r.id === written);
    const prior = revisions[index - 1]?.id;
    if (!prior) throw new RevisionError(`書込版 ${written} の直前の版を確認できません（期待版 ${expected}）`);
    if (prior !== expected) {
      throw new RevisionError(`上書きの疑い 直前の版ID=${prior}（期待版 ${expected}、書込版 ${written}）`);
    }
  }
  return {
    async read(name, id) {
      const file = id ? { id } : await find(name);
      if (!file) return { missing: true, text: '', modifiedMs: null };
      for (let attempt = 0; attempt < 2; attempt++) {
        const meta = await metadata(file.id, 'headRevisionId,md5Checksum,modifiedTime');
        const res = await api(token, `${files}/${file.id}?alt=media&supportsAllDrives=true`);
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (createHash('md5').update(bytes).digest('hex') !== meta.md5Checksum) continue;
        // Response.text() は BOM を落とす。壊れた UTF-8 は置換せず更新を中止する。
        const text = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true }).decode(bytes);
        return { id: file.id, text, etag: meta.headRevisionId, modifiedMs: Date.parse(meta.modifiedTime) };
      }
      throw new Error(name + ' の MD5 不一致');
    },
    async write(name, text, previous) {
      const mimeType = name.endsWith('.json') ? 'application/json' : 'text/markdown';
      const file = previous ?? await find(name);
      if (file?.id) {
        const headers = { 'Content-Type': mimeType + '; charset=UTF-8' };
        if (previous && !previous.etag) throw new Error(name + ' の版IDがありません');
        const { headRevisionId } = await metadata(file.id, 'headRevisionId');
        if (previous && headRevisionId !== previous.etag) throw new Error('412 conflict');
        if (!headRevisionId) throw new Error(name + ' の版IDがありません');
        const url = `${upload}/${file.id}?uploadType=media&supportsAllDrives=true&fields=headRevisionId`;
        const response = await api(token, url, { method: 'PATCH', headers, body: text });
        await verifyRevision(file.id, headRevisionId, (await response.json()).headRevisionId);
        return;
      }
      const boundary = randomUUID();
      const meta = { name, mimeType, parents: ['1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi'] };
      const body = [`--${boundary}`, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(meta),
        `--${boundary}`, `Content-Type: ${mimeType}; charset=UTF-8`, '', text, `--${boundary}--`, ''].join('\r\n');
      return api(token, upload + '?uploadType=multipart&supportsAllDrives=true', {
        method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body,
      });
    },
    inbox: injected.inbox ?? (async item => {
      const { addItem } = await import('./kim-inbox.mjs');
      return addItem(HOME, item, { localOnly: true, drain: false });
    }),
    runPickupWatch: injected.runPickupWatch ?? (() => promisify(execFile)(process.execPath,
      [fileURLToPath(new URL('./order-pickup-watch.mjs', import.meta.url)), '--act'], { windowsHide: true, timeout: 240000 })),
  };
}

async function appendLog(io, lines) {
  for (let attempt = 1; ; attempt++) {
    const old = await io.read(LOG);
    const separator = old.text && !old.text.endsWith('\n') ? '\n' : '';
    try {
      return await io.write(LOG, old.text + separator + lines.join('\n') + '\n', old);
    } catch (error) {
      if (!conflict(error) || attempt >= 3) throw error;
    }
  }
}

async function writeOwnerReport(io, text) {
  for (let attempt = 1; ; attempt++) {
    const old = await io.read(OWNER_REPORT);
    try {
      return await io.write(OWNER_REPORT, text, old);
    } catch (error) {
      if (!conflict(error) || attempt >= 3) throw error;
    }
  }
}

function inspectOwners(pc, text, { now, maxAgeHours, rows, enforceFrom, orders, findings }) {
  // readOrders は見出しを正規化してから parseOrders で分割し、取消・催促を除外する。
  for (const { id, body } of readOrders(text)) {
    const placedAt = placedAtFromId(id);
    const age = now - placedAt;
    if (!(age >= 0 && age <= maxAgeHours * 3600000)) continue;
    const targetPc = targetPcOf(id, pc, body);
    const result = evaluateOwnerBasis({ id, enforceFrom, orderText: body, targetPc, rules: rows });
    if (result.skipped) continue;
    orders.push({ id, pc, placedAt, text: body });
    for (const finding of result.findings) findings.push({ id, pc: targetPc, ...finding });
  }
}

async function inspectOrder(pc, { io, now, config, dry, output, notify, invalidHeadings, inspectBasis }) {
  const name = `order-${pc}.md`;
  const order = await io.read(name);
  await inspectBasis(order.text);
  const window = { now, maxAgeHours: config.maxAgeHours };
  for (const { lineIndex, heading } of findUnparsableHeadings(order.text, window)) {
    invalidHeadings.push({ pc, lineIndex, heading });
  }
  const candidates = findMissingIdHeadings(order.text, window);
  if (!candidates.length) return;
  const [summary, latest, ack] = await Promise.all([
    io.read(`summary-${pc}.md`), io.read(`latest-order-poll-${pc}.md`), io.read(`order-pickup-ack-${pc}.json`),
  ]);
  const evidence = { summaryText: summary.text, latestText: latest.text, ack: ack.text ? JSON.parse(ack.text) : null };
  const targets = candidates.filter(({ id }) => !pickupEvidence({ id, ...evidence }));
  if (!targets.length) return;
  const rows = result => targets.map(t => `- ${new Date(now).toISOString()} PC=${pc} 行=${t.lineIndex + 1} ID=${t.id} ${result}`);
  if (dry) return output(rows('挿入予定').join('\n'));

  const after = insertIdLines(order.text, targets);
  const ids = targets.map(t => t.id);
  if (!verifyOnlyInserted(order.text, after, ids)) throw new Error(name + ' 挿入前検証失敗');
  if (!order.etag) {
    await appendLog(io, rows('ETagなし・更新中止'));
    throw new Error(name + ' の ETag がありません');
  }
  try {
    await io.write(name, after, order);
  } catch (error) {
    if (conflict(error)) return appendLog(io, rows('競合'));
    if (error instanceof RevisionError) {
      try {
        await notify('verify-' + pc, order.etag, `${error.message}（${name}） ${ids.join(', ')}`);
      } finally {
        await appendLog(io, rows(error.message));
      }
      throw error;
    }
    await appendLog(io, rows('書き込み失敗'));
    throw error;
  }
  let saved;
  try {
    saved = await io.read(name, order.id);
  } catch (error) {
    await appendLog(io, rows('読み戻し失敗'));
    throw error;
  }
  if (saved.text !== after || !verifyOnlyInserted(order.text, saved.text, ids)) {
    try {
      await notify('verify-' + pc, order.etag, `読み戻し不一致（${name}） ${ids.join(', ')}`);
    } finally {
      await appendLog(io, rows('読み戻し不一致'));
    }
    throw new Error(name + ' 読み戻し不一致');
  }
  await appendLog(io, rows('挿入済み'));
}

export async function runCli(argv = process.argv.slice(2), injected = {}) {
  const output = injected.stdout ?? console.log;
  const value = flag => {
    const i = argv.indexOf(flag);
    if (i < 0) return undefined;
    if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(flag + ' の値が必要です');
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--dry-run') continue;
    if (!['--list-file', '--check-file', '--fixture-dir', '--now', '--pc'].includes(flag)) throw new Error('不明な引数 ' + flag);
    value(flag);
    i++;
  }
  const list = value('--list-file');
  if (list) {
    const text = fs.readFileSync(list, 'utf8');
    const orders = readOrders(text);
    output(JSON.stringify({ ids: orders.map(o => o.id),
      legacyUnreadable: orders.filter(o => !o.legacyReadable).map(o => o.id),
      unreadable: findUnreadable(text) }));
    return 0;
  }
  const check = value('--check-file');
  if (check) {
    const text = fs.readFileSync(check, 'utf8');
    const missing = findMissingIdHeadings(text, { maxAgeHours: null });
    const invalid = findUnparsableHeadings(text);
    for (const t of missing) output(`${t.lineIndex + 1}行目 区切りまたは指示ID行なし ${t.heading}`);
    for (const t of invalid) output(`${t.lineIndex + 1}行目 解析不可 ${t.heading}`);
    return missing.length || invalid.length ? 2 : 0;
  }

  const pc = value('--pc') ?? resolvePcNumber();
  if (!/^\d{3}$/.test(pc)) throw new Error('自PC番号を --pc で指定してください');
  const config = { ...JSON.parse(fs.readFileSync(new URL('../config/order-format-guard.json', import.meta.url), 'utf8')), ...injected.config };
  const dir = value('--fixture-dir');
  const dry = argv.includes('--dry-run');
  const timestamp = value('--now');
  const now = timestamp ? Date.parse(timestamp) : Number(injected.now ?? Date.now());
  const at = new Date(now).toISOString();
  const io = dir ? fixtureDeps(dir, injected) : await driveDeps(injected);
  const stateFile = path.join(dir ?? path.join(HOME, '.claude', 'order-format-guard'), 'state.json');
  const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
  async function notify(key, stamp, text) {
    if (state[key] === stamp) return;
    if (dry) return output('通知予定 ' + text);
    await io.inbox({ kind: 'info', forceKind: true, source: 'order-format-guard', dedupeKey: `order-format-guard:${key}:${stamp}`, text });
    state[key] = stamp;
    writeAtomic(stateFile, JSON.stringify(state, null, 2) + '\n');
  }

  // 1ファイルの失敗で他PCの修正や見張りを止めない。
  // GWS proxy の制約エラー（403 operation_not_allowed / 413 response_too_large）は
  // 環境起因であり監視の継続を妨げないため exit code 1 にしない（2027-01-03）。
  let code = 0;
  const GWS_PROXY_REGEX = /channel gws: HTTP (?:403|413)\b/;
  async function attempt(label, run) {
    try { await run(); } catch (error) {
      if (GWS_PROXY_REGEX.test(error.message)) {
        (injected.stderr ?? console.error)(`${label}（GWS proxy 制約: ${error.message.split('channel gws:')[1]?.trim() ?? error.message}）`);
      } else {
        code = 1;
        (injected.stderr ?? console.error)(label, error.message);
      }
    }
  }
  if (!dry) await attempt('心拍', () => io.write(heartbeat(pc), JSON.stringify({ pc, at }) + '\n'));
  for (const peer of config.peers) {
    if (peer === pc) continue;
    await attempt(heartbeat(peer), async () => {
      const { text } = await io.read(heartbeat(peer));
      let last;
      try { last = JSON.parse(text).at; } catch { /* 空・破損は心拍なし */ }
      if (statusStale(Date.parse(last), now, config.peerStaleMinutes)) {
        await notify('peer-' + peer, last || 'missing', `guard 停止（${peer}） 最終心拍 ${last || 'なし'}`);
      } else if (!dry && state['peer-' + peer] === 'missing') {
        delete state['peer-' + peer];
        writeAtomic(stateFile, JSON.stringify(state, null, 2) + '\n');
      }
    });
  }
  const invalidHeadings = [];
  const orders = [];
  const findings = [];
  let ownerRules;
  await attempt('owner-rules.json', () => {
    const rules = JSON.parse(fs.readFileSync(new URL('../config/owner-rules.json', import.meta.url), 'utf8'));
    if (!rules.rows?.length || !Number.isFinite(Date.parse(rules.enforceFrom))) throw new Error('規則表または適用開始日時が不正です');
    ownerRules = rules;
  });
  for (const target of config.pcs) {
    const inspectBasis = text => ownerRules && attempt('担当の根拠 ' + target, () =>
      inspectOwners(target, text, { now, maxAgeHours: config.maxAgeHours, ...ownerRules, orders, findings }));
    await attempt(target, () => inspectOrder(target, { io, now, config, dry, output, notify, invalidHeadings, inspectBasis }));
  }
  if (invalidHeadings.length) {
    // 行の移動やPCの走査順で同じ集合を再通知しない。
    const keys = new Set(invalidHeadings.map(({ pc, heading }) => pc + ':' + heading));
    const key = 'headings-' + hash(JSON.stringify([...keys].sort()));
    const rows = invalidHeadings.map(({ pc, lineIndex, heading }) => `PC=${pc} ${lineIndex + 1}行目 ${heading}`);
    await attempt('解析不能通知', () => notify(key, 'invalid', ['指示見出しを解析できません', ...rows].join('\n')));
  }

  if (ownerRules) {
    await attempt('担当の付け替え', () => {
      findings.push(...findOwnerChurn(orders, { now, windowHours: config.maxAgeHours }));
    });
    await attempt(OWNER_REPORT, () => {
      const lines = findings.map(f => `${at} PC=${f.pc} ID=${f.id} ${f.code} ${f.message}`);
      const report = lines.length ? lines.join('\n') : `該当なし（照合 ${orders.length} 件）`;
      return dry ? output(report) : writeOwnerReport(io, report + '\n');
    });
    for (const f of findings) {
      if (f.code !== 'OWNER_CHURN' || f.severity !== 'stop') continue;
      await attempt('担当の付け替え通知', () => notify('owner-churn-' + hash(f.topic), f.id, `${f.id} ${f.message}`));
    }
  }
  await attempt('order-pickup-status.md', async () => {
    const { modifiedMs } = await io.read('order-pickup-status.md');
    if (!statusStale(modifiedMs, now, config.statusStaleMinutes)) return;
    const stamp = Number.isFinite(modifiedMs) ? new Date(modifiedMs).toISOString() : 'なし';
    await attempt('停止通知', () => notify('pickup', stamp, `見張り停止（order-pickup-watch） 最終更新 ${stamp}`));
    if (dry) output('order-pickup-watch 代行予定');
    else await io.runPickupWatch();
  });
  return code;
}

if (isEntry(import.meta.url)) {
  try { process.exitCode = await runCli(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
