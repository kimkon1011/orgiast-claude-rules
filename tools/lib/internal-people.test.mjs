import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { internalPeopleFile, loadInternalPeopleEmails } from './internal-people.mjs';
import { classifyMessage, isInternalEmail, loadInternalSenders, matchBeeperInternalChat } from './send-parties.mjs';
import { loadInternalSenders as loadRaw, isInternalBeeperChat } from './internal-senders.mjs';

const member = 'assistant1@example.net';
const fixed = 'fixed@example.org';
const day = age => new Date(Date.now() + 9 * 3600000 - age * 86400000).toISOString().slice(0, 10);
function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'people-gate-'));
  const file = internalPeopleFile(home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const config = path.join(home, 'internal-senders.json');
  fs.writeFileSync(config, JSON.stringify({
    emailAddresses: [fixed], emailDomains: ['company.invalid'],
    lineDisplayNames: ['fixture-line'], discordUserIds: ['fixture-discord'],
    beeperInternalChats: [{ chatId: 'fixture-id', email: fixed }, { chatId: 'other-id', email: member }],
  }));
  const old = process.env.ORGIAST_INTERNAL_PEOPLE_FILE;
  process.env.ORGIAST_INTERNAL_PEOPLE_FILE = file;
  t.after(() => {
    if (old === undefined) delete process.env.ORGIAST_INTERNAL_PEOPLE_FILE;
    else process.env.ORGIAST_INTERNAL_PEOPLE_FILE = old;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const write = (patch = {}) => fs.writeFileSync(file, JSON.stringify({
    version: 1, listUpdatedAt: day(1), fetchedAt: new Date().toISOString(), emails: [member], ...patch,
  }));
  return { home, file, config, write };
}

test('JST midnight expires day 41 even after a fresh fetch, file overrides env and home', t => {
  const { home, file, write } = fixture(t);
  write({ listUpdatedAt: '2026-01-01', emails: [' Ａssistant1＠EXAMPLE.NET ', member, '', '@example.net', null] });
  const now = new Date('2026-02-10T14:59:59.999Z');
  const missing = path.join(home, 'missing.json');
  assert.deepEqual(loadInternalPeopleEmails({ file: missing, now }), new Set());
  assert.deepEqual(loadInternalPeopleEmails({ home: missing, now }), new Set([member]));
  assert.deepEqual(loadInternalPeopleEmails({ file, now: new Date(+now + 1) }), new Set());
  delete process.env.ORGIAST_INTERNAL_PEOPLE_FILE;
  assert.deepEqual(loadInternalPeopleEmails({ home, now }), new Set([member]));
});

test('only a single exact mailbox qualifies, independent of the display name', t => {
  const { home, config, write } = fixture(t);
  write();
  const senders = loadInternalSenders(config);
  assert.ok(loadRaw(home).emailAddresses.includes(member));
  for (const sender of [member, '  ＡSSISTANT1＠example.net ', 'Fixture <ASSISTANT1@example.net>', fixed, 'x@company.invalid']) {
    assert.equal(isInternalEmail(sender, senders), true);
    assert.equal(classifyMessage({ sender }, 'gmail', senders).party, 'internal');
  }
  for (const sender of ['Fixture <assistant2@example.net>', 'assistant1@example.org', 'former@example.net',
    'customer@example.net', 'x' + member, member + '.invalid', member + ', customer@example.net', 'Fixture']) {
    assert.equal(isInternalEmail(sender, senders), false);
    assert.equal(classifyMessage({ sender }, 'gmail', senders).party, 'external');
  }
  assert.equal(isInternalBeeperChat('fixture-id', { home }), true);
  assert.equal(isInternalBeeperChat(member, { home }), false);
  assert.equal(matchBeeperInternalChat('fixture-id', senders).chatId, 'fixture-id');
  assert.equal(matchBeeperInternalChat('other-id', senders), null);
  assert.equal(classifyMessage({ sender: member }, 'line', senders).party, 'external');
  assert.equal(classifyMessage({ sender: 'fixture-line' }, 'line', senders).party, 'internal');
  assert.equal(classifyMessage({ senderId: 'fixture-discord' }, 'discord', senders).party, 'internal');
});

test('missing, corrupt, stale or invalid snapshots leave static settings intact', t => {
  const { file, home, config, write } = fixture(t);
  for (const change of [() => {}, () => fs.writeFileSync(file, '{'), () => write({ version: 2 }),
    () => write({ emails: member }), () => write({ listUpdatedAt: day(41) }),
    () => write({ listUpdatedAt: day(-1) }), () => write({ listUpdatedAt: 'invalid' })]) {
    change();
    assert.equal(loadInternalPeopleEmails().size, 0);
    assert.deepEqual(loadRaw(home).emailAddresses, [fixed]);
    const senders = loadInternalSenders(config);
    assert.equal(isInternalEmail(fixed, senders), true);
    assert.equal(isInternalEmail('test@company.invalid', senders), true);
    assert.equal(isInternalEmail(member, senders), false);
  }
});
