/**
 * CC モデルポリシー。
 * グロボが起動する claude -p のモデルを検証・記録する。
 * 既定 opus（基本）、fable 可。kind: routine（定型・単純な処理）と model: haiku の明示は haiku を通す。
 * sonnet は opus が切り出した簡単な作業だけで、reason 10 文字以上が必要。
 * （RULES-MASTER「Claude Codeのセッションはopusを基本にする」6、2026-12-10 21:58）
 */
import fs from 'node:fs';
import path from 'node:path';

/** 許可するモデル名。sonnet・haiku は制限付き。 */
const ALLOWED = new Set(['opus', 'fable', 'sonnet', 'haiku']);

/** 既定モデル。 */
export const DEFAULT_MODEL = 'opus';

/** 定型・単純な処理（kind: routine）の既定モデル。 */
export const ROUTINE_MODEL = 'haiku';

/** 理由が必要なモデル名のリスト（前方一致）。 */
const REASON_REQUIRED = ['sonnet'];

/**
 * モデルを解決する。
 * @param {{model?:string, reason?:string, kind?:string}} opts
 * @returns {{model:string, reason:string, rejected:boolean}}
 */
export function resolveModel({ model, reason, kind } = {}) {
  const k = String(kind ?? '').toLowerCase().trim();
  const m = String(model ?? '').toLowerCase().trim() || (k === 'routine' ? ROUTINE_MODEL : DEFAULT_MODEL);
  const r = String(reason ?? '').trim();

  if (!ALLOWED.has(m)) {
    return { model: m, reason: r, rejected: true };
  }

  if (REASON_REQUIRED.some((n) => m.startsWith(n))) {
    const rejected = r.length < 10;
    return { model: m, reason: r, rejected };
  }

  return { model: m, reason: r, rejected: false };
}

/**
 * ログファイルへのモデル使用記録を1行追記する。
 * @param {{file?:string, model:string, reason?:string, pc?:string, caseDir?:string, now?:number|string}} opts
 */
export function logModelUsage({
  file,
  model,
  reason = '',
  pc = '',
  caseDir = '',
  now = Date.now(),
} = {}) {
  const ts = typeof now === 'number' ? new Date(now).toISOString() : new Date(now).toISOString();
  const line = JSON.stringify({ ts, pc, model, reason, case: caseDir }) + '\n';
  if (file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, line, 'utf8');
  }
}