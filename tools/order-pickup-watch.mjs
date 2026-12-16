#!/usr/bin/env node
// 指示が担当PCに拾われたかを指示ID単位で監視し、未着手ならその場で出口を実行する。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { headingOrderId } from './order-poll-standard.mjs';
import { isEntry } from './is-entry.mjs';
import { getOrderDriveToken, findOrderDriveFile, appendDriveOrder } from './lib/drive-order-append.mjs';
import { driveApi } from './lib/drive-auth.mjs';
import { safeOrderId } from './order-pickup-ack.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FOLDER_ID = '1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi';
const FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const MINUTE = 60_000;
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
  const lines = text.split(/\r\n|\r|\n/);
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
      entries.set(current.id, {
        id: current.id,
        heading,
        body,
        kind: NOTICE_WORDS.some(word => heading.includes(word)) ? 'notice' : 'task',
        placedAt,
        deadline: deadlineFromText(body, placedAt),
      });
    }
    current = null;
  };
  for (const line of lines) {
    // 標準パーサーを唯一のID判定器にしつつ、通知語が見出しの先頭に付く旧書式も
    // 通知語だけ除いて同じ判定器へ通す。
    const id = headingOrderId(line) ?? headingOrderId(line.replace(/^(\s*#{1,6}\s+)(追記|補足|復元)\s+/, '$1'));
    const isHeading = /^\s*#{1,6}\s/.test(line);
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

export function classifyEntry(entry, { now, picked, heartbeatFresh: fresh, skippedPast = null, ackDeployed = false, resolved, actions = [], config }) {
  if (entry.kind === 'notice') return { state: 'notice', exit: 'done', actionPlan: null, reason: '追跡対象外の連絡' };
  if (resolved) return { state: 'resolved', exit: 'done', actionPlan: null, reason: `解消記録あり: ${resolved.evidence}` };
  if (picked) return { state: 'picked', exit: 'done', actionPlan: null, reason: `${picked} に指示IDあり` };
  const pickupMinutes = config.pickupMinutes ?? 30;
  let threshold = pickupMinutes;
  if (entry.deadline !== null && entry.placedAt !== null) threshold = Math.max(10, Math.min(pickupMinutes, (entry.deadline - entry.placedAt) / MINUTE / 4));
  if (entry.placedAt === null || now - entry.placedAt < threshold * MINUTE) {
    return { state: 'waiting', exit: 'none', actionPlan: null, reason: `配置後${Math.max(0, Math.floor((now - entry.placedAt) / MINUTE))}分（しきい値${threshold}分）` };
  }
  const overdue = entry.deadline !== null && now > entry.deadline;
  const state = overdue ? 'unpicked-overdue' : 'unpicked';
  const reissue = actions.find(action => action.type === 'reissue-canonical');
  const reassign = actions.find(action => action.type === 'reassign');
  const takeover = actions.find(action => action.type === 'takeover-request');
  const reason = overdue ? '期限超過かつ未着手' : 'しきい値超過かつ未着手';
  if (overdue || (entry.deadline !== null && entry.deadline - now < (config.takeoverMinutes ?? 120) * MINUTE)) {
    return { state, exit: 'escalation', actionPlan: { type: 'takeover-request', to: 'fuwa' }, reason };
  }
  if (!reissue && fresh && skippedPast) {
    return { state, exit: 'action', actionPlan: { type: 'reissue-canonical', pc: entry.pc }, reason: `読み飛ばし（後の指示 ${skippedPast.id} は拾われている）` };
  }
  const reissueExpired = reissue && now - Date.parse(reissue.at) >= pickupMinutes * MINUTE;
  if (!reassign && (!fresh || reissueExpired)) {
    const pc = config.fallback?.[entry.pc];
    return pc
      ? { state, exit: 'action', actionPlan: { type: 'reassign', pc }, reason: !fresh ? '心拍が古い' : '再発行も未着手' }
      : { state, exit: 'escalation', actionPlan: { type: 'takeover-request', to: 'fuwa' }, reason: '振り替え先なし' };
  }
  if (!skippedPast && fresh && !reissue && !reassign) {
    const backlogExpired = entry.placedAt !== null && now - entry.placedAt >= (config.backlogMinutes ?? 180) * MINUTE;
    if (backlogExpired && ackDeployed) {
      const pc = config.fallback?.[entry.pc];
      return pc
        ? { state: 'backlog', exit: 'action', actionPlan: { type: 'reassign', pc }, reason: `順番待ちが${config.backlogMinutes ?? 180}分を超過` }
        : { state: 'backlog', exit: 'escalation', actionPlan: { type: 'takeover-request', to: 'fuwa' }, reason: '振り替え先なし' };
    }
    return { state: 'backlog', exit: 'action', actionPlan: { type: 'wait-backlog' }, reason: `順番待ち（${entry.pc} は前の指示を処理中）` };
  }
  const last = reassign || reissue || takeover;
  return { state, exit: takeover ? 'escalation' : 'action', actionPlan: takeover ? { type: 'takeover-request', to: 'fuwa' } : { type: 'wait-after-action', since: last?.at }, reason: '実行後の待機時間内' };
}

export function buildReissueBlock({ entry, newId, pc, reason, jst = new Date(), reassign = false }) {
  const reassignment = reassign ? `担当 ${entry.pc} のポーラー停止のため ${pc} で代行。` : '';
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
  lines.push('', `picked: ${rows.filter(row => row.state === 'picked').length}件 / notice: ${rows.filter(row => row.state === 'notice').length}件`, '');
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

export function fixtureDeps(dir, injected = {}) {
  return {
    async read(name) { try { return { text: fs.readFileSync(path.join(dir, name), 'utf8'), modifiedMs: Date.parse(fs.readFileSync(path.join(dir, `${name.replace(/\.md$/, '')}.modified`), 'utf8').trim()) }; } catch { try { return { text: fs.readFileSync(path.join(dir, name), 'utf8'), modifiedMs: null }; } catch { return { text: '', modifiedMs: null, missing: true }; } } },
    async write(name, text) {
      if (injected.write) return injected.write(name, text);
      writeAtomic(path.join(dir, name), text); return name;
    },
    async append(pc, block) {
      if (injected.append) return injected.append(pc, block);
      const file = path.join(dir, `order-${pc}.md`);
      const orderId = block.match(/^指示ID\s*[:：]\s*([A-Za-z0-9._-]+)/m)?.[1];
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
    async read(name) { const file = await (injected.findOrderDriveFile ?? findOrderDriveFile)({ name, token, deps: { driveApi: api } }); if (!file) return { text: '', modifiedMs: null, missing: true }; return { text: await (await api(token, `${FILES_URL}/${file.id}?alt=media&supportsAllDrives=true`)).text(), modifiedMs: Date.parse(file.modifiedTime) }; },
    async write(name, text) {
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
      if (file) { await api(token, `${UPLOAD_URL}/${file.id}?uploadType=media&supportsAllDrives=true`, { method: 'PATCH', headers: { 'Content-Type': 'text/markdown; charset=UTF-8' }, body: text }); return file.id; }
      const boundary = `order-pickup-${Date.now()}`;
      const res = await api(token, `${UPLOAD_URL}?uploadType=multipart&supportsAllDrives=true&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary="${boundary}"` }, body: `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: leafName, parents: [parentId], mimeType: 'text/markdown' })}\r\n--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n${text}\r\n--${boundary}--\r\n` }); return (await res.json()).id;
    },
    async append(pc, block) { return (injected.appendDriveOrder ?? appendDriveOrder)({ pc, block, deps: injected }); },
  };
}

function nextId(entry, pc, actions, reassign) {
  const n = actions.filter(a => a.type === (reassign ? 'reassign' : 'reissue-canonical')).length + 1;
  return reassign ? `${entry.id}-to${pc}-r${n}` : `${entry.id}-r${n}`;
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
  state.actions ??= {}; state.resolved ??= {};
  if (args.resolve) {
    if (!args.by || !args.evidence) throw new Error('--resolve には --by と --evidence が必要です');
    state.resolved[args.resolve] = { by: args.by, evidence: args.evidence, at: new Date(now).toISOString() };
    if (args.act) await io.write(stateName, JSON.stringify(state, null, 2) + '\n');
    return { ok: true, pcs, counts: { resolved: 1 }, actions: [], problems: [] };
  }
  const rows = [];
  const executed = [];
  const actionProblems = [];
  const undeployedPcs = [];
  let actionCount = 0;
  let takeoverCount = 0;
  const reassignCounts = new Map();
  for (const pc of pcs) {
    const [order, summary, latest, ackRead] = await Promise.all([io.read(`order-${pc}.md`), io.read(`summary-${pc}.md`), io.read(`latest-order-poll-${pc}.md`), io.read(`order-pickup-ack-${pc}.json`)]);
    let ack = null;
    try { if (ackRead.text) ack = JSON.parse(ackRead.text); } catch {}
    const ackDeployed = ack !== null;
    if (!ackDeployed) undeployedPcs.push(pc);
    // 再発行ID自体は元IDの action 履歴で追跡する。監視対象へ再投入すると
    // 「-r1-r1」を作る自己増殖になるため、元の指示だけを分類する。
    const entries = parseOrderEntries(order.text)
      .filter(entry => !/(?:-to\d{3})?-r\d+$/.test(entry.id))
      .map(entry => ({ ...entry, pc }));
    const fresh = heartbeatFresh(latest.modifiedMs, now, config.staleMinutes);
    const evidenceById = new Map(entries.map(entry => [entry.id, pickedEvidence({ id: entry.id, summaryText: summary.text, latestText: latest.text, ack })]));
    const orderedEntries = [...entries].sort((a, b) => (a.deadline ?? Infinity) - (b.deadline ?? Infinity) || (a.placedAt ?? Infinity) - (b.placedAt ?? Infinity));
    for (const entry of orderedEntries) {
      if (entry.placedAt === null || now - entry.placedAt > config.lookbackHours * 60 * MINUTE) continue;
      const history = state.actions[entry.id] ?? [];
      const picked = evidenceById.get(entry.id)
        ?? history.map(action => action.newId).filter(Boolean).map(id => pickedEvidence({ id, summaryText: summary.text, latestText: latest.text, ack })).find(Boolean)
        ?? null;
      const skippedPast = entries.filter(other => other.placedAt > entry.placedAt && evidenceById.get(other.id)).sort((a, b) => a.placedAt - b.placedAt)[0] ?? null;
      const classification = classifyEntry(entry, { now, picked, heartbeatFresh: fresh, skippedPast, ackDeployed, resolved: state.resolved[entry.id], actions: history, config });
      const row = { ...entry, ...classification, artifact: history.at(-1)?.orderId ?? history.at(-1)?.newId ?? (history.some(a => a.type === 'takeover-request') ? `takeover:${entry.id}` : '-') };
      if (args.act && classification.actionPlan && !['wait-after-action', 'wait-backlog'].includes(classification.actionPlan.type)) {
        const type = classification.actionPlan.type;
        if (!history.some(action => action.type === type)) {
          const targetCount = reassignCounts.get(classification.actionPlan.pc) ?? 0;
          const capped = actionCount >= (config.maxActionsPerRun ?? 6)
            || (type === 'takeover-request' && takeoverCount >= (config.maxTakeoverPerRun ?? 3))
            || (type === 'reassign' && targetCount >= (config.maxReassignPerTargetPerRun ?? 2));
          if (capped) {
            row.reason = `${row.reason}; 上限のため次回`;
            row.actionPlan = { type: 'wait-limit' };
            rows.push(row);
            continue;
          }
          try {
            let record = { type, pc: classification.actionPlan.pc ?? pc, at: new Date(now).toISOString() };
            if (type === 'reissue-canonical' || type === 'reassign') {
              const targetPc = classification.actionPlan.pc;
              const newId = nextId(entry, targetPc, history, type === 'reassign');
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
  }
  const problems = [...actionProblems, ...(args.lintReport ? lintChaseReport(fs.readFileSync(args.lintReport, 'utf8'), { statusRows: rows }) : [])];
  if (args.act) {
    await io.write(stateName, JSON.stringify(state, null, 2) + '\n');
    await io.write('order-pickup-status.md', renderStatus(rows, { now, undeployedPcs }));
  }
  const counts = Object.fromEntries(['picked', 'resolved', 'notice', 'waiting', 'backlog', 'unpicked', 'unpicked-overdue'].map(key => [key, rows.filter(row => row.state === key).length]));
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
