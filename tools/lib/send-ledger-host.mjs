import fs from 'node:fs';
import { keyservePcId } from '../keyserve-auth.mjs';
import { driveDeps } from '../order-pickup-watch.mjs';

function seatMatches(pc) {
  const fleet = JSON.parse(fs.readFileSync(new URL('../../fleet-pc-map.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
  const row = fleet[pc] ?? Object.values(fleet).find(entry =>
    [entry.hostname, ...(entry.aliases ?? [])].some(name => name && name.toLowerCase() === pc.toLowerCase()));
  const names = [row?.remoteName, ...(row?.aliases ?? [])];
  return id => /^\d{3}$/.test(id) && names.some(name => name?.match(/\d+/g)?.includes(id));
}

export async function checkLedgerHost({ hostPC, fallbackHosts = [], hostStaleMinutes },
  { pc, drive = driveDeps, now = Date.now() }) {
  const matches = seatMatches(pc);
  if (matches(hostPC)) return { host: hostPC };

  let modifiedMs;
  try {
    const latest = await (await drive()).read(`latest-order-poll-${hostPC}.md`);
    if (!latest.missing) modifiedMs = latest.modifiedMs;
  } catch { /* Drive が読めない場合は代行不可。 */ }
  const valid = Number.isFinite(modifiedMs) && modifiedMs > 0 && modifiedMs <= now;
  const heartbeatAt = valid ? new Date(modifiedMs).toISOString() : null;
  const age = valid ? Math.floor((now - modifiedMs) / 60_000) : null;
  const detail = `ホスト${hostPC}の心拍: ${valid ? `${heartbeatAt}（${age}分前）` : '取得不能'}`;
  const fallback = fallbackHosts.find(matches);
  if (fallback && valid && Number.isFinite(hostStaleMinutes) && hostStaleMinutes > 0 && age >= hostStaleMinutes) {
    return { host: fallback, heartbeatAt, reason: `${detail}。心拍が${hostStaleMinutes}分以上古いため予備ホスト${fallback}が代行します。` };
  }
  throw Error(`台帳の更新・送信はホストPC ${hostPC} で実行してください。他の席はrequestを使用します。${detail}。予備ホストは ${fallbackHosts.join(', ') || 'なし'}`);
}

export async function assertLedgerHost(home, cfg) {
  const result = await checkLedgerHost(cfg, { pc: keyservePcId(home) });
  if (result.reason) console.error(result.reason);
  return result;
}
