#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { isEntry } from './is-entry.mjs';
import { loadConfig, watchOnce, autoIntake, executeEntry, writeAtomic, flushNotices } from './send-ledger.mjs';
import { emptyLedger, itemsOf, messageText, displayedChatText, mailAt, addresses, matchChat, extractBodyFromShown, resolveAddress, readback } from './lib/send-ledger.mjs';
import { extractWithLlm, extractionPrompt } from './lib/send-ledger-extraction.mjs';
import { beeperSend } from './beeper-send.mjs';

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const iso = value => new Date(value).toISOString();
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const minute = 60000;

// This implements only the queries used by the ledger, and validates each row as
// the live reader does. Drafts are never treated as sent messages.
export function snapshotSearch(snapshot, { user, query, max = 100, pageToken }, now) {
  const after = Number(query.match(/after:(\d+)/)?.[1] || 0) * 1000;
  const history = query.match(/\(from:([^ ]+) OR to:([^ )]+)\)/);
  const draftSearch = query.includes('in:drafts');
  const copySearch = query.includes('from:orgiast.jp');
  const to = history ? [] : [...query.matchAll(/\bto:([^\s)]+)/g)].map(m => m[1]);
  const result = snapshot.filter(m => m.mailbox === user && mailAt(m) >= after && mailAt(m) <= Date.parse(now)
    && (history ? [...addresses(m.from), ...addresses(m.to)].includes(history[1])
      : (m.labels?.includes('SENT') || draftSearch && m.labels?.includes('DRAFT') || copySearch && addresses(m.from).some(a => a.endsWith('@orgiast.jp')))
        && to.every(a => addresses(m.to).includes(a))));
  const offset = Number(pageToken || 0);
  return { user, messages: result.slice(offset, offset + max), ...(offset + max < result.length ? { nextPageToken: String(offset + max) } : {}) };
}

export function evaluateExpectations(expected, entries, effects) {
  return expected.map(row => {
    const entry = entries.find(e => e.key === row.key || e.aliasKeys?.includes(row.key));
    const posts = effects.filter(e => e.type === 'post' && entry && e.ids.includes(entry.id));
    const checks = [];
    const add = (field, ok, actual) => checks.push({ field, pass: !!ok, expected: row.expect[field], actual });
    for (const [field, value] of Object.entries(row.expect)) {
      if (field === 'registered') add(field, Boolean(entry) === value, Boolean(entry));
      else if (field === 'finalStatus') add(field, entry?.status === value, entry?.status ?? null);
      else if (field === 'finalStatusIn') add(field, value.includes(entry?.status), entry?.status ?? null);
      else if (field === 'sentMessageId') add(field, entry?.sent?.messageId === value, entry?.sent?.messageId ?? null);
      else if (field === 'postsMax') add(field, posts.length <= value, posts.length);
      else if (field === 'firstPostWithinMinutes') {
        const first = posts[0], blocked = entry?.history.find(h => h.to === 'blocked');
        const anchor = blocked && (!first || Date.parse(blocked.at) <= Date.parse(first.at)) ? blocked.at : entry?.approval.approvalAt;
        const elapsed = first && anchor ? (Date.parse(first.at) - Date.parse(anchor)) / minute : null;
        add(field, elapsed !== null && elapsed >= 0 && elapsed <= value, elapsed);
      } else if (field === 'noPostAfter') add(field, !posts.some(p => Date.parse(p.at) >= Date.parse(value)), posts.filter(p => Date.parse(p.at) >= Date.parse(value)).length);
      else if (field === 'noFalseNotice') {
        const count = entry?.falseNotices || 0;
        add(field, value ? count === 0 : count > 0, count);
      } else add(field, false, '未対応のexpect項目');
    }
    return { key: row.key, name: row.name, pass: checks.every(c => c.pass), checks };
  });
}

