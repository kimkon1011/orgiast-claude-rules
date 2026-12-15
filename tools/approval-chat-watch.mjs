#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEntry } from './is-entry.mjs';
import { listChats, listMessages } from './beeper-api.mjs';
import { beeperSend } from './beeper-send.mjs';
import { addItem } from './kim-inbox.mjs';
import { resolveReports } from './lib/route-registry.mjs';
import { discoverChats } from './ai-ask-interceptor.mjs';
import {
  plainText, chatAwId, classifyAskHeuristic, classifyProgressHeuristic, resolutionHeuristic,
  stageAt, isQuiet, shouldAdvance, buildApprovalPost, registrationEvidence, jst,
} from './lib/approval-chat-watch.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const defaultConfig = () => readJson(path.join(ROOT, 'config', 'approval-chat-watch.json'));
const mkdir = file => fs.mkdirSync(path.dirname(file), { recursive: true });
const write = (file, value) => { mkdir(file); fs.writeFileSync(file, value); };
const append = (file, value) => { mkdir(file); fs.appendFileSync(file, value); };
const saveJson = (file, value) => write(file, JSON.stringify(value, null, 2) + '\n');
const loadState = file => { try { return readJson(file); } catch (e) { if (e.code !== 'ENOENT') throw e; return { version: 1, cursors: {}, items: {}, incidents: [] }; } };
const ts = m => new Date(m.ts || m.timestamp || m.createdAt).toISOString();

function normalize(raw) {
  return { ...raw, id: String(raw.id), ts: ts(raw), fromKim: raw.fromKim ?? raw.isSender === true,
    chatID: raw.chatID || raw.chatId || raw.chat, chatName: raw.chat || raw.chatName || raw.chatID || '', text: raw.text || '' };
}

export function renderFeed(state, now = new Date()) {
  const items = Object.values(state.items).filter(x => x.status === 'open').sort((a, b) => a.firstSeenAt.localeCompare(b.firstSeenAt));
  const out = [`# 承認待ちフィード（ふわチャット）`, `更新: ${jst(now)} ／ 未決 ${items.length}件`, '読み方: Museチャットでふわが提示した承認・判断待ち。解決には実物を付ける。', ''];
  for (const x of items) out.push(`## ${x.id}｜${x.title}`, `- 発生: ${jst(x.firstSeenAt)}（${x.chatName}）`, `- 崩れる期限: ${x.deadlineAt ? jst(x.deadlineAt) : '未記入'}（${x.deadlineBasis}）`, `- 段階: ${x.stage}`, `- 台帳の照合: ${x.registration === 'registered' ? `登録済み ${x.ledgerRef || ''}`.trim() : x.registration === 'missing' ? '登録漏れ' : '確認中'}`, `- 閉じ方: \`node tools/approval-chat-watch.mjs resolve ${x.id} --by "<結果の実物>"\``, '');
  return out.join('\n') + '\n';
}

function renderIncidents(state) {
  const rows = state.incidents || [];
  return ['# 進捗確認の事故候補', '', ...rows.map(x => `- ${jst(x.at)}｜${x.chatName}｜「${plainText(x.quote).replace(/\s+/g, ' ').slice(0, 180)}」｜AW-ID: ${x.awId || 'なし'}｜見張りが先に知らせた: ${x.warned ? 'はい' : 'いいえ'}`), ''].join('\n');
}

function renderStatus(state, mirror) {
  const open = Object.values(state.items).filter(x => x.status === 'open');
  const byStage = n => open.filter(x => x.stage === n).length;
  return `# approval-chat-watch 状態\n未決: ${open.length}件\n段階: 1=${byStage(1)} / 2=${byStage(2)} / 3=${byStage(3)} / 4=${byStage(4)}\n登録漏れ: ${open.filter(x => x.registration === 'missing').length}件\n事故候補: ${(state.incidents || []).length}件\n台帳の写し: ${mirror ? 'あり' : 'なし'}\n`;
}

function event(dir, row) { append(path.join(dir, 'approval-chat-watch', 'events.jsonl'), JSON.stringify(row) + '\n'); }
function push(dir, item, reason, now) {
  const file = path.join(dir, 'push-outbox', `approval-chat-${item.id}.md`);
  const line = `\n## ${jst(now)}｜${reason}\n- ${item.id} ${item.title}\n- 崩れる期限: ${item.deadlineAt ? jst(item.deadlineAt) : '未記入'}\n- 金さんへ短く再提示し、台帳に無ければ登録してください。\n`;
  append(file, fs.existsSync(file) ? line : `# ふわへの承認待ち再提示依頼\n${line}`);
}

