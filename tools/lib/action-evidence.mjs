import { getDriveToken, driveApi } from './drive-auth.mjs';
import { listChats, listMessages } from '../beeper-api.mjs';
import fs from 'node:fs';

const TAG_RE = /\[証跡\s*[：:]\s*(order-(\d{3})#([^\]\s]+)|beeper#([^\]\s]+)|drive#([^\]\s]+))\]/g;

export function parseEvidenceTags(text) {
  return [...String(text ?? '').matchAll(TAG_RE)].map(m => m[2] ? { type: 'order', pc: m[2], id: m[3], raw: m[1] }
    : m[4] ? { type: 'beeper', id: m[4], raw: m[1] } : { type: 'drive', id: m[5], raw: m[1] });
}
export function stripEvidenceTags(text) { return String(text ?? '').replace(TAG_RE, '').replace(/[ \t]+(?=\n|$)/g, '').replace(/ {2,}/g, ' ').trim(); }

function timeOf(message) { return Date.parse(message?.timestamp || message?.at || message?.createdAt || message?.date || 0); }
const aliases = JSON.parse(fs.readFileSync(new URL('../../config/action-claim-aliases.json', import.meta.url), 'utf8'));
const GENERIC_WORDS = new Set(['PC', '指示', '依頼', '連絡', '返信', '送信', '配置', '登録', '共有', '確認', '対応', '作業', '状態', '本日', '進め', 'さん',
  '追加', '反映', '既存', '消失', 'ゼロ', 'ファイル', '読み戻', '記録', '結果', '期限', '実行', '完了', '報告', '修正', '更新', '作成', '整理',
  '反映済', '最新', '内容', '本文', '着信', 'スレッド', 'Beeper', 'Drive', 'order', 'md', '済み', '設定', 'AI', '全部', '実物', '事実',
  '文面', '照合', '順番', '正直', '時点', '指摘', '見回', '検知', '下書', '効率', 'ユーザー', '手間', '犠牲', '佐藤']);

const SELF_CHECK_PARAGRAPH_RE = /^AIの効率のために、ユーザーや人の手間を犠牲にしていないか？[^\n]*(?:\n(?!\s*\n)[^\n]*)*/gmu;

function instructionTime(id) {
  const m = String(id).match(/^(\d{8})-(\d{4})-/);
  if (!m) return NaN;
  const [, d, hm] = m;
  return Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${hm.slice(0, 2)}:${hm.slice(2)}:00+09:00`);
}

function instructionBlocks(body, pc) {
  const lines = String(body ?? '').replace(/\r/g, '').split('\n');
  const starts = [];
  const idRe = new RegExp(`\\b(\\d{8}-\\d{4}-${pc}-[A-Za-z0-9_-]+)\\b`);
  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(idRe);
    if (match) starts.push({ index: i, id: match[1] });
  }
  return starts.map(start => {
    let end = lines.length;
    for (let i = start.index + 1; i < lines.length; i += 1) {
      if (/^\s*(?:---+|##\s+|指示ID\s*[：:])/.test(lines[i])) { end = i; break; }
    }
    return { id: start.id, time: instructionTime(start.id), body: lines.slice(start.index, end).join('\n') };
  });
}

function contentTokens(value) {
  return [...new Set((String(value ?? '').match(/[一-龠々〆ヵヶ]{2,}|[ァ-ヶー]{2,}|[A-Za-z0-9]{2,}/g) || [])
    .filter(word => ![...GENERIC_WORDS].some(generic => word === generic || word.startsWith(generic)) && !/^\d+$/.test(word)))];
}

export function contentWords(value) {
  const candidates = contentTokens(value).flatMap(word => /^[一-龠々〆ヵヶ]{4,}$/.test(word)
    ? [word, ...Array.from({ length: Math.floor(word.length / 2) }, (_, index) => word.slice(index * 2, index * 2 + 2))]
    : [word]);
  return [...new Set(candidates.filter(word => ![...GENERIC_WORDS].some(generic => word === generic || word.startsWith(generic))))];
}

export function contentMatches(claim, block, context = '') {
  const sentenceWords = contentWords(claim.sentence);
  const contextWithoutTemplate = String(context ?? '').replace(SELF_CHECK_PARAGRAPH_RE, '');
  const contextWithoutNames = contextWithoutTemplate.replace(/[一-龠々〆ヵヶ]{2,}(?=さん)/gu, '');
  const words = [...new Set([...sentenceWords, ...contentWords(contextWithoutNames)])];
  const matches = words.filter(word => block.includes(word));
  return matches.length >= 2 && sentenceWords.some(word => block.includes(word));
}

export function chatNames(name) {
  const base = String(name ?? '').replace(/(?:さん|様|社)$/u, '');
  return [...new Set([...(aliases.chats?.[name] || []), ...(aliases.chats?.[base] || []), name, base].filter(Boolean))];
}

export function chatTitleMatches(title, name) {
  const value = String(title ?? '');
  return chatNames(name).some(alias => value.includes(alias));
}

export async function verifyClaim(claim, { at, tags = [], context = '', deps = {} } = {}) {
  const atMs = Date.parse(at instanceof Date ? at.toISOString() : at);
  try {
    const targets = claim.targets || [];
    if (!targets.length || !Number.isFinite(atMs)) return { status: 'UNKNOWN', evidence: null, reason: '対象または時刻を特定できません' };
    const results = [];
    for (const target of targets) {
    if (target.type === 'pc') {
      if (!deps.readOrder) { results.push({ status: 'UNKNOWN', target, evidence: null, reason: 'order 読み取り依存がありません' }); continue; }
      const body = await deps.readOrder(target.id);
      const tag = tags.find(t => t.type === 'order' && t.pc === target.id);
      if (tag) { results.push(String(body).includes(tag.id) ? { status: 'VERIFIED', target, evidence: tag.raw, reason: '指示IDを読み戻しました' }
        : { status: 'MISSING', target, evidence: tag.raw, reason: `対象 ${target.id}: 指示IDが order にありません` }); continue; }
      const block = instructionBlocks(body, target.id).find(item => item.time >= atMs - 90 * 60_000 && item.time <= atMs + 30 * 60_000 && contentMatches(claim, item.body, context));
      results.push(block ? { status: 'VERIFIED', target, evidence: `order-${target.id}#${block.id}`, reason: '時刻と内容が一致する指示を読み戻しました' }
        : { status: 'MISSING', target, evidence: null, reason: `対象 ${target.id}: 時刻と内容が一致する指示が order にありません` });
      continue;
    }
    if (target.type === 'chat') {
      const tag = tags.find(t => t.type === 'beeper');
      if (tag) {
        if (!deps.getMessage) { results.push({ status: 'UNKNOWN', target, evidence: tag.raw, reason: 'Beeper 読み取り依存がありません' }); continue; }
        const message = await deps.getMessage(tag.id);
        results.push(message?.isSender === true && timeOf(message) <= atMs + 2 * 60_000 ? { status: 'VERIFIED', target, evidence: tag.raw, reason: '送信実物を読み戻しました' }
          : { status: 'MISSING', target, evidence: tag.raw, reason: `対象 ${target.name}: 送信実物が条件を満たしません` }); continue;
      }
      if (!deps.searchSent) { results.push({ status: 'UNKNOWN', target, evidence: null, reason: 'Beeper 検索依存がありません' }); continue; }
      const messages = await deps.searchSent({ name: target.name, names: chatNames(target.name), since: new Date(atMs - 90 * 60_000), until: new Date(atMs + 30 * 60_000) });
      const sent = messages?.find(m => m.isSender === true && (!m.title || chatTitleMatches(m.title, target.name)));
      results.push(sent ? { status: 'VERIFIED', target, evidence: sent.id, reason: '送信実物を検索しました' }
        : { status: 'MISSING', target, evidence: null, reason: `対象 ${target.name}: 送信実物がありません` });
      continue;
    }
    results.push({ status: 'UNKNOWN', target, evidence: null, reason: '未対応の対象です' });
    }
    const missing = results.find(result => result.status === 'MISSING');
    if (missing) return missing;
    const verified = results.find(result => result.status === 'VERIFIED');
    if (verified) return verified;
    return results[0] || { status: 'UNKNOWN', evidence: null, reason: '対象を照合できません' };
  } catch { return { status: 'UNKNOWN', evidence: null, reason: '証跡照合に失敗しました' }; }
}