export async function realReplay(options, { extract = extractWithLlm, emit = console.log } = {}) {
  const root = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
  const out = path.resolve(options.out), cacheFile = path.resolve(options['llm-cache']);
  for (const file of [out, cacheFile]) {
    if (file === root || file.startsWith(root + path.sep) || /^G:/i.test(file) || file.startsWith('\\\\')) throw Error('実データの出力・キャッシュはリポジトリと共有ドライブの外に指定してください');
  }
  const start = Date.parse(options.from), end = Date.parse(options.to), step = Number(options['step-minutes'] || 15) * minute;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || !Number.isFinite(step) || step <= 0) throw Error('再生期間・step-minutesが不正です');
  fs.mkdirSync(out, { recursive: true });
  const muse = readJson(options.beeper).map(m => ({ chatID: m.chat, id: String(m.id), at: m.at, text: m.text,
    senderID: m.me ? '@kimkon1011:beeper.com' : m.sender === 'ふわ' ? '@muse_assistant_fuwa' : m.sender, isSender: m.me }));
  const targets = readJson(options.targets).map(m => ({ ...m, id: String(m.id) }));
  const gmail = readJson(options.gmail), synthesis = [];
  const scenarioFile = path.join(path.dirname(path.resolve(options.gmail)), 'replay-scenario.json');
  const scenario = fs.existsSync(scenarioFile) ? readJson(scenarioFile) : {};
  for (const definition of scenario.syntheticDrafts || []) {
    if (gmail.some(m => m.id === definition.message.id)) continue;
    const source = muse.find(m => m.id === definition.sourceMessageID);
    let body = source && extractBodyFromShown(messageText(source));
    if (!body) throw Error(`合成下書きの提示元 ${definition.sourceMessageID} を抽出できません`);
    if (definition.excludeSubject) body = body.replace(/^件名[:：][^\n]*\n+/, '');
    gmail.push({ ...definition.message, labels: ['DRAFT'], internalDate: Date.parse(definition.message.at), body });
    synthesis.push(`下書き ${definition.message.draftId} / ${definition.message.id} を提示 ${definition.sourceMessageID} から合成。可視時刻 ${definition.message.at}。送信実績には含めない。`);
  }
  const state = emptyLedger(), effects = [], logs = [], home = fs.mkdtempSync(path.join(out, '.runtime-')), dir = path.join(home, '.claude', 'send-ledger');
  let now = iso(start), calls = 0, cacheHits = 0;
  const cache = fs.existsSync(cacheFile) ? readJson(cacheFile) : {}, failures = new Map();
  const cfg = loadConfig();
  const log = line => { logs.push(line); emit(line); writeAtomic(path.join(out, 'real-replay-log.txt'), logs.join('\n') + '\n'); };
  const record = item => { effects.push({ at: now, ...item }); log(`${now} ${item.type} ${item.id || item.ids?.join(',') || item.file || ''}`); };
  const visible = rows => rows.filter(m => Date.parse(m.at) <= Date.parse(now));
  const chats = [...new Set(muse.map(m => m.chatID))].map(chatID => ({ chatID, name: chatID }));
  const targetChats = [...new Map(targets.map(m => [m.chatID, { chatID: m.chatID, title: m.chat }])).values()];
  const save = async ledger => writeAtomic(path.join(dir, 'state.json'), JSON.stringify(ledger, null, 2));
  const forced = scenario.executions || [];
  const deps = {
    emit: log, clock: () => now, save, readInbox: async () => [], discoverChats: async () => chats,
    listMessages: async chatID => ({ items: visible([...muse, ...targets]).filter(m => m.chatID === chatID), hasMore: false }),
    findChat: async name => matchChat(name, targetChats.filter(c => visible(targets).some(m => m.chatID === c.chatID))),
    searchMessages: async (query, { limit = 20 } = {}) => ({ items: visible(targets).filter(m => displayedChatText(m).includes(query)).slice(0, limit) }),
    searchGmail: async args => snapshotSearch(gmail, args, now),
    extract: async (batch, provider) => {
      const keys = batch.map(input => hash({ prompt: extractionPrompt, input }));
      const missing = batch.map((input, i) => ({ input, key: keys[i], i })).filter(({ key }) => !cache[key]?.result && !failures.has(`${provider}:${key}`));
      cacheHits += keys.filter(key => cache[key]?.result).length;
      if (missing.length) {
        const usageFile = path.join(out, 'llm-usage.jsonl');
        // The ledger retains its per-simulated-day budget; llm-ask additionally
        // enforces the real account's hourly/run limits. Never override those.
        if (calls >= cfg.dailyLlmBudget) return keys.map(key => cache[key]?.result || { error: `この再生の実呼出し上限 ${cfg.dailyLlmBudget} に到達（キャッシュは利用可能）` });
        calls++; log(`${now} llm ${provider} call=${calls} candidates=${missing.length}`);
        try {
          const result = await extract(missing.map(m => m.input), provider, { usageFile });
          if (!Array.isArray(result) || result.length !== missing.length) throw Error('LLM抽出形式不正');
          missing.forEach((m, i) => { cache[m.key] = { provider, result: result[i] }; });
        } catch (error) {
          for (const m of missing) failures.set(`${provider}:${m.key}`, error.message);
        }
        writeAtomic(cacheFile, JSON.stringify(cache, null, 2));
      }
      return keys.map(key => cache[key]?.result || { error: failures.get(`${provider}:${key}`) || '抽出未完了' });
    },
    write: async (file, text) => record({ type: 'write', file, text }),
    appendOrder: async (pc, text) => { record({ type: 'order', pc, text }); return { pc, recordedOnly: true }; },
    addInbox: async item => record({ type: 'inbox', ...item }),
    post: async options => {
      const result = await beeperSend({ ...options, home, env: { SEND_LEDGER_HOME: dir } }, {
        clock: () => new Date(now), readMessages: deps.listMessages,
        send: async (_chatID, text) => {
          record({ type: 'post', ids: options.sendLedgerGate.ids, stages: options.sendLedgerGate.stages, chatID: options.chatID, text,
            gate: 'beeperSend/sendLedgerGate exact-body passed', recordedOnly: true });
          return { pendingMessageID: `replay-notice-${effects.length}` };
        },
      });
      return result;
    },
    // No network send adapter exists in this harness. Even an accidental call fails.
    createDraft: async () => { throw Error('replay: draft creation forbidden'); },
    loadDraft: async () => { throw Error('replay: draft reading forbidden'); },
    judge: async () => { throw Error('replay: live send gate forbidden'); },
    sendDraft: async () => { throw Error('replay: send forbidden'); },
    checkRoute: async () => {},
    executeEntry: async (ledger, id, config, io, at) => {
      record({ type: 'execute', id, recordedOnly: true });
      const event = forced.find(f => iso(f.at) === now && `${ledger.items[id].approval.chatID}:${ledger.items[id].approval.approvalMessageID}` === f.key);
      // Run the actual approval/readback/sender checks. Dry-run exits before any
      // draft mutation. The historical gate failure is injected at route check.
      const result = await executeEntry(ledger, id, config, { ...io, checkRoute: async () => {
        if (event) throw Object.assign(Error(event.reason), { code: event.code });
      } }, at, { dryRun: true });
      if (result.dryRun) record({ type: 'wouldSend', id, recordedOnly: true });
      return result;
    },
  };
  const times = new Set([end]);
  for (let at = start; at <= end; at += step) times.add(at);
  for (const event of forced) if (Date.parse(event.at) >= start && Date.parse(event.at) <= end) times.add(Date.parse(event.at));
  for (const at of [...times].sort((a, b) => a - b)) {
    now = iso(at);
    const events = forced.filter(f => Date.parse(f.at) === at);
    if (events.length) {
      await autoIntake(state, cfg, deps, now);
      for (const event of events) {
        let entry = itemsOf(state).find(e => `${e.approval.chatID}:${e.approval.approvalMessageID}` === event.key);
        if (!entry) { log(`${now} historical-event-unavailable ${event.key}`); continue; }
        entry = state.items[entry.id] = await resolveAddress(entry, cfg, deps, now);
        if (event.from) entry.from = event.from;
        entry.escalations.push({ at: now, step: entry.escalations.length + 1, target: cfg.hostPC, cause: 'historical-execute', direct: true });
        await deps.executeEntry(state, entry.id, cfg, { ...deps, deferLedgerPosts: true }, now);
      }
    }
    await watchOnce(state, cfg, deps, now);
  }
  await flushNotices(state, cfg, deps, now);
  // Probe sent evidence at the final snapshot for ALL entries, including rows
  // superseded earlier. This makes noFalseNotice an independently measured count.
  const entries = [], expected = options.expect ? readJson(options.expect) : [];
  for (const entry of itemsOf(state)) {
    const evidence = await readback({ ...entry, status: entry.approval.kind === 'full' ? 'approved' : 'needs_full_text' }, cfg, deps, now);
    const expectedId = expected.find(e => e.key === `${entry.approval.chatID}:${entry.approval.approvalMessageID}`)?.expect.sentMessageId;
    const actual = expectedId && [...gmail, ...targets].find(m => m.id === expectedId && (m.internalDate ? mailAt(m) : Date.parse(m.at || m.date)) <= end);
    const sent = actual ? { messageId: actual.id, at: actual.internalDate ? iso(mailAt(actual)) : actual.at || actual.date, method: 'snapshot-oracle' }
      : evidence.sent?.method === 'content-80' || evidence.sent?.method === 'excerpt' ? evidence.sent : null;
    const notices = effects.filter(e => ['post', 'inbox'].includes(e.type) && (e.id === entry.id || e.ids?.includes(entry.id)));
    const falseNotices = sent ? notices.filter(e => Date.parse(e.at) >= Date.parse(sent.at)).length : 0;
    entries.push({ ...entry, key: `${entry.approval.chatID}:${entry.approval.approvalMessageID}`,
      aliasKeys: entry.history.filter(h => h.previousApprovalMessageID).map(h => `${entry.approval.chatID}:${h.previousApprovalMessageID}`),
      observedSent: sent, falseNotices, unverifiableNotices: sent ? 0 : notices.length });
  }
  for (const entry of entries) {
    const linked = entries.find(candidate => candidate.id === entry.evidence);
    const resolvedAt = [entry.observedSent?.at, linked?.approval?.approvalAt].filter(Boolean).map(Date.parse).filter(Number.isFinite);
    entry.staleInbox = effects.filter(effect => effect.type === 'inbox' && effect.stage === 'needs_full_text' && effect.id === entry.id
      && resolvedAt.some(at => at <= Date.parse(effect.at))).length;
  }
  const expectations = evaluateExpectations(expected, entries, effects);
  const usageFile = path.join(out, 'llm-usage.jsonl');
  const usageRows = fs.existsSync(usageFile) ? fs.readFileSync(usageFile, 'utf8').split('\n').filter(Boolean).map(JSON.parse) : [];
  const usageSummary = { scope: 'この出力ディレクトリで行った全再生のllm-ask記録（中断した再生も含む）',
    initialAttempts: usageRows.filter(r => r.attempt === 0).length, retries: usageRows.filter(r => r.attempt > 0).length,
    recordedUsd: usageRows.reduce((sum, row) => sum + (Number(row.usd) || 0), 0) };
  const result = { from: iso(start), to: iso(end), stepMinutes: step / minute, synthesis, entries, effects, expectations,
    falseNotices: entries.reduce((n, e) => n + e.falseNotices, 0), staleInbox: entries.reduce((n, e) => n + e.staleInbox, 0),
    unverifiableNotices: entries.reduce((n, e) => n + e.unverifiableNotices, 0),
    kimPosts: effects.filter(e => e.type === 'post').length,
    kimPostsByEntry: entries.map(e => ({ id: e.id, key: e.key, toName: e.toName,
      posts: effects.filter(x => x.type === 'post' && x.ids.includes(e.id)).map(x => ({ at: x.at, stage: x.stages[e.id] })) })),
    llmCalls: calls, cacheHits, usageSummary, llmUsageByDay: state.llmUsageByDay, errors: state.errors,
    scenario: fs.existsSync(scenarioFile) ? { path: scenarioFile, sha256: hash(scenario), notes: scenario.notes || [] } : null,
    pendingCandidates: state.pendingCandidates.map(c => c.key), inputs: Object.fromEntries(['beeper', 'targets', 'gmail', 'expect'].filter(k => options[k]).map(k => [k, { path: path.resolve(options[k]), sha256: hash(readJson(options[k])) }])) };
  const cell = text => String(text ?? '').replace(/[\r\n|]/g, ' ');
  const md = ['# 送信台帳 実データ再生 v4', '', `期間: ${result.from} 〜 ${result.to} / ${result.stepMinutes}分刻み（既知の実行時刻も再生）`,
    `LLM呼出し: ${calls} / キャッシュ利用: ${cacheHits} / falseNotices: ${result.falseNotices} / staleInbox: ${result.staleInbox} / unverifiableNotices: ${result.unverifiableNotices} / 金さんへの投稿: ${result.kimPosts}`, '',
    'falseNoticesは送信実績以降のpost/inbox件数。staleInboxはneeds_full_textのinbox時点で、その件または統合先が送信済み・承認済みだった件数。unverifiableNoticesは最終スナップショットで送信実績を確認できない件へのpost/inbox件数（未送信への正しい通知も含み、誤報数とは区別）。', '', ...synthesis, '',
    `全再生の利用記録: 初回試行 ${usageSummary.initialAttempts} / API再試行 ${usageSummary.retries} / 記録料金 $${usageSummary.recordedUsd.toFixed(6)}`, '',
    '| 承認キー | 宛先 | 最終状態 | 送信実績 | 振り替え | Beeper投稿数 |', '| --- | --- | --- | --- | --- | --- |',
    ...entries.map(e => `| ${cell(e.key)} | ${cell(e.toName)} | ${e.status} | ${e.sent?.messageId || ''} | ${e.escalations.map(x => x.target || '段終了').join(' → ')} | ${effects.filter(x => x.type === 'post' && x.ids.includes(e.id)).length} |`),
    '', '| expect | 結果 | 判定 |', '| --- | --- | --- |', ...expectations.map(e => `| ${cell(e.name)} | ${e.pass ? 'PASS' : 'FAIL'} | ${cell(e.checks.filter(c => !c.pass).map(c => `${c.field}: ${JSON.stringify(c.actual)}`).join('; '))} |`),
    '', '## ISSUES', ...state.errors.map(e => `- ${cell(e.scope)}: ${cell(e.message)}`),
    ...expectations.filter(e => !e.pass).map(e => `- ${cell(e.key)}: ${cell(e.checks.filter(c => !c.pass).map(c => `${c.field}=${JSON.stringify(c.actual)}`).join(', '))}`),
    ...(state.pendingCandidates.length ? [`- 抽出未完了: ${state.pendingCandidates.map(c => c.key).join(', ')}`] : []), '',
    '受け皿はすべて記録のみ。送信済みはスナップショット実績だけで判定。Beeper通知は本物のbeeperSend/sendLedgerGateを通し、送信関数を記録に置換。', ''].join('\n');
  writeAtomic(path.join(out, 'real-replay-result.json'), JSON.stringify(result, null, 2) + '\n');
  writeAtomic(path.join(out, 'real-replay-result.md'), md);
  log(`${now} result PASS=${expectations.filter(e => e.pass).length} FAIL=${expectations.filter(e => !e.pass).length} falseNotices=${result.falseNotices} staleInbox=${result.staleInbox} unverifiableNotices=${result.unverifiableNotices} kimPosts=${result.kimPosts} llmCalls=${calls} cacheHits=${cacheHits}`);
  return result;
}
export async function main(argv = process.argv.slice(2)) {
  const options = {}, allowed = new Set(['beeper', 'targets', 'gmail', 'from', 'to', 'step-minutes', 'llm-cache', 'out', 'expect']);
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!allowed.has(key) || !argv[i + 1]) throw Error(`引数が不正です: ${argv[i]}`);
    options[key] = argv[i + 1];
  }
  for (const key of ['beeper', 'targets', 'gmail', 'from', 'to', 'llm-cache', 'out']) if (!options[key]) throw Error(`--${key}が必要です`);
  const result = await realReplay(options);
  return result.expectations.some(e => !e.pass) || result.pendingCandidates.length || result.falseNotices || result.staleInbox ? 1 : 0;
}
if (isEntry(import.meta.url)) main().then(code => { process.exitCode = code; }).catch(error => { console.error(error); process.exitCode = 1; });
