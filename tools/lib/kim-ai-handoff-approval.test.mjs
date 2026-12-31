import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  KIM_OWN_AI_CHATS,
  activeHandoffApproval,
  handoffApprovalFile,
  hasActiveHandoffApproval,
  readHandoffApprovals,
} from './kim-ai-handoff-approval.mjs';

const FUWA = '!YwWznACGzuXQ7e5dcBjZ:beeper.local';
const DOT = '!LJGzVBvBS4q30enMdUNd:beeper.local';
const approval = (overrides = {}) => ({
  approvalId: 'test', approvedAt: '2026-12-03T09:39:00+09:00', approver: 'kim',
  to: [FUWA], source: '記録: EVIDENCE.md', expiresAt: null, revokedAt: null, ...overrides,
});

test('readHandoffApprovals reads arrays and tolerates missing, broken, and non-array JSON', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-read-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  assert.deepEqual(readHandoffApprovals(home), []);
  fs.mkdirSync(path.dirname(handoffApprovalFile(home)), { recursive: true });
  fs.writeFileSync(handoffApprovalFile(home), '{broken', 'utf8');
  assert.deepEqual(readHandoffApprovals(home), []);
  fs.writeFileSync(handoffApprovalFile(home), '{}', 'utf8');
  assert.deepEqual(readHandoffApprovals(home), []);
  fs.writeFileSync(handoffApprovalFile(home), JSON.stringify([approval()]), 'utf8');
  assert.equal(readHandoffApprovals(home).length, 1);
});

test('activeHandoffApproval accepts matching arrays and wildcard', () => {
  const exact = approval();
  assert.equal(activeHandoffApproval([exact], FUWA), exact);
  const wildcard = approval({ to: '*' });
  assert.equal(activeHandoffApproval([wildcard], DOT), wildcard);
});

test('activeHandoffApproval rejects mismatch, revocation, expiry, and incomplete evidence', () => {
  for (const item of [
    approval({ to: [DOT] }),
    approval({ revokedAt: '2026-12-03T10:00:00+09:00' }),
    approval({ expiresAt: '2000-01-01T00:00:00Z' }),
    approval({ expiresAt: 'invalid' }),
    approval({ approvedAt: 'invalid' }),
    approval({ approver: ' ' }),
    approval({ source: '' }),
  ]) assert.equal(activeHandoffApproval([item], FUWA), null);
});

test('hasActiveHandoffApproval is restricted to known Beeper chats', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-active-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.dirname(handoffApprovalFile(home)), { recursive: true });
  fs.writeFileSync(handoffApprovalFile(home), JSON.stringify([approval({ to: [FUWA, DOT] })]), 'utf8');
  assert.equal(Object.keys(KIM_OWN_AI_CHATS).length, 2);
  assert.equal(hasActiveHandoffApproval({ channel: 'beeper', to: FUWA }, { home }), true);
  assert.equal(hasActiveHandoffApproval({ channel: 'beeper', to: DOT }, { home }), true);
  assert.equal(hasActiveHandoffApproval({ channel: 'gmail', to: FUWA }, { home }), false);
  assert.equal(hasActiveHandoffApproval({ channel: 'beeper', to: '!external:beeper.local' }, { home }), false);
});