export function defaultEvidenceDeps() {
  return {
    async readOrder(pc) {
      const token = await getDriveToken();
      const folderQ = encodeURIComponent(`name = 'gb-reports' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
      const folders = await (await driveApi(token, `https://www.googleapis.com/drive/v3/files?q=${folderQ}&fields=files(id,modifiedTime)&orderBy=modifiedTime desc&pageSize=10`)).json();
      if (!folders.files?.length) return '';
      const parents = folders.files.map(file => `'${file.id}' in parents`).join(' or ');
      const q = encodeURIComponent(`name = 'order-${pc}.md' and trashed = false and (${parents})`);
      const data = await (await driveApi(token, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,modifiedTime)&orderBy=modifiedTime desc&pageSize=1`)).json();
      if (!data.files?.[0]) return '';
      return await (await driveApi(token, `https://www.googleapis.com/drive/v3/files/${data.files[0].id}?alt=media`)).text();
    },
    async getMessage(id) {
      for (const chat of (await listChats({ limit: 100 })).items || []) {
        const found = ((await listMessages(chat.id, { limit: 100 })).items || []).find(m => String(m.id) === String(id)); if (found) return found;
      }
      return null;
    },
    async searchSent({ name, since, until }) {
      const chats = ((await listChats({ limit: 100 })).items || []).filter(c => chatTitleMatches(c.title || c.name, name));
      const out = [];
      for (const chat of chats) out.push(...((await listMessages(chat.id, { limit: 100 })).items || []).filter(m => m.isSender === true && timeOf(m) >= since.getTime() && timeOf(m) <= until.getTime()).map(m => ({ ...m, title: chat.title || chat.name })));
      return out;
    },
  };
}
