// 送信の直前に本文から外す社内用の印（本人限定の印・手間チェックの記録）と、その外し方。
// 承認の照合（send-context）と送信前の検査（handback-guard・tema-check）が、同じ外し方を一か所で共有する。
// 配布対象の入口から読まれるので、検査本体の重い依存は持たせない（形を変えるときは検査側の試験も回す）。
import { HUMAN_ONLY_TAG } from './handback-patterns.mjs';

export const TEMA_BLOCK_RE = /\[TEMA-CHECK\]([\s\S]*?)\[\/TEMA-CHECK\]/i;
export function stripTemaRecord(text) { return String(text ?? '').replace(TEMA_BLOCK_RE, '').replace(/\n{3,}/g, '\n\n'); }
export function stripHumanOnly(text) { return stripTemaRecord(String(text ?? '').replace(HUMAN_ONLY_TAG, '')); }
