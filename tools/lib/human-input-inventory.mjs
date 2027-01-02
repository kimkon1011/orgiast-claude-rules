import { readRequest } from './grobo-request-store.mjs';
import { findRoutes, formatRoutes } from './ai-success-routes.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const shared = 'G:\\.shortcut-targets-by-id\\1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi\\gb-reports\\human-input-inventory';
export const KNOWN_KINDS = ['password', 'otp', 'profile', 'consent', 'approval', 'login-approval', 'physical'];
export function loadRoutesConfig() { return JSON.parse(fs.readFileSync(path.join(root, 'config/human-input-routes.json'), 'utf8')); }
export function resolveInventoryDir({ env = process.env, home = os.homedir() } = {}) {
  return env.HUMAN_INPUT_INVENTORY_DIR || (fs.existsSync(shared) ? shared : path.join(home, 'gb-reports', 'human-input-inventory'));
}
export function extractInventoryTags(text) {
  return [...String(text).matchAll(/\[棚卸し:\s*([^\s\]#]+)#([^\s\]#]+)\]/g)].map(m => ({ caseId: m[1], itemId: m[2] }));
}
// ログイン操作の割り当てだけを拾う。ログイン後の決済などは従来の承認。
function loginAssignment(text) {
  const s = text.replace(/“[^”]*”|"[^"]*"|`[^`]*`/g, '').replace(/\s/g, '');
  if (/^(?:>|引用|原文)|[「『“"]|事故|という(?:誤り|報告|分類)|と(?:書いた|書いていた|誤認)/.test(s)) return false;
  const scope = s.split(/(?:支払い?|決済|送信|振込|契約|削除|権限)(?:変更)?(?:の|を|に|は|が|承認)(?!ための?再?ログイン)/)[0];
  if (!/ログイン|サインイン|claudeauthlogin/i.test(scope)) return false;
  if (/不要|必要(?:では|は)?(?:ない|ありません)|要らない|求めない|依頼しない|お願いしません/.test(scope)) return false;
  const person = /(?:金さん|代表(?:本人)?|ご?本人)(?:自身)?(?:による|に|が|の|で|は|へ)(?!代わり)/;
  const action = /(?:承認|操作)(?:ボタン)?(?:を押す|していただく|する)?(?:こと)?(?:が|は|を|も)?(?:必要|必須|要る|要り(?!ません)|お願い|してください|待ち|頼む|依頼)/;
  const assigned = person.exec(scope);
  if (assigned && action.test(scope.slice(assigned.index).split(/グロボ|ふわ|担当者/)[0])) return true;
  return /(?:承認|操作)(?:ボタン)?(?:を|は|が)(?:金さん|代表|ご?本人)(?:に|が|の|で|へ)(?:お願い|必要|必須|依頼|行う|押す|担当|操作)/.test(scope)
    || /(?:金さん|代表|ご?本人).{0,24}(?:承認|操作)(?:ボタンを押して|して)(?:ください|いただ|もら)/.test(scope);
}

export function detectHumanInputReferences(text) {
  const clean = String(text ?? '').replace(/```[\s\S]*?(?:```|$)/g, ' ');
  const hits = [];
  for (const part of clean.split(/(?<=[。！？!?])|\n/)) {
    const sentence = part.trim();
    if (!sentence || /(?:事故#109|事故の説明|に分類された|に分類していた|と分類された|という(?:事故|分析|説明)|していた[。.]?$)/.test(sentence)) continue;
    if (/(?:金さんの入力|本人の入力|本人入力|金さんの作業)(?:は|が)?(?:不要|ありません|必要ありません)/.test(sentence)) continue;
    if (/(?:AI|015)\s*が.{0,20}(?:入力|実施|実行)(?:し(?:ます|た|ている)|する)/.test(sentence) && !/(?:本人入力|金さんの作業|本人の操作が必要)/.test(sentence)) continue;
    if (/^[「『].*[」』](?:$|[。.!！?？]|という|と(?:報告|説明|記載|書かれて))/s.test(sentence)) continue;
    const unquoted = sentence.replace(/「[^」]*」|『[^』]*』|\[棚卸し:\s*[^\]]+\]/g, '');
    if (loginAssignment(unquoted)) {
      hits.push({ kind: 'login-approval', match: unquoted.trim(), context: sentence, sentence });
      continue;
    }
    const assignments = [...unquoted.matchAll(/本人入力|本人の入力|金さんの入力|金さんの作業/g)];
    const counts = [...unquoted.matchAll(/[1-9]\d*\s*件/g)];
    const strong = assignments.some(a => counts.some(c => Math.max(a.index, c.index) - Math.min(a.index + a[0].length, c.index + c[0].length) <= 12))
      || (/(?:ください|お願いします|お願いする|いただけ)/.test(unquoted) && /本人入力|本人の入力|金さんの入力|金さんの作業|金さんが入力/.test(unquoted))
      || /AI\s*(?:が|は|では)\s*(?:入れない|入力できない).{0,20}(?:ため|ので|決まり)/.test(unquoted)
      || /(?:パスワード|コード|生年月日|同意|プロフィール|確認コード).*(?:本人入力です|本人入力。|金さんの作業です|金さんが入れます)[。.!！?？]?$/.test(unquoted);
    if (!strong && /分類|棚卸し|関門|真因|なぜ|設計|再発|事故|RT-|ゲート|検出|思い込|プッシュしない|出さない|0件|ゼロ|なし|無し/.test(unquoted)) continue;
    const match = /本人入力|本人の入力|金さんの入力|金さんが入れる|金さんの作業|金さんがすること|金さんが座ったら|AI\s*(?:が|は|では)\s*(?:入れない|入力できない)|ご本人の操作が必要|Claude\s*Code\s*(?:では|が|は)\s*(?:実行|操作|ログイン)できない|AI\s*(?:では|が)\s*ログインできない|\bneeds-login\b|本人の(?:認証|操作)が要る|金さんのリモート操作(?!は不要|が不要|は必要ありません)/i.exec(unquoted);
    if (match) hits.push({ match: match[0], context: sentence, sentence });
  }
  return hits;
}
function checkGroboRequest(route, caseId) {
  if (route.result !== 'failed') return 'グロボへの依頼を出さずに使えないと判断しています。tools/grobo-request.mjs --send で依頼を出してください';
  const refs = [...String(route.evidence ?? '').matchAll(/grobo-request:([\w-]+)(?![\w./\\-])/g)];
  if (refs.length !== 1) return 'evidence に grobo-request:<id> を1つ記載してください';
  let record;
  try { record = readRequest(refs[0][1]); }
  catch { return 'グロボへの依頼記録を確認できません'; }
  if (caseId && record.case !== caseId) return 'グロボへの依頼記録の案件が一致しません';
  if (['sent', 'relayed'].includes(record.status)) return 'グロボの返答待ち。本人への依頼はまだ出さない';
  if (record.status !== 'stopped') return 'グロボが止まった段の記録（stopped）が必要です';
}

export function checkInventoryItem(item, config, caseId) {
  const errors = [], warnings = [];
  if (!item || typeof item !== 'object') return { valid: false, errors: ['項目が不正です'], warnings, verdict: null };
  if (!Object.hasOwn(config, item.kind)) errors.push(`未知の種類: ${item.kind}`);
  if (!['ai', 'human'].includes(item.verdict)) errors.push('verdict は ai または human が必要です');
  if (item.verdict === 'human' && !String(item.humanReason || '').trim()) errors.push('humanReason が必要です');
  if (errors.length) return { valid: false, errors, warnings, verdict: item.verdict };
  if (item.kind === 'approval') {
    warnings.push('「本人入力」ではなく「承認待ち」と書くこと');
    return { valid: true, errors, warnings, verdict: item.verdict };
  }
  if (item.verdict === 'ai') return { valid: true, errors, warnings, verdict: 'ai' };
  const entries = Array.isArray(item.routes) ? item.routes : [];
  for (const required of config[item.kind]) {
    const matches = entries.filter(r => r?.id === required.id);
    if (matches.length !== 1) { errors.push(`未棚卸し：${required.id}`); continue; }
    const r = matches[0];
    if (required.id === 'grobo-request' && r.result !== 'ok') {
      const error = checkGroboRequest(r, caseId);
      if (error) errors.push(error);
    }
    if (r.result === 'ok') { errors.push(`AI 側でできる：${required.id}`); continue; }
    if (!['failed', 'unavailable'].includes(r.result)) { errors.push(`未棚卸し：${required.id}`); continue; }
    if (typeof r.evidence !== 'string' || r.evidence.trim().length < 10) errors.push(`経路 ${required.id}: evidence が10文字未満か不足`);
    if (typeof r.at !== 'string' || !/^\d{4}-\d\d-\d\dT/.test(r.at) || !Number.isFinite(Date.parse(r.at))) errors.push(`経路 ${required.id}: at（ISO時刻）が不正か不足`);
  }
  return { valid: !errors.length, errors, warnings, verdict: item.verdict };
}
export function checkInventory(inventory, routesConfig) {
  if (!inventory || typeof inventory !== 'object' || !Array.isArray(inventory.items) || !inventory.items.length) throw new Error('items は空でない配列が必要です');
  const results = inventory.items.map(item => ({ item, ...checkInventoryItem(item, routesConfig, inventory.case) }));
  const aiOk = results.filter(r => r.valid && r.verdict === 'ai');
  const humanOk = results.filter(r => r.valid && r.verdict === 'human');
  const invalid = results.filter(r => !r.valid);
  return { results, aiOk, humanOk, invalid, allValid: !invalid.length };
}
export function evaluateHumanInputText(text, { inventoryDir, routesConfig } = {}) {
  const dir = inventoryDir || resolveInventoryDir(), config = routesConfig || loadRoutesConfig();
  const hits = detectHumanInputReferences(text), tags = extractInventoryTags(text), violations = [];
  for (const hit of hits) {
    const localTags = extractInventoryTags(hit.sentence);
    const routes = hit.kind === 'login-approval' ? formatRoutes(findRoutes(hit.sentence, { kind: hit.kind })) : '';
    const advice = routes ? { routes } : {};
    const reason = message => routes ? message + '\n' + routes : message;
    if (!localTags.length) { violations.push({ code: 'NO_INVENTORY_TAG', ...advice, reason: reason('本人入力に分類する前に AI 側経路の棚卸しが要ります'), sentence: hit.sentence }); continue; }
    for (const tag of localTags) {
      try {
        if (!/^[\w-]+$/.test(tag.caseId) || !/^[\w-]+$/.test(tag.itemId)) throw new Error('タグの形式が不正');
        const inventory = JSON.parse(fs.readFileSync(path.join(dir, `${tag.caseId}.json`), 'utf8').replace(/^\uFEFF/, ''));
        if (inventory.case !== tag.caseId || !Array.isArray(inventory.items)) throw new Error('case または items が不正');
        const matches = inventory.items.filter(i => i.id === tag.itemId);
        if (matches.length !== 1) throw new Error('項目が存在しないか重複');
        if (hit.kind && matches[0].kind !== hit.kind) throw new Error(`棚卸しの種類は ${hit.kind} が必要です`);
        const result = checkInventoryItem(matches[0], config, tag.caseId);
        if (!result.valid || result.verdict !== 'human') throw new Error(result.errors.join('; ') || 'verdict が human ではありません');
      } catch (error) { violations.push({ code: 'INVALID_INVENTORY', tag, ...advice, sentence: hit.sentence, reason: reason(error.message) }); }
    }
  }
  return { detected: !!hits.length, hits, tags, violations };
}
