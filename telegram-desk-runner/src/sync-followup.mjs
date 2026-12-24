import { FIELDS, normalizeRow } from './vendor/followup-schema.mjs';

export function toFollowupRow(ticket) {
  const row = normalizeRow(ticket);
  if (row.missingRequired || row.status.trim() === '済') throw new Error('台帳に転記できない依頼票です');
  return Object.fromEntries(FIELDS.map(field => [field, row[field]]));
}

export async function syncFollowup(ticket, writeRow) {
  const row = toFollowupRow(ticket);
  if (writeRow) await writeRow(row);
  return row;
}