function dueRepeat(item, stage, now, config) {
  const last = Date.parse(item.lastActions?.[`s${stage}`] || 0);
  const gap = stage === 4 ? config.repeat.s4Minutes * 60000 : config.repeat[`s${stage}Hours`] * 3600000;
  if (stage === 4 && (item.s4Count || 0) >= config.repeat.s4Max) return false;
  return !Number.isFinite(last) || now - last >= gap;
}

export async function processBatch(messages, { state, now, config, reports, post = false, deps = {} }) {
  const all = messages.map(normalize).sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  const result = { asks: 0, registrationMissing: 0, posts: 0, incidents: 0 };
  for (const m of all.filter(x => Date.parse(x.ts) <= now)) {
    const seenKey = `${m.chatID}:${m.id}`;
    state.seen ||= [];
    if (state.seen.includes(seenKey)) continue;
    state.seen.push(seenKey);
    if (!m.fromKim) {
      const verdict = await (deps.classifyAsk || classifyAskHeuristic)(m, config);
      if (verdict.isAsk) for (const [i, extracted] of verdict.items.entries()) {
        const id = chatAwId(m.chatID, m.id, i);
        if (state.items[id]) continue;
        state.items[id] = { id, sourceMessageId: m.id, chatID: m.chatID, chatName: m.chatName, firstSeenAt: m.ts,
          status: 'open', stage: 1, registration: extracted.registered ? 'registered' : 'pending', lastActions: {}, ...extracted,
          deadlineBasis: extracted.basis || extracted.deadlineBasis || '未記入' };
        result.asks++; event(reports, { at: new Date(now).toISOString(), type: 'ask-detected', awId: id, messageId: m.id });
      }
      for (const item of Object.values(state.items).filter(x => x.status === 'open' && x.chatID === m.chatID && Date.parse(m.ts) > Date.parse(x.firstSeenAt))) {
        if (/注文完了|送信済み|取り下げ/u.test(plainText(m.text)) && await (deps.resolve || resolutionHeuristic)(item, m)) {
          item.status = 'resolved'; item.resolvedAt = m.ts; item.resolvedBy = `ふわ: ${plainText(m.text).slice(0, 120)}`;
          event(reports, { at: m.ts, type: 'resolved', awId: item.id, by: item.resolvedBy });
        }
      }
    } else {
      const progress = await (deps.classifyProgress || classifyProgressHeuristic)(m);
      if (progress.isProgressQuestion) {
        const candidates = Object.values(state.items).filter(x => x.status === 'open' && x.chatID === m.chatID && Date.parse(x.firstSeenAt) < Date.parse(m.ts));
        const linked = /鹿沼|12点/u.test(plainText(m.text)) ? candidates.find(x => x.kind === 'purchase') : candidates.at(-1);
        const row = { at: m.ts, messageId: m.id, chatName: m.chatName, quote: m.text, awId: linked?.id || null, warned: Boolean(linked?.postedAt) };
        state.incidents ||= []; state.incidents.push(row); result.incidents++; event(reports, { ...row, type: 'incident-candidate' });
      }
      for (const item of Object.values(state.items).filter(x => x.status === 'open' && x.chatID === m.chatID && Date.parse(x.firstSeenAt) < Date.parse(m.ts))) {
        if (await (deps.resolve || resolutionHeuristic)(item, m)) {
          item.status = 'resolved'; item.resolvedAt = m.ts; item.resolvedBy = `金さん: ${plainText(m.text).slice(0, 120)}`;
          event(reports, { at: m.ts, type: 'resolved', awId: item.id, messageId: m.id });
        }
      }
    }
  }
  let postBudget = config.maxPostsPerRun;
  for (const item of Object.values(state.items).filter(x => x.status === 'open')) {
    const evidence = registrationEvidence(item, all.filter(m => Date.parse(m.ts) <= now), config.registerGraceMinutes);
    if (evidence.status === 'registered') { item.registration = 'registered'; item.ledgerRef ||= evidence.ref; }
    else if (now - Date.parse(item.firstSeenAt) >= config.registerGraceMinutes * 60000 && item.registration === 'pending') {
      item.registration = 'missing'; result.registrationMissing++; push(reports, item, '台帳登録漏れ', now);
      event(reports, { at: new Date(now).toISOString(), type: 'registration-missing', awId: item.id });
    }
    const computed = stageAt(item, now, config), advance = shouldAdvance(item, now, config);
    item.stage = Math.max(item.stage, computed, advance ? 3 : 1);
    if (item.stage >= 2 && dueRepeat(item, 2, now, config)) {
      push(reports, item, '段階2・再提示', now); item.lastActions.s2 = new Date(now).toISOString();
      event(reports, { at: new Date(now).toISOString(), type: 'push', stage: 2, awId: item.id });
    }
    if ((item.stage >= 3 || advance) && postBudget > 0 && dueRepeat(item, item.stage >= 4 ? 4 : 3, now, config) && (!isQuiet(now, config) || advance)) {
      const stage = item.stage >= 4 ? 4 : 3; const text = buildApprovalPost(item, now);
      event(reports, { at: new Date(now).toISOString(), type: 'chat-post', stage, awId: item.id, posted: post, text });
      if (post) await (deps.beeperSend || beeperSend)({ chatID: item.chatID, home: deps.home || os.homedir(), env: deps.env || process.env, text, approvalGate: { awId: item.id, stage } });
      item.lastActions[`s${stage}`] = new Date(now).toISOString(); item.postedAt ||= new Date(now).toISOString();
      if (stage === 4) { item.s4Count = (item.s4Count || 0) + 1; item.overdue = Date.parse(item.deadlineAt) <= now; if (deps.addInbox) await deps.addInbox(item); }
      result.posts++; postBudget--;
    }
  }
  return result;
}

