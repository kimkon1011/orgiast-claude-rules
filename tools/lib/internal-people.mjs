import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const internalPeopleFile = home => path.join(home, '.claude', 'state', 'internal-people.json');

// Never turn display names, domains, or a list of recipients into a single address.
export function normalizePeopleEmail(value) {
  if (typeof value !== 'string') return '';
  const address = value.normalize('NFKC').trim().toLowerCase();
  return /^[^\s@<>,;]+@[^\s@<>,;]+$/u.test(address) ? address : '';
}

// Only recipient headers may have a display name. Never parse one from a sheet cell.
export function singlePeopleMailbox(value) {
  if (typeof value !== 'string') return '';
  const raw = value.normalize('NFKC').trim();
  return normalizePeopleEmail(raw.match(/^[^<>@\r\n]*<([^<>]+)>$/u)?.[1] ?? raw);
}

export function loadInternalPeopleEmails({ home = os.homedir(), now = new Date(), file } = {}) {
  try {
    // Tests with no fixture must never consult the operator's actual address list.
    if (process.env.NODE_TEST_CONTEXT && file == null && process.env.ORGIAST_INTERNAL_PEOPLE_FILE == null
        && home === os.homedir()) return new Set();
    const source = file ?? process.env.ORGIAST_INTERNAL_PEOPLE_FILE ?? internalPeopleFile(home);
    const snapshot = JSON.parse(fs.readFileSync(source, 'utf8'));
    const { version, listUpdatedAt, emails } = snapshot;
    if (version !== 1 || !Array.isArray(emails) || typeof listUpdatedAt !== 'string'
        || !/^\d{4}-\d{2}-\d{2}$/.test(listUpdatedAt)) return new Set();

    // The sheet uses calendar days in Japan. Fetching it again never extends its life.
    const dayMs = 86400000;
    const updated = Date.parse(listUpdatedAt);
    const today = Math.floor((now.getTime() + 9 * 3600000) / dayMs);
    const age = today - updated / dayMs;
    if (!Number.isFinite(age) || age < 0 || age > 40
        || new Date(updated).toISOString().slice(0, 10) !== listUpdatedAt) return new Set();
    return new Set(emails.map(normalizePeopleEmail).filter(Boolean));
  } catch {
    return new Set();
  }
}
