import fs from 'node:fs';
import { CASE_ID, detectCases } from './case-handoff.mjs';
import { senderEmail } from './inbound-exclude.mjs';

export function readCaseRoutes({ catalogFile, contactsFile }) {
  function read(file) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  }
  const catalog = read(catalogFile);
  const contacts = read(contactsFile);
  return { catalog: catalog?.cases ?? catalog, contacts: contacts?.contacts ?? contacts };
}

export function caseRoute(item, { catalog, contacts } = {}) {
  if (!Array.isArray(catalog)) return { status: 'none' };
  const cases = new Map(catalog.filter(row => CASE_ID.test(row?.id)).map(row => [row.id, row]));
  const bindings = Array.isArray(contacts) ? contacts.filter(row => CASE_ID.test(row?.caseId)) : [];
  const text = [item.title ?? item.subject, item.text ?? item.body].join('\n');
  const email = senderEmail(item.sender ?? item.from).toLowerCase();
  const matched = bindings.filter(row => (item.chatId && row.chatIds?.includes(item.chatId))
    || (item.threadId && row.threadIds?.includes(item.threadId))
    || (email.includes('@') && row.emails?.some(address => senderEmail(address).toLowerCase() === email)));

  const names = [...cases.values()].flatMap(row => [row.name, row.company, row.companyName]
    .filter(name => typeof name === 'string').map(name => ({ id: row.id, name })));
  const explicitIds = detectCases(text);
  const tiers = [
    ['id', explicitIds],
    ['contacts', matched.map(row => row.caseId)],
    ['name', detectCases(text, names).filter(id => !explicitIds.includes(id))],
  ];
  for (const [via, ids] of tiers) {
    const candidates = [...new Set(ids)];
    if (candidates.length > 1) return { status: 'multiple', candidates, via };
    if (!candidates.length) continue;
    const [caseId] = candidates;
    const row = cases.get(caseId);
    const contact = matched.find(binding => binding.caseId === caseId) ?? bindings.find(binding => binding.caseId === caseId);
    const pc = row?.pc || row?.ownerPc || row?.owner?.pc || row?.担当PC || contact?.pc;
    const session = row?.session || row?.sessionId || row?.owner?.session || contact?.session;
    if (row || contact) return { status: 'unique', caseId, pc, session, via };
    return { status: 'none' };
  }
  return { status: 'none' };
}
