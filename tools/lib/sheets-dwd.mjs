import os from 'node:os';
import dns from 'node:dns';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash, randomUUID } from 'node:crypto';
import { getDriveToken } from './drive-auth.mjs';
import { gwsFetch } from './gws-proxy.mjs';
import { withAbort } from './deadline-budget.mjs';

// Prefer IPv4 because a slow IPv6 route caused connection timeouts and deadline-watch exit 1 on this seat (2026-11-19).
dns.setDefaultResultOrder('ipv4first');

const API = 'https://sheets.googleapis.com/v4/spreadsheets';
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const GET_ROW_CHUNK_SIZE = 2_000;
const APPEND_LOCK_TTL_MS = 10 * 60_000;
const LEGACY_LOCK = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const activeReleases = new Set();
export async function releaseAppendLocks() {
  await Promise.allSettled([...activeReleases].map(release => release()));
}
function exitWriter(code) {
  const timer = setTimeout(() => process.exit(code), 10_000);
  releaseAppendLocks().finally(() => { clearTimeout(timer); process.exit(code); });
}
const terminateWriter = () => exitWriter(143);
const failedWriter = () => {
  console.error('uncaught exception during Sheets append');
  exitWriter(1);
};
function trackRelease(release) {
  if (!activeReleases.size) {
    process.once('SIGTERM', terminateWriter);
    // Respect a caller's own fatal-error handling (including check).
    if (!process.listenerCount('uncaughtException')) process.once('uncaughtException', failedWriter);
  }
  activeReleases.add(release);
  return () => {
    activeReleases.delete(release);
    if (!activeReleases.size) {
      process.off('SIGTERM', terminateWriter);
      process.off('uncaughtException', failedWriter);
    }
  };
}

function ownerInfo(value) {
  const [time, , host, pid] = String(value).split('|');
  const valid = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(time) && Number.isFinite(Date.parse(time));
  const identified = valid && /^[\p{L}\p{N}_.-]{1,255}$/u.test(host || '') && /^[1-9]\d{0,9}$/.test(pid || '') && +pid <= 0x7fffffff;
  return { acquiredAt: valid ? time : null, ageMs: valid ? Date.now() - Date.parse(time) : null,
    pc: identified ? host : null, pid: identified ? +pid : null };
}
function processGone(pid) {
  try { process.kill(pid, 0); return false; }
  catch (error) { return error.code === 'ESRCH'; }
}
export const quoteTab = (title) => `'${title.replaceAll("'", "''")}'`;

export function parseA1Range(range) {
  const text = String(range);
  let sheetTitle = null;
  let a1 = text;
  if (text.startsWith("'")) {
    let title = '';
    let i = 1;
    for (; i < text.length; i++) {
      if (text[i] !== "'") { title += text[i]; continue; }
      if (text[i + 1] === "'") { title += "'"; i++; continue; }
      if (text[i + 1] !== '!') throw new Error(`Invalid A1 range: ${range}`);
      sheetTitle = title;
      a1 = text.slice(i + 2);
      break;
    }
    if (sheetTitle === null) throw new Error(`Invalid A1 range: ${range}`);
  } else {
    const bang = text.indexOf('!');
    if (bang >= 0) {
      sheetTitle = text.slice(0, bang);
      a1 = text.slice(bang + 1);
    }
  }
  const [start, end = ''] = a1.split(':', 2);
  const match = /^([A-Za-z]+)(\d+)?$/.exec(start);
  if (!match) throw new Error(`Invalid A1 range: ${range}`);
  const endMatch = end ? /^([A-Za-z]+)(\d+)?$/.exec(end) : null;
  if (end && !endMatch) throw new Error(`Invalid A1 range: ${range}`);
  let columnIndex = 0;
  for (const char of match[1].toUpperCase()) columnIndex = columnIndex * 26 + char.charCodeAt(0) - 64;
  return {
    sheetTitle,
    columnIndex: columnIndex - 1,
    rowIndex: match[2] ? Number(match[2]) - 1 : 0,
    endColumn: endMatch?.[1].toUpperCase() ?? null,
    endRowIndex: endMatch?.[2] ? Number(endMatch[2]) - 1 : null,
  };
}

function columnLetters(columnCount) {
  let value = columnCount;
  let result = '';
  while (value > 0) {
    value--;
    result = String.fromCharCode(65 + (value % 26)) + result;
    value = Math.floor(value / 26);
  }
  return result;
}