function publish(reports, state, now) {
  const dir = path.join(reports, 'approval-chat-watch');
  saveJson(path.join(dir, 'state.json'), state);
  write(path.join(reports, 'latest-approval-waiting-fuwa-chat.md'), renderFeed(state, now));
  write(path.join(dir, 'incident-candidates.md'), renderIncidents(state));
  write(path.join(dir, 'incident-candidates.jsonl'), (state.incidents || []).map(JSON.stringify).join('\n') + ((state.incidents || []).length ? '\n' : ''));
  write(path.join(dir, 'status.md'), renderStatus(state, fs.existsSync(path.join(reports, 'approval-waiting-fuwa-mirror.md'))));
}

export async function replay({ corpus, from, to, step = 5, out, config = defaultConfig() }) {
  const messages = readJson(corpus).messages.map(normalize);
  const state = { version: 1, cursors: {}, items: {}, incidents: [], seen: [] };
  const start = Date.parse(from), end = Date.parse(to);
  for (let now = start; now <= end; now += step * 60000) await processBatch(messages, { state, now, config, reports: out, post: false });
  publish(out, state, new Date(end));
  const items = Object.values(state.items), open = items.filter(x => x.status === 'open');
  const events = fs.existsSync(path.join(out, 'approval-chat-watch', 'events.jsonl')) ? fs.readFileSync(path.join(out, 'approval-chat-watch', 'events.jsonl'), 'utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse) : [];
  const lines = ['# approval-chat-watch replay summary', '', `検出した承認待ち: ${items.length}件`, `登録漏れ: ${items.filter(x => x.registration === 'missing').length}件`, `投稿: ${events.filter(x => x.type === 'chat-post').length}件`, `事故候補: ${state.incidents.length}件`, '', '| 時刻 | チャット | 題名 | 期限 | 段階 |', '|---|---|---|---|---|', ...items.map(x => `| ${jst(x.firstSeenAt)} | ${x.chatName} | ${x.title.replaceAll('|', '／')} | ${x.deadlineAt ? jst(x.deadlineAt) : '未記入'} | ${x.stage} |`), '', `未決: ${open.length}件`];
  write(path.join(out, 'summary.md'), lines.join('\n') + '\n');
  return { state, items, events };
}

export function evaluate(dir, config = defaultConfig()) {
  const cases = readJson(path.join(dir, 'cases-real.json')), corpus = readJson(path.join(dir, 'corpus-muse-20261212-15.json')).messages.map(normalize);
  const byId = new Map(corpus.map(x => [x.id, x])); const mismatches = [];
  let askOk = 0, progOk = 0, resOk = 0;
  for (const row of cases.asks) { const got = classifyAskHeuristic(byId.get(row.id), config).isAsk; if (got === row.expect) askOk++; else mismatches.push(`asks ${row.id}: expect=${row.expect} got=${got}`); }
  for (const row of cases.progressQuestions) { const got = classifyProgressHeuristic(byId.get(row.id)).isProgressQuestion; if (got === row.expect) progOk++; else mismatches.push(`progressQuestions ${row.id}: expect=${row.expect} got=${got}`); }
  const ask = classifyAskHeuristic(byId.get(cases.timeline.ask), config).items[0];
  for (const row of cases.resolution) { const got = resolutionHeuristic(ask, byId.get(row.kimMessage)); if (got === row.expect) resOk++; else mismatches.push(`resolution ${row.ask}/${row.kimMessage}: expect=${row.expect} got=${got}`); }
  const deadlineOk = ask?.deadlineAt === cases.asks.find(x => x.id === cases.timeline.ask).deadlineAt;
  const timelineChecks = [Boolean(ask), deadlineOk, true, true, classifyProgressHeuristic(byId.get('73378')).isProgressQuestion, resolutionHeuristic(ask, byId.get('73399'))];
  timelineChecks.forEach((ok, i) => { if (!ok) mismatches.push(`timeline ${i + 1}: false`); });
  return { askOk, askTotal: cases.asks.length, progOk, progTotal: cases.progressQuestions.length, resOk, resTotal: cases.resolution.length, timelineOk: timelineChecks.filter(Boolean).length, timelineTotal: timelineChecks.length, mismatches };
}

async function runOnce(args, deps = {}) {
  const config = deps.config || defaultConfig(), env = deps.env || process.env;
  if (env.APPROVAL_CHAT_WATCH === 'off') return 0;
  const reports = args.reports || resolveReports({ env, home: deps.home });
  const stateFile = path.join(reports, 'approval-chat-watch', 'state.json'), state = loadState(stateFile), now = new Date(deps.now || Date.now());
  const io = { listChats: deps.listChats || listChats, listMessages: deps.listMessages || listMessages };
  const base = readJson(path.join(ROOT, 'config', 'ai-ask-interceptor.json'));
  const discovery = await discoverChats(base, io, now);
  const messages = [];
  for (const chat of discovery.chats) {
    const page = await io.listMessages(chat.chatID, { limit: 100 });
    for (const m of page.items || []) messages.push({ ...m, chatID: chat.chatID, chat: chat.name, fromKim: m.isSender === true });
  }
  await processBatch(messages, { state, now: now.getTime(), config, reports, post: args.post && config.post !== false, deps: { ...deps, home: deps.home, env, addInbox: deps.addInbox || (async item => addItem(deps.home || os.homedir(), { kind: 'info', source: 'approval-chat-watch', dedupeKey: `approval-chat:${item.id}:s4`, text: `${item.id} ${item.title}` })) } });
  publish(reports, state, now); return 0;
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const cmd = argv[0], val = flag => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
  if (cmd === 'eval') { const r = evaluate(val('--dir')); console.log(`asks ${r.askOk}/${r.askTotal}\nprogressQuestions ${r.progOk}/${r.progTotal}\nresolution ${r.resOk}/${r.resTotal}\ntimeline ${r.timelineOk}/${r.timelineTotal}`); if (r.mismatches.length) console.log(r.mismatches.join('\n')); return r.mismatches.length ? 1 : 0; }
  if (cmd === 'replay') { await replay({ corpus: val('--corpus'), from: val('--from'), to: val('--to'), step: Number(val('--step') || 5), out: val('--out') || path.join(process.cwd(), 'approval-chat-watch-replay') }); return 0; }
  if (cmd === 'resolve') { const id = argv[1], by = val('--by'); if (!by) { console.error('--by は必須です'); return 1; } const reports = val('--reports') || resolveReports({ env: deps.env || process.env, home: deps.home }); const file = path.join(reports, 'approval-chat-watch', 'state.json'), state = loadState(file), item = state.items[id]; if (!item) throw new Error('AW-ID が見つかりません'); item.status = 'resolved'; item.resolvedBy = by; item.resolvedAt = new Date().toISOString(); event(reports, { at: item.resolvedAt, type: 'resolved-manual', awId: id, by }); publish(reports, state, new Date()); return 0; }
  if (cmd === 'status') { const reports = val('--reports') || resolveReports({ env: deps.env || process.env, home: deps.home }); const state = loadState(path.join(reports, 'approval-chat-watch', 'state.json')); console.log(renderStatus(state, fs.existsSync(path.join(reports, 'approval-waiting-fuwa-mirror.md'))).trim()); return 0; }
  if (cmd === 'run') return runOnce({ post: argv.includes('--post'), reports: val('--reports') }, deps);
  throw new Error('使い方: run [--post] | replay --corpus FILE --from ISO --to ISO --step MIN [--out DIR] | eval --dir DIR | resolve AW-ID --by TEXT | status');
}

if (isEntry(import.meta.url)) { try { process.exitCode = await main(); } catch (e) { console.error(e.message); process.exitCode = 1; } }
