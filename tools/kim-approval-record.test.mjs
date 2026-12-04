import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addApprovalRecord, consumeApprovalRecord, findApprovalRecord } from './lib/send-approval.mjs';
import { main as sendContextMain } from './send-context-check.mjs';

const NOW = Date.parse('2026-12-04T10:00:00+09:00');
const AT = '2026-12-04T09:42:00+09:00';
const tmp = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kim-approval-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };
const input = (body = '承認済み本文', target = '!external:beeper.local') => ({ quote: 'はい、各回送って', approvedAt: AT, channel: 'beeper', target, body });

test('承認記録ありなら社外宛てのsend-context-checkが通る', async t => {
  const home = tmp(t);
  const target = '!external:beeper.local';
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, '承認済み本文');
  addApprovalRecord(input(), { home, now: NOW });
  const code = await sendContextMain(['--channel', 'beeper', '--target', target, '--text-file', bodyFile, '--kim-approved', 'はい、各回送って'], {
    home,
    now: NOW,
    fetchHistory: async () => ({ target, messages: [] }),
    preSendCheck: async () => ({ ok: true }),
    runLlm: () => ({ ok: false, reason: 'NG', warnings: [] }),
    resolveKimApprovedRecipient: async () => ({ allowed: false, resolvedId: target, source: null }),
  });
  assert.equal(code, 0);
});

test('承認記録なしなら止まる', t => {
  const home = tmp(t);
  const result = findApprovalRecord({ channel: 'beeper', target: '!external:beeper.local', body: '承認済み本文' }, { home, now: NOW });
  assert.equal(result.ok, false);
  assert.match(result.reason, /ありません/);
});

test('同じ承認は消費後に再利用できない', t => {
  const home = tmp(t);
  addApprovalRecord(input(), { home, now: NOW });
  consumeApprovalRecord({ channel: 'beeper', target: '!external:beeper.local', body: '承認済み本文' }, { home, now: NOW });
  const result = findApprovalRecord({ channel: 'beeper', target: '!external:beeper.local', body: '承認済み本文' }, { home, now: NOW });
  assert.equal(result.ok, false);
  assert.match(result.reason, /使用済み/);
});

test('本文が違えば止まる', t => {
  const home = tmp(t);
  addApprovalRecord(input(), { home, now: NOW });
  assert.equal(findApprovalRecord({ channel: 'beeper', target: '!external:beeper.local', body: '変更本文' }, { home, now: NOW }).ok, false);
});

test('宛先が違えば止まる', t => {
  const home = tmp(t);
  addApprovalRecord(input(), { home, now: NOW });
  const result = findApprovalRecord({ channel: 'beeper', target: '!other:beeper.local', body: '承認済み本文' }, { home, now: NOW });
  assert.equal(result.ok, false);
  assert.match(result.reason, /宛先ID/);
});

test('クライアントグループは承認記録があっても止まる', async t => {
  const home = tmp(t);
  const target = '案件クライアント連絡';
  const bodyFile = path.join(home, 'body.txt');
  fs.writeFileSync(bodyFile, '承認済み本文');
  addApprovalRecord(input('承認済み本文', target), { home, now: NOW });
  const code = await sendContextMain(['--channel', 'beeper', '--target', target, '--text-file', bodyFile, '--kim-approved', 'はい、各回送って'], {
    home,
    now: NOW,
    fetchHistory: async () => ({ target, messages: [] }),
    preSendCheck: async () => ({ ok: true }),
    runLlm: () => ({ ok: false, reason: 'NG', warnings: [] }),
    resolveKimApprovedRecipient: async () => ({ allowed: false, resolvedId: target, source: null }),
  });
  assert.equal(code, 1);
});

test('未来日時と7日超過の承認記録は作れない', t => {
  const home = tmp(t);
  assert.throws(() => addApprovalRecord({ ...input(), approvedAt: '2026-12-04T10:02:00+09:00' }, { home, now: NOW }), /未来/);
  assert.throws(() => addApprovalRecord({ ...input(), approvedAt: '2026-11-20T09:42:00+09:00' }, { home, now: NOW }), /7日/);
});