export function rawCellData(value) {
  if (value === null || value === undefined || value === '') return {};
  if (typeof value === 'string') return { userEnteredValue: { stringValue: value } };
  if (typeof value === 'number' && Number.isFinite(value)) return { userEnteredValue: { numberValue: value } };
  if (typeof value === 'boolean') return { userEnteredValue: { boolValue: value } };
  return { userEnteredValue: { stringValue: String(value) } };
}

// Append's structural POST is not retried: an ambiguous response must be read back by id.
// GET, PUT, and idempotent values:batchUpdate wait and retry on 429/5xx responses and transient network failures.
export function createSheetsClient({ fetchImpl = gwsFetch, getToken = getDriveToken, sleep = (ms, signal) => delay(ms, undefined, { signal }), maxRetries = 5, max429Retries = 8, random = Math.random, timeoutMs = Number(process.env.DEADLINE_FETCH_TIMEOUT_MS) || 60_000, onStage = () => {}, signal, totalTimeoutMs, signalProvider, hostname = os.hostname(), isGone = processGone } = {}) {
  let token;
  let expires = 0;
  let relayRequiresStructuralWrites = false;
  const sheetIds = new Map();
  async function request(id, suffix = '', method = 'GET', body, { retryablePost = false, limitMs } = {}) {
    const timeout = limitMs ? Math.min(limitMs, totalTimeoutMs || Infinity) : totalTimeoutMs;
    const budget = timeout ? AbortSignal.timeout(timeout) : undefined;
    const parent = signalProvider?.() || signal;
    const requestBudget = parent && budget ? AbortSignal.any([parent, budget]) : parent || budget;
    return withAbort(requestBudget, () => perform(id, suffix, method, body, retryablePost, requestBudget));
  }
  async function perform(id, suffix, method, body, retryablePost, signal) {
    const timedSignal = () => signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
    try {
      if (!token || Date.now() >= expires) {
        const tokenSignal = timedSignal();
        onStage('token start (sheets)');
        try { token = await withAbort(tokenSignal, () => getToken({ scope: SCOPE, impersonate: 'kim@orgiast.jp', signal: tokenSignal })); }
        catch (primaryError) {
          tokenSignal.throwIfAborted();
          // Fallback: use 'drive' scope (supported by DWD proxy) instead of 'spreadsheets'
          try { token = await withAbort(tokenSignal, () => getToken({ scope: 'https://www.googleapis.com/auth/drive', impersonate: 'seisaku-team@orgiast.jp', signal: tokenSignal })); }
          catch (fallbackError) { throw new Error(`Sheets token failed: ${fallbackError.message}`, { cause: fallbackError.cause || primaryError }); }
        }
        onStage('token end (sheets)');
        expires = Date.now() + 50 * 60_000;
      }
      const retryableMethod = method === 'GET' || method === 'PUT' || retryablePost;
      const retryableStatuses = new Set([429, 500, 502, 503, 504]);
      const retryableNetworkCodes = new Set([
        'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET', 'ECONNRESET', 'ETIMEDOUT',
        'ECONNREFUSED', 'EAI_AGAIN', 'ENETUNREACH',
      ]);
      let retries = 0;
      let retries429 = 0;
      for (;;) {
        signal?.throwIfAborted();
        let response;
        const requestSignal = timedSignal();
        try {
          response = await withAbort(requestSignal, () => fetchImpl(`${API}/${encodeURIComponent(id)}${suffix}`, {
            method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            ...(body ? { body: JSON.stringify(body) } : {}), signal: requestSignal,
          }));
        } catch (error) {
          if (signal?.aborted) throw error;
          const retryableError = (error?.name === 'TypeError' && error?.message === 'fetch failed')
            || error?.name === 'AbortError'
            || error?.name === 'TimeoutError'
            || /aborted due to timeout/i.test(error?.message || '')
            || retryableNetworkCodes.has(error?.code)
            || retryableNetworkCodes.has(error?.cause?.code);
          if (!retryableMethod || !retryableError || retries >= maxRetries) throw error;
          await withAbort(signal, () => sleep(Math.min(2_000 * (2 ** retries), 60_000), signal));
          retries++;
          continue;
        }
        if (response.ok) return await withAbort(requestSignal, () => response.json());
        const is429 = response.status === 429;
        const retryLimitReached = is429 ? retries429 >= max429Retries : retries >= maxRetries;
        if (!retryableMethod || !retryableStatuses.has(response.status) || retryLimitReached) {
          throw new Error(`Sheets ${method} HTTP ${response.status}`);
        }
        const retryAfter = response.headers?.get?.('Retry-After');
        const retryAfterSeconds = retryAfter === null || retryAfter === undefined || retryAfter === '' ? NaN : Number(retryAfter);
        const hasRetryAfter = Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0;
        const delay = hasRetryAfter
          ? Math.min(retryAfterSeconds * 1_000, 60_000)
          : Math.min(2_000 * (2 ** (is429 ? retries429 : retries)), 60_000) + (is429 ? Math.floor(random() * 1_001) : 0);
        await withAbort(signal, () => sleep(delay, signal));
        if (is429) retries429++;
        else retries++;
      }
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError' || error?.name === 'TimeoutError' || /aborted due to timeout/i.test(error?.message || '')) {
        throw new Error(`Sheets ${method} fetch failed: ${error.message}`, { cause: error });
      }
      throw error;
    }
  }
  const metadata = (id) => request(id, '?fields=spreadsheetId,spreadsheetUrl,sheets(properties)');
  const getValues = async (id, range, valueRenderOption = 'UNFORMATTED_VALUE') => (await request(id, `/values/${encodeURIComponent(range)}?valueRenderOption=${encodeURIComponent(valueRenderOption)}`)).values ?? [];
  const isPayloadTooLarge = (error) => {
    for (let current = error, depth = 0; current && depth < 5; current = current.cause, depth++) {
      if (current.status === 413 || current.code === 413 || /\b(?:HTTP\s*)?413\b/i.test(current.message || '')) return true;
    }
    return false;
  };
  const get = async (id, range, valueRenderOption = 'UNFORMATTED_VALUE') => {
    try { return await getValues(id, range, valueRenderOption); }
    catch (error) {
      if (!isPayloadTooLarge(error)) throw error;
      const originalError = error;
      let meta;
      const getMeta = async () => meta ??= await metadata(id);
      const text = String(range);
      let tabOnlyTitle = null;
      if (text.startsWith("'")) {
        let title = '';
        for (let i = 1; i < text.length; i++) {
          if (text[i] !== "'") { title += text[i]; continue; }
          if (text[i + 1] === "'") { title += "'"; i++; continue; }
          if (i === text.length - 1 || (text[i + 1] === '!' && i + 2 === text.length)) tabOnlyTitle = title;
          break;
        }
      } else if (!text.includes('!') || text.endsWith('!')) {
        const candidate = text.endsWith('!') ? text.slice(0, -1) : text;
        const candidateMeta = await getMeta();
        if (candidate && candidateMeta.sheets?.some(sheet => sheet.properties?.title === candidate)) tabOnlyTitle = candidate;
      }
      let startRow;
      let endRow;
      let tabPrefix;
      let startColumn;
      let endColumn;
      if (tabOnlyTitle !== null) {
        const tab = (await getMeta()).sheets?.find(sheet => sheet.properties?.title === tabOnlyTitle)?.properties;
        if (!tab || !Number.isInteger(tab.gridProperties?.rowCount) || !Number.isInteger(tab.gridProperties?.columnCount)) {
          throw new Error(`Cannot resolve grid size for 413 range: ${range}`, { cause: originalError });
        }
        startRow = 1;
        endRow = tab.gridProperties.rowCount;
        tabPrefix = `${quoteTab(tabOnlyTitle)}!`;
        startColumn = 'A';
        endColumn = columnLetters(tab.gridProperties.columnCount);
      } else {
        const parsed = parseA1Range(range);
        startRow = parsed.rowIndex + 1;
        endRow = parsed.endRowIndex === null ? null : parsed.endRowIndex + 1;
        if (endRow === null) {
          const currentMeta = await getMeta();
          const tab = parsed.sheetTitle === null && currentMeta.sheets?.length === 1
            ? currentMeta.sheets[0]?.properties
            : currentMeta.sheets?.find(sheet => sheet.properties?.title === parsed.sheetTitle)?.properties;
          if (!tab || !Number.isInteger(tab.gridProperties?.rowCount)) {
            throw new Error(`Cannot resolve row count for 413 range: ${range}`, { cause: originalError });
          }
          endRow = tab.gridProperties.rowCount;
        }
        tabPrefix = parsed.sheetTitle === null ? '' : `${quoteTab(parsed.sheetTitle)}!`;
        startColumn = columnLetters(parsed.columnIndex + 1);
        endColumn = parsed.endColumn ?? startColumn;
      }
      if (endRow < startRow) return [];
      const readChunk = async (firstRow, lastRow) => {
        const chunkRange = `${tabPrefix}${startColumn}${firstRow}:${endColumn}${lastRow}`;
        try {
          const chunk = await getValues(id, chunkRange, valueRenderOption);
          return [...chunk, ...Array.from({ length: lastRow - firstRow + 1 - chunk.length }, () => [])];
        }
        catch (chunkError) {
          if (!isPayloadTooLarge(chunkError)) throw chunkError;
          if (firstRow === lastRow) throw originalError;
          const middle = Math.floor((firstRow + lastRow) / 2);
          return [...await readChunk(firstRow, middle), ...await readChunk(middle + 1, lastRow)];
        }
      };
      const rows = [];
      for (let firstRow = startRow; firstRow <= endRow; firstRow += GET_ROW_CHUNK_SIZE) {
        const lastRow = Math.min(firstRow + GET_ROW_CHUNK_SIZE - 1, endRow);
        rows.push(...await readChunk(firstRow, lastRow));
      }
      while (rows.length && rows.at(-1).every(value => value === '' || value === undefined)) rows.pop();
      return rows;
    }
  };
  const isRelayRejection = (error) => {
    for (let e = error, depth = 0; e && depth < 5; e = e.cause, depth++) {
      const statusValues = [e?.status, e?.code].filter(value => value !== undefined && value !== null);
      const details = [...statusValues, e?.message, e?.responseBody]
        .filter(value => value !== undefined && value !== null).join('\n');
      const hasRelayMarker = /channel gws:|GWS request rejected|allowlist/i.test(details);
      const has403 = /\b403\b/.test(details);
      const has400 = /\b400\b/.test(details);
      const hasHttpStatus = statusValues.some(value => /^\d{3}$/.test(String(value)));
      if (hasRelayMarker && (has403 || has400 || !hasHttpStatus)) return true;
    }
    return false;
  };
  async function resolveSheetId(id, sheetTitle) {
    if (!sheetIds.has(id)) {
      const meta = await metadata(id);
      sheetIds.set(id, new Map((meta.sheets || []).map((sheet) => [sheet.properties.title, sheet.properties])));
    }
    const byTitle = sheetIds.get(id);
    const resolved = sheetTitle === null && byTitle.size === 1 ? byTitle.values().next().value : byTitle.get(sheetTitle);
    if (resolved === undefined) throw new Error(`Sheet not found in spreadsheet metadata: ${sheetTitle ?? '(unspecified)'}`);
    return resolved;
  }
  const cellRows = (rows) => rows.map((row) => ({ values: row.map(rawCellData) }));
  async function structuralWrite(id, conversions) {
    const requests = [];
    for (const { range, rows } of conversions) {
      const parsed = parseA1Range(range);
      const { sheetId } = await resolveSheetId(id, parsed.sheetTitle);
      requests.push({ updateCells: { start: { sheetId, rowIndex: parsed.rowIndex, columnIndex: parsed.columnIndex }, rows: cellRows(rows), fields: 'userEnteredValue' } });
    }
    return request(id, ':batchUpdate', 'POST', { requests }, { retryablePost: true });
  }
  async function withStructuralFallback(valuesWrite, structural) {
    if (relayRequiresStructuralWrites) return structural();
    try { return await valuesWrite(); }
    catch (error) {
      if (!isRelayRejection(error)) throw error;
      relayRequiresStructuralWrites = true;
      return structural();
    }
  }
  async function readLocks(id, limitMs) {
    const meta = await request(id, '?fields=developerMetadata,sheets.developerMetadata', 'GET', undefined, { limitMs });
    return [...(meta.developerMetadata || []), ...(meta.sheets || []).flatMap(s => s.developerMetadata || [])];
  }
  async function appendLocks(id) {
    const tabs = (await metadata(id)).sheets.map(s => s.properties);
    const locks = await readLocks(id);
    return tabs.flatMap(({ sheetId, title }) => {
      const lock = locks.find(l => l.metadataKey === `orgiast.append.lock.v1.${sheetId}` && l.location?.sheetId === sheetId);
      return lock ? [{ tab: title, ...ownerInfo(lock.metadataValue) }] : [];
    });
  }
  function protect(id, lock) {
    let cleanup;
    // Independent of a cancelled request budget. Match the complete owner,
    // including the random nonce, even if a successor has acquired the tab.
    const release = () => cleanup ??= (async () => {
      const budget = AbortSignal.timeout(8000);
      try {
        await withAbort(budget, () => perform(id, ':batchUpdate', 'POST', {
          requests: [deleteOwnedLock(lock)],
        }, true, budget));
      } catch {
        console.error('append lock cleanup unconfirmed');
      }
    })();
    return { lock, release, forget: trackRelease(release) };
  }
  async function acquireAppendLock(id, sheetId) {
    const metadataId = (createHash('sha256').update(`orgiast-append-v1:${id}:${sheetId}`).digest().readUInt32BE(0) & 0x7fffffff) || 1;
    const metadataKey = `orgiast.append.lock.v1.${sheetId}`;
    let legacyValue, firstSeen;
    const maxWaits = 5;
    let triedReclaim = false;
    let attempt = 0;
    while (attempt <= maxWaits) {
      const lock = { metadataId, metadataKey, metadataValue: `${new Date(Date.now()).toISOString()}|${randomUUID()}|${hostname}|${process.pid}|v2`, location: { sheetId }, visibility: 'DOCUMENT' };
      const guard = protect(id, lock);
      try {
        await request(id, ':batchUpdate', 'POST', { requests: [
          { createDeveloperMetadata: { developerMetadata: lock } },
        ] });
        return guard;
      } catch (error) {
        const duplicate = error.message === 'Sheets POST HTTP 400';
        // A lost create response (including a duplicate response from a
        // relay) is safe to adopt only with this attempt's complete nonce.
        let current;
        try {
          // Don't hold a possibly successful create through minutes of GET retries.
          current = (await readLocks(id, 15000)).find(item => item.metadataId === metadataId);
        } catch (lookupError) {
          await guard.release();
          guard.forget();
          throw duplicate ? lookupError : error;
        }
        if (current?.metadataKey === metadataKey && current.location?.sheetId === sheetId
            && current.metadataValue === lock.metadataValue) return guard;
        if (!duplicate) await guard.release();
        guard.forget();
        if (!duplicate) throw error;
        if (!current) {
          // The owner may have released between rejection and lookup.
          if (attempt === maxWaits) break;
          const parent = signalProvider?.() || signal;
          await withAbort(parent, () => sleep(250 * 2 ** attempt, parent));
          attempt++;
          continue;
        }
        if (current.metadataKey !== lock.metadataKey || current.location?.sheetId !== sheetId) throw new Error(`append metadata ID collision: ${metadataId}`);
        const value = current.metadataValue;
        const owner = ownerInfo(value);
        let acquired = Date.parse(owner.acquiredAt);
        // A UUID alone may still belong to a running old client. Give it a
        // full lease from first sight, then recheck the same UUID before deletion.
        if (LEGACY_LOCK.test(value)) {
          if (!legacyValue) { legacyValue = value; firstSeen = Date.now(); }
          if (legacyValue === value) acquired = firstSeen;
        }
        const remaining = acquired + APPEND_LOCK_TTL_MS - Date.now();
        const gone = owner.pc?.toLowerCase() === hostname.toLowerCase() && isGone(owner.pid);
        if ((remaining <= 0 || gone) && !triedReclaim) {
          const result = await request(id, ':batchUpdate', 'POST', { requests: [deleteOwnedLock(current)] });
          if (result.replies?.at(-1)?.deleteDeveloperMetadata?.deletedDeveloperMetadata?.length === 1) {
            console.error(`reclaimed stale append lock: ${metadataId}`);
          }
          // Even a zero-match delete may race a replacement. Always acquire
          // through create, with one bounded extra try for a last-attempt race.
          triedReclaim = true;
          continue;
        }
        if (attempt === maxWaits) {
          const seconds = Number.isFinite(remaining) ? Math.max(0, Math.ceil(remaining / 1000)) : null;
          const minutes = Math.max(1, Math.ceil((seconds ?? 60) / 60));
          throw new Error(`append lock busy: ${metadataId} PC=${owner.pc ?? '?'} 取得=${owner.acquiredAt ?? '?'} 残り=${seconds ?? '?'}秒 ${minutes}分後に再実行`);
        }
        // Back off across a normal writer's tail read. Wake at expiry if
        // sooner. UUID-only clients require a full observed lease.
        const backoff = Math.min(1000 * 2 ** attempt, 15000);
        const wait = attempt === maxWaits - 1 && remaining > 0 && value === legacyValue
          ? remaining : remaining > 0 ? Math.min(remaining, backoff) : backoff;
        const parent = signalProvider?.() || signal;
        await withAbort(parent, () => sleep(wait, parent));
        attempt++;
      }
    }
    throw new Error(`append lock contention: ${metadataId} PC=? 取得=? 残り=?秒 1分後に再実行`);
  }
  const deleteOwnedLock = lock => ({ deleteDeveloperMetadata: { dataFilter: { developerMetadataLookup: {
    metadataId: lock.metadataId, metadataKey: lock.metadataKey, metadataValue: lock.metadataValue,
  } } } });
  // values.append detects a logical table, not a fixed starting column. Lock
  // the tab across PCs, read the next row, then update at A without inserting
  // rows. Existing row numbers stay stable for concurrent status updates.
  const append = async (id, range, rows) => {
    const parsed = parseA1Range(range);
    if (parsed.columnIndex !== 0) throw new Error(`append requires range starting at column A: ${range}`);
    if (!Array.isArray(rows) || !rows.length || rows.some(row => !Array.isArray(row) || !row.some(v => v !== '' && v != null))) {
      throw new Error('append requires nonempty rows');
    }
    const updatedColumns = Math.max(...rows.map(row => row.length));
    if (parsed.endColumn && updatedColumns > parseA1Range(parsed.endColumn).columnIndex + 1) {
      throw new Error(`append row exceeds range width: ${range}`);
    }
    const resolved = await resolveSheetId(id, parsed.sheetTitle);
    if (!Number.isInteger(resolved.sheetId) || !Number.isInteger(resolved.gridProperties?.rowCount)) throw new Error('append requires sheetId and grid rowCount metadata');
    const tabPrefix = quoteTab(resolved.title);
    let startIndex = 0;
    let lastCol = resolved.gridProperties.columnCount ? columnLetters(resolved.gridProperties.columnCount) : 'ZZZ';
    // A hint only. Never use cached grid bounds to limit the final tail read.
    // Tiny grids fit in one locked probe plus the tail.
    let high = resolved.gridProperties.rowCount;
    async function probe() {
      while (startIndex < high) {
        const mid = Math.ceil((startIndex + high) / 2);
        const values = await get(id, `${tabPrefix}!A${mid}:${lastCol}${mid}`, 'FORMULA');
        if (values[0]?.some(value => value !== '' && value != null)) startIndex = mid;
        else high = mid - 1;
      }
    }
    if (high > 2) await probe();
    const guard = await acquireAppendLock(id, resolved.sheetId);
    const { lock } = guard;
    let committed = false;
    try {
      const meta = await metadata(id);
      const grid = meta.sheets.find(s => s.properties.sheetId === resolved.sheetId)?.properties.gridProperties;
      if (!Number.isInteger(grid?.rowCount)) throw new Error('append requires grid rowCount metadata');
      const rowCount = grid.rowCount;
      resolved.gridProperties = grid;
      lastCol = grid.columnCount ? columnLetters(grid.columnCount) : 'ZZZ';
      startIndex = Math.min(startIndex, rowCount);
      high = Math.min(high, rowCount);
      await probe();
      // Gaps can hide later rows. Values omits trailing blanks only.
      while (startIndex < rowCount) {
        const tail = await get(id, `${tabPrefix}!A${startIndex + 1}:${lastCol}${rowCount}`, 'FORMULA');
        if (!tail.length) break;
        startIndex += tail.length;
      }
      const endIndex = startIndex + rows.length;
      const requests = [];
      if (endIndex > rowCount) {
        requests.push({ appendDimension: { sheetId: resolved.sheetId, dimension: 'ROWS', length: endIndex - rowCount } });
      }
      requests.push({ updateCells: { start: { sheetId: resolved.sheetId, rowIndex: startIndex, columnIndex: 0 }, rows: cellRows(rows), fields: 'userEnteredValue' } });
      // Write and release commit together. Do not retry an ambiguous POST: the
      // next writer may already own the tab and be using the newly appended rows.
      requests.push(deleteOwnedLock(lock));
      // A suspended writer may have lost its lease during the allocation read.
      if (Date.now() - Date.parse(lock.metadataValue.split('|')[0]) >= APPEND_LOCK_TTL_MS) {
        throw new Error(`append lock expired before write: ${lock.metadataId}`);
      }
      const written = await request(id, ':batchUpdate', 'POST', { requests });
      if (written.replies?.at(-1)?.deleteDeveloperMetadata?.deletedDeveloperMetadata?.length !== 1) throw new Error('append lock release was not confirmed; reconcile before retrying');
      committed = true;
    } finally {
      if (!committed) await guard.release();
      guard.forget();
    }
    const after = await get(id, `${tabPrefix}!A${startIndex + 1}:${lastCol}`);
    const normalize = row => {
      const values = row.map(value => {
        const raw = rawCellData(value).userEnteredValue;
        return raw ? raw.stringValue ?? raw.numberValue ?? raw.boolValue : '';
      });
      while (values.length && values.at(-1) === '') values.pop();
      return JSON.stringify(values);
    };
    const expected = rows.map(normalize);
    const matches = [];
    for (let start = 0; start <= after.length - rows.length; start++) {
      if (expected.every((value, i) => normalize(after[start + i] || []) === value)) matches.push(start);
    }
    // A later writer can append before our read-back. Locate the actual rows;
    // never claim that our write is the last N rows or replay an uncertain POST.
    if (matches.length !== 1) throw new Error('append read-back ambiguous or mismatched; reconcile by ID before retrying');
    const first = startIndex + 1 + matches[0]; // 1-based
    const last = first + rows.length - 1;
    const updatedRange = `${tabPrefix}!A${first}:${columnLetters(updatedColumns)}${last}`;
    if (parseA1Range(updatedRange).columnIndex !== 0) throw new Error('append updatedRange must start at column A');
    return { spreadsheetId: id, updates: { spreadsheetId: id, updatedRange, updatedRows: rows.length, updatedColumns } };
  };
  // PUT overwrites the same range with the same values, so retrying the write is idempotent.
  const update = (id, range, rows) => withStructuralFallback(
    () => request(id, `/values/${encodeURIComponent(range)}?valueInputOption=RAW`, 'PUT', { range, majorDimension: 'ROWS', values: rows }),
    () => structuralWrite(id, [{ range, rows }]),
  );
  // Batch updates overwrite the same ranges with the same values, so POST is idempotent on this route.
  const batchUpdate = (id, data) => withStructuralFallback(
    () => request(id, '/values:batchUpdate', 'POST', { valueInputOption: 'RAW', data }, { retryablePost: true }),
    () => structuralWrite(id, data.map(({ range, values }) => ({ range, rows: values }))),
  );
  async function ensure(id, title, header) {
    const meta = await metadata(id);
    let tab = meta.sheets?.find((s) => s.properties.title === title)?.properties;
    if (!tab) {
      const sheetId = Math.max(0, ...meta.sheets.map((s) => s.properties.sheetId)) + 1;
      const result = await request(id, ':batchUpdate', 'POST', { requests: [
        { addSheet: { properties: { sheetId, title, gridProperties: { frozenRowCount: 1, columnCount: header.length } } } },
        { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows: [{ values: header.map((value) => ({ userEnteredValue: { stringValue: value } })) }], fields: 'userEnteredValue' } },
      ] });
      tab = result.replies[0].addSheet.properties;
    } else if (tab.gridProperties?.frozenRowCount !== 1) {
      // Self-heal: a dragged freeze line (seen at 67 rows, 2026-10-15) makes the tab unscrollable.
      await request(id, ':batchUpdate', 'POST', { requests: [
        { updateSheetProperties: { properties: { sheetId: tab.sheetId, gridProperties: { frozenRowCount: 1 } }, fields: 'gridProperties.frozenRowCount' } },
      ] });
    }
    const range = `${quoteTab(title)}!A1:${columnLetters(header.length)}1`;
    const existing = await get(id, range);
    if (!existing.length) await request(id, `/values/${encodeURIComponent(range)}?valueInputOption=RAW`, 'PUT', { range, majorDimension: 'ROWS', values: [header] });
    else if (existing[0].length < header.length || header.some((cell, i) => String(existing[0][i] ?? '') !== String(cell ?? ''))) {
      throw new Error('Output tab header mismatch; no rows changed');
    }
    return tab;
  }
  return { metadata, get, appendLocks, append, update, batchUpdate, ensure };
}
const client = createSheetsClient();
export const sheetsMetadata = client.metadata;
export const sheetsGet = client.get;
export const sheetsAppend = client.append;
export const ensureSheetTab = client.ensure;
