import fs from 'node:fs';
import os from 'node:os';

// Resolve from this module's repository, independent of the caller's cwd.
export function resolvePcNumber({ env = process.env, hostname = os.hostname(), mapPath = new URL('../../fleet-pc-map.json', import.meta.url) } = {}) {
  const override = String(env.ORGIAST_PC_NUMBER || '').replace(/[^0-9]/g, '');
  if (override) return override;
  const host = String(hostname).toLowerCase();
  try {
    const map = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
    for (const [key, entry] of Object.entries(map)) {
      if (key.startsWith('_') || !entry || typeof entry !== 'object') continue;
      const names = [entry.hostname, ...(Array.isArray(entry.aliases) ? entry.aliases : [])];
      if (!names.some(name => typeof name === 'string' && name.toLowerCase() === host)) continue;
      for (const name of [entry.remoteName, entry.sheetName, key]) {
        const number = typeof name === 'string' && name.match(/(?:作業|カフェ)用(\d{3})/);
        if (number) return number[1];
      }
      if (typeof entry.titleLabel === 'string' && /^[A-Za-z][A-Za-z0-9-]{1,15}$/.test(entry.titleLabel)) return entry.titleLabel;
    }
  } catch { /* Missing or invalid map still permits hostname fallback. */ }
  const nameStr = String(hostname);
  const conventionName = nameStr.match(/(?:作業|カフェ)用(\d{3})/);
  if (conventionName) return conventionName[1];
  const hostnameDigits = nameStr.match(/^(\d{3})(?!\d)/);
  if (hostnameDigits) return hostnameDigits[1];
  return '';
}

// enabled は全台への適用。false のときも pcs に列挙した端末は対象。
export function pcSelected(config, options) {
  const titleLabel = /^[A-Za-z][A-Za-z0-9-]{1,15}$/;
  const { enabled = false, pcs = [] } = config;
  if (typeof enabled !== 'boolean' || !Array.isArray(pcs) || !pcs.every(pc =>
    typeof pc === 'string' ? /^\d{3}$/.test(pc) || titleLabel.test(pc)
      : Number.isInteger(pc) && pc >= 0 && pc <= 999)) return false;
  if (enabled || !pcs.length) return enabled;
  const pc = resolvePcNumber(options);
  if (titleLabel.test(pc)) return pcs.includes(pc);
  return /^\d{1,3}$/.test(pc) && pcs.some(value => Number(value) === Number(pc));
}
