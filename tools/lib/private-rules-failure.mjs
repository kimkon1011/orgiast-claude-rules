import { constants } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';

export class SyncFailure extends Error {}

// 診断には固定語と検証済みの番号だけを使う。例外の message・code や stderr 自体は渡さない。
export function networkKind(error) {
  // Node の fetch は通信エラーを TypeError の cause に包む。
  for (let cause = error, depth = 0; cause && depth < 4; cause = cause.cause, depth++) {
    const code = typeof cause.code === 'string' ? cause.code : '';
    if (cause.name === 'TimeoutError' || /^(?:ETIMEDOUT|ESOCKETTIMEDOUT|UND_ERR_(?:CONNECT|HEADERS|BODY)_TIMEOUT)$/.test(code)) return 'timeout';
    if (/^(?:ENOTFOUND|EAI_AGAIN|EAI_NONAME)$/.test(code)) return 'dns';
    if (/^(?:ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|ENETDOWN)$/.test(code)) return 'connect';
    if (/^(?:ECONNRESET|ECONNABORTED|EPIPE|UND_ERR_SOCKET)$/.test(code)) return 'reset';
    if (/^(?:ERR_TLS_|ERR_SSL_|CERT_|UNABLE_TO_VERIFY_|UNABLE_TO_GET_ISSUER_|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN)/.test(code)) return 'tls';
  }
  return 'other';
}

export function processKind(result, network = false) {
  const { error, signal, status } = result;
  const kind = networkKind(error);
  // URL 内の名前をエラーと誤認しない。明示された拒否は通信エラーより優先する。
  const text = network ? (result.stderr?.toString() ?? '').replace(/https?:\/\/\S+/gi, '') : '';
  const http = text.match(/(?:returned error:|\bHTTP(?:\/\d(?:\.\d)?)?\s*[:=]?)\s*([1-5]\d\d)\b/i)?.[1];
  if (http?.startsWith('4')) return 'http-' + http;
  if (/\brejected\b|non-fast-forward|fetch first|protected branch|pre-receive hook declined/i.test(text) ||
      /permission (?:to .* )?denied|authentication failed|access denied|not authorized|forbidden/i.test(text) ||
      /could not read (?:username|password)|repository not found|write access .*not granted/i.test(text)) return 'rejected';
  // spawnSync の時間切れでは ETIMEDOUT と SIGTERM が同時に返る。
  if (kind === 'timeout') return kind;
  if (signal) return typeof signal === 'string' && Object.hasOwn(constants.signals, signal) ? signal : 'other';
  if (network) {
    if (http) return 'http-' + http;
    if (kind !== 'other') return kind;
    if (/timed? ?out|ETIMEDOUT|curl 28\b/i.test(text)) return 'timeout';
    if (/could not resolve (?:host|proxy)|name or service not known|temporary failure in name resolution|ENOTFOUND|EAI_AGAIN|curl [56]\b/i.test(text)) return 'dns';
    if (/failed to connect|could(?:n't| not) connect|connection refused|network is unreachable|ECONNREFUSED|curl 7\b/i.test(text)) return 'connect';
    if (/connection (?:was )?reset|ECONNRESET|broken pipe|empty reply from server|unexpected disconnect|remote end hung up|curl (?:52|55|56|92)\b/i.test(text)) return 'reset';
    if (/\b(?:SSL|TLS|schannel|OpenSSL|GnuTLS)|certificate (?:problem|verify failed)|curl (?:35|60)\b/i.test(text)) return 'tls';
  }
  return Number.isInteger(status) && status !== 0 ? 'exit-' + status : 'other';
}

export function failed(deps, reason, stage, kind) {
  const failure = new SyncFailure(reason);
  failure.diagnostic = { stage, kind };
  deps.onFailure?.(failure.diagnostic);
  return failure;
}

export function transient(error) {
  return error instanceof SyncFailure && /^(?:timeout|dns|connect|reset|tls|http-5\d\d)$/.test(error.diagnostic?.kind);
}

export async function waitToRetry(deps) {
  await (deps.sleep ?? sleep)(3000);
}

export async function retryRead(deps, read, beforeRetry) {
  try { return await read(); }
  catch (error) {
    if (!transient(error)) throw error;
    await waitToRetry(deps);
    beforeRetry?.();
    const result = await read();
    deps.onFailure?.(null);
    return result;
  }
}
