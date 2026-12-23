import fs from 'node:fs';
import { loadRoutes, splitSentences } from './human-ask.mjs';
import { messageTime, redactSecrets } from './need-resolver.mjs';
import { senderOf } from './account-creation-signals.mjs';

export const loadToolStallConfig = () => JSON.parse(fs.readFileSync(new URL('../../config/tool-stall.json', import.meta.url), 'utf8'));
const WAIT = /(?:金さん|ユーザー|ご本人|本人|管理者|社長)(?:が|の側で|に)[^。]{0,30}(?:しないと|するまで|しない限り|しなければ)|前提条件|(?:金さん|ご本人|本人|ユーザー)の(?:有効化|設定|操作|承認|対応)(?:が|を)?(?:必要|待ち|お待ち)|(?:有効化|設定変更|ログイン|サインイン)待ち/;
const STOP = /止まったまま|止まって|停止|無効|未ログイン|未サインイン|使えな|動いていな|動かな|失敗|エラー|切れ/;
const NEGATION = /置かず|ではなく|ではありません|しません|不要/;
const RESOLVED = /サインイン(?:が)?完了|サインイン済み|復旧しました|復旧を確認|解消しました|動作を確認|rc=0/;
const ATTEMPT = /試し|再試行|切り替え|発行|承認|進めています|進めます|進める作業|開始し|再起動|複製|指示を出し/;
const COMPLETED = /しました|済み(?:です)?|できました|確認しました|確認済み|復旧を確認|動作を確認|rc=0/;
const FUTURE_OR_CONDITIONAL = /まで進め(?:ます)?|したら|できたら|次第|予定|見込み|目指|ます(?:[。．.!！?？])?$/;
const GENERIC = /^(?:コネクタ|レーン|cli|api|ai|道具|連携|端末サインイン|サインイン|ログイン|pc)$/;
const APPROVAL_ACTION = /送付|送信|送る|支払|削除|権限|契約/;
const APPROVAL_WAIT = /承認待ち|承認が必要|承認を/;
const withoutQuotes = text => String(text || '').replace(/[「『][^」』]*[」』]/g, '');
const isResolved = sentence => RESOLVED.test(sentence) && COMPLETED.test(sentence) && !FUTURE_OR_CONDITIONAL.test(sentence);
const normalize = name => /^0\d{2}$/.test(name) ? `pc:${name}` : name.toLowerCase();
function names(text, config = loadToolStallConfig()) {
  const pattern = config.tools.map(name => name === '\\b0\\d{2}\\b' ? name : name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return [...new Set(Array.from(String(text).matchAll(new RegExp(pattern, 'gi')), m => normalize(m[0])))];
}
function targets(text, config) {
  const all = names(text, config), specific = all.filter(name => !GENERIC.test(name));
  return specific.length ? specific : all;
}

export function detectPark(sentence, prevSentence = '') {
  const s = withoutQuotes(sentence), p = withoutQuotes(prevSentence);
  if (APPROVAL_ACTION.test(s) && APPROVAL_WAIT.test(s)) return false;
  return WAIT.test(s) && !NEGATION.test(s) && [s, p].some(text => names(text).length && STOP.test(text));
}

export function detectToolStall(text, config = loadToolStallConfig()) {
  const sentences = splitSentences(text), found = new Map();
  for (const [index, s] of sentences.entries()) {
    const p = sentences[index - 1] || '', plainS = withoutQuotes(s), plainP = withoutQuotes(p);
    if (NEGATION.test(plainS) || isResolved(plainS)) continue;
    const park = detectPark(plainS, plainP);
    if (!park && !STOP.test(plainS)) continue;
    const current = targets(plainS, config).filter(name => !GENERIC.test(name));
    const previous = targets(plainP, config).filter(name => !GENERIC.test(name));
    const tools = current.length ? current : park && previous.length ? previous : park ? ['unknown-tool'] : [];
    for (const tool of tools) found.set(tool, { tool, quote: s, park: park || found.get(tool)?.park || false });
  }
  return [...found.values()];
}

export function detectProgress(text, tool) {
  const sentences = splitSentences(text).filter(s => names(s).includes(normalize(tool.replace(/^pc:/, ''))));
  if (sentences.some(isResolved)) return 'resolved';
  if (sentences.some(s => ATTEMPT.test(s))) return 'attempt';
  return null;
}

export function collectToolStalls(saved, messages, chat, config = loadToolStallConfig()) {
  saved.toolStalls ||= {};
  saved.toolStallSeen ||= [];
  const seen = new Set(saved.toolStallSeen);
  for (const m of [...messages].sort((a, b) => messageTime(a) - messageTime(b))) {
    if (m.isSender !== false || !chat.aiSenderNames.includes(senderOf(m)) || !m.id || !Number.isFinite(messageTime(m)) || seen.has(String(m.id))) continue;
    const at = new Date(messageTime(m)).toISOString(), messageId = String(m.id), text = String(m.text || '');
    for (const signal of detectToolStall(text, config)) {
      let event = saved.toolStalls[signal.tool];
      // 重ねて読む過去ログ・遅着した古い停止で解消済みの事象を再開しない。
      if (event?.resolvedAt && at <= event.resolvedAt) continue;
      if (event?.resolvedAt) {
        saved.toolStallsClosed = [...(saved.toolStallsClosed || []), event].slice(-50);
        event = null;
      }
      event ||= saved.toolStalls[signal.tool] = { tool: signal.tool, firstAt: at, lastAt: at, attempts: [], posts: [], resolvedAt: null };
      event.firstAt = at < event.firstAt ? at : event.firstAt;
      if (at >= event.lastAt) { event.lastAt = at; event.quote = redactSecrets(signal.quote).slice(0, 200); event.messageId = messageId; }
      event.park ||= signal.park;
    }
    for (const event of Object.values(saved.toolStalls)) {
      if (event.resolvedAt || at < event.firstAt) continue;
      const progress = detectProgress(text, event.tool);
      if (progress === 'resolved') {
        event.resolvedAt = at;
        event.resolvedProof = { at, messageId, quote: redactSecrets(text).slice(0, 200) };
      } else if (progress === 'attempt') {
        event.attempts.push({ at, messageId });
        event.attempts.sort((a, b) => a.at.localeCompare(b.at));
      }
    }
    seen.add(messageId);
  }
  saved.toolStallSeen = [...seen];
}

export function toolStallFindings(saved, { config = loadToolStallConfig(), now, chatID }) {
  const findings = [];
  for (const [key, event] of Object.entries(saved.toolStalls || {})) {
    if (event.resolvedAt) continue;
    const lastProgressAt = event.attempts.at(-1)?.at || event.firstAt;
    const elapsed = now - Date.parse(lastProgressAt), last = event.posts.at(-1);
    if (elapsed < config.staleMinutes * 60_000 && !(event.park && !event.posts.length)) continue;
    if (last && now - Date.parse(last.at || last) < config.repostMinutes * 60_000) continue;
    const routes = loadRoutes().tool.map(route => ({ ...route, status: 'manual', evidence: '未試行' }));
    const row = { ts: now.toISOString(), chatID, messageId: `tool-stall:${key}`, at: event.firstAt, quote: event.quote,
      kinds: event.park ? ['PARK', 'TOOL_STALL'] : ['TOOL_STALL'], need: 'tool', tool: event.tool, service: event.tool,
      firstAt: event.firstAt, lastProgressAt, posts: event.posts.length, judges: { decidedBy: 'hard' }, routes,
      resolved: false, masked: null, posted: false, reason: 'shadow', recordOnly: !event.park || Boolean(event.escalatedAt) || event.posts.length >= config.escalateAfterPosts };
    const firstPostAt = event.posts[0]?.at || event.posts[0];
    if (event.park && !event.escalatedAt && event.posts.length >= config.escalateAfterPosts && firstPostAt && now - Date.parse(firstPostAt) >= 60 * 60_000) row.escalate = true;
    findings.push({ event, row, resolution: { routes, resolved: false, masked: null } });
  }
  return findings;
}
