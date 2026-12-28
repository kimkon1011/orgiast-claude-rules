import { readImage, tooLarge, expired, wrongType, forbidden, invalidIndex, unavailable } from '../src/images.js';
import { setTimeout as sleep } from 'node:timers/promises';

export class ApiError extends Error {
  constructor(status) {
    super('窓口が操作を拒否しました');
    this.status = status;
  }
}

export function createClient({ endpoint, secret, fetch = globalThis.fetch, retryMs = 2000 }) {
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password || !secret?.trim()) {
    throw new Error('窓口の設定が不正です');
  }
  const wakeUrl = new URL('wake', url);
  return async function call(op, args = {}, signal) {
    const body = JSON.stringify({ ...args, op });
    let delay = retryMs;
    for (;;) {
      signal?.throwIfAborted();
      try {
        const timeout = AbortSignal.timeout(op === 'attachment' ? 35_000 : 10_000);
        const response = await fetch(op === 'wake' ? wakeUrl : url, {
          method: 'POST', body, redirect: 'error', signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
          headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' },
        });
        if (op === 'attachment') {
          if (!response.ok) {
            const { error } = await response.json();
            return { error:[tooLarge,expired,wrongType,forbidden,invalidIndex].includes(error) ? error : unavailable };
          }
          return await readImage(response,response.headers.get('content-type'));
        }
        if (response.ok) {
          const result = await response.json();
          if (op === 'wake') return { version:typeof result?.version === 'string' ? result.version : null,
            ...(typeof result?.cmd === 'string' ? { cmd:result.cmd } : {}) };
          return result;
        }
        await response.body?.cancel();
        if (op.startsWith('cmd') || response.status < 500 && ![408, 429].includes(response.status)) throw new ApiError(response.status);
      } catch (error) {
        if (op === 'attachment') return { error:unavailable };
        if (op.startsWith('cmd') || error instanceof ApiError) throw error;
      }
      // 印の障害で定期的なDB確認まで止めない。
      if (op === 'wake') return { version: null };
      // 台帳の取得だけのために共有DBを再度起こさない。次の scan が同じ位置から再開する。
      if (op === 'changes') throw new Error('変更の取得に失敗しました');
      await sleep(delay, undefined, { signal });
      delay = Math.min(10_000, delay * 2);
    }
  };
}
