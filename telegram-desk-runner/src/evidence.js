import { sensitive } from './text.js';

export function validateContent(kind, content) {
  if (typeof content !== 'string' || !content.trim() || !['text', 'human', 'url'].includes(kind)) {
    throw new Error('証拠が必要です');
  }
  if (sensitive(content, { allowPath: kind === 'text' })) throw new Error('認証情報は成果物に含められません');
  if (kind === 'url') {
    if (!/^https:\/\/[^\s\\]+$/i.test(content) || !URL.canParse(content)) throw new Error('URLが不正です');
    const url = new URL(content);
    if (url.username || url.password) throw new Error('認証付きURLは無効です');
  }
}

// HTTP 境界だけで受け付けるランナーの照合記録。AI の出力からは転記しない。
export function verifiedReceipt({ kind, verification }) {
  const { verified, method, checkedAt } = verification ?? {};
  const methods = { text: ['text'], human: ['human'], url: ['https', 'drive'] };
  if (verified !== true || !Object.hasOwn(methods, kind) || !methods[kind].includes(method)
      || typeof checkedAt !== 'string' || !Number.isFinite(Date.parse(checkedAt))
      || new Date(checkedAt).toISOString() !== checkedAt) {
    throw new Error('照合記録が必要です');
  }
  return { verified, method, checkedAt };
}

export function validateSources(sources) {
  if (!Array.isArray(sources) || sources.length > 10
      || sources.some(s => typeof s !== 'string' || Array.from(s).length > 120 || sensitive(s))) {
    throw new Error('出力形式が違います');
  }
}
