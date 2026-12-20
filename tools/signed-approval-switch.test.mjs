import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash, generateKeyPairSync, sign, randomBytes } from 'node:crypto';
import { judge } from './mail-send-approval-gate.mjs';
import { bodySha256, challengeOf, signedDir, signerPubFile, signedApprovalActive } from './lib/signed-approval.mjs';
import { approvalFile, bodyHash } from './lib/send-approval.mjs';
import { handoffApprovalFile, KIM_OWN_AI_CHATS } from './lib/kim-ai-handoff-approval.mjs';

const RP = 'claude-pc.tailc5d751.ts.net', ORIGIN = `https://${RP}`;
const b64u = b => Buffer.from(b).toString('base64url');
const sha = b => createHash('sha256').update(b).digest();
const BODY = '平安名様\nご連絡ありがとうございます。\n以上です。';
const CHAT = Object.keys(KIM_OWN_AI_CHATS)[0];

function mkHome({ registered = true } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'signed-switch-'));
  const phone = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  if (registered) {
    fs.mkdirSync(path.dirname(signerPubFile(home)), { recursive: true });
    fs.writeFileSync(signerPubFile(home), JSON.stringify({ rpId: RP, origins: [ORIGIN],
      keys: [{ credentialId: 'cred', spkiB64: phone.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }] }));
  }
  return { home, phone };
}
const writeMarker = (home, body = BODY) => {
  const hash = bodyHash(body); fs.mkdirSync(path.dirname(approvalFile(hash, home)), { recursive: true });
  fs.writeFileSync(approvalFile(hash, home), JSON.stringify({ bodyHash: hash, approvedAt: new Date().toISOString(), kimQuote: '送ってよい' }));
};
const writeHandoff = home => {
  fs.mkdirSync(path.dirname(handoffApprovalFile(home)), { recursive: true });
  fs.writeFileSync(handoffApprovalFile(home), JSON.stringify([{ to: '*', approvedAt: new Date().toISOString(), approver: 'kim', source: 'test' }]));
};
function signedToken(phone) {
  const payload = { v: 1, cardId: 'c', to: ['h@example.jp'], cc: [], subject: '件', draftId: '', bodySha256: bodySha256(BODY), answer: '送ってよい',
    issuedAt: new Date(Date.now() - 60000).toISOString(), expiresAt: new Date(Date.now() + 3600000).toISOString(), nonce: randomBytes(16).toString('hex') };
  const authData = Buffer.concat([sha(Buffer.from(RP)), Buffer.from([0x05]), Buffer.alloc(4)]);
  const cdj = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: challengeOf(payload), origin: ORIGIN }));
  const signature = sign('sha256', Buffer.concat([authData, sha(cdj)]), { key: phone.privateKey, dsaEncoding: 'der' });
  return { payload, assertion: { credentialId: 'cred', authenticatorData: b64u(authData), clientDataJSON: b64u(cdj), signature: b64u(signature) } };
}
const gmail = () => ({ channel: 'gmail', to: 'h@example.jp', subject: '件', body: BODY });
const beeper = () => ({ channel: 'beeper', to: CHAT, body: BODY });
const run = (home, t, lockProbe) => judge({ tool_name: 'x', transcript_path: '' }, { targets: [t], env: { ORGIAST_HOME: home }, home, lockProbe });

test('条件未達（公開鍵が未登録）: 従来どおり send-approvals と handoff を承認として読む', () => {
  const { home } = mkHome({ registered: false });
  assert.equal(signedApprovalActive(home), false);
  assert.equal(run(home, gmail()).decision, 'block');
  writeMarker(home); assert.equal(run(home, gmail()).decision, 'pass');
  writeHandoff(home); assert.equal(run(home, beeper()).decision, 'pass');
});

test('条件未達（鍵は登録済みだが管理者ロック未実施）: 従来どおり読む', () => {
  const { home } = mkHome();
  assert.equal(signedApprovalActive(home, { isLocked: () => false }), false);
  writeMarker(home); writeHandoff(home);
  assert.equal(run(home, gmail(), () => false).decision, 'pass');
  assert.equal(run(home, beeper(), () => false).decision, 'pass');
});

test('条件達成（鍵登録済み＋ロック済み）: AIが書ける2ファイルは承認に数えない', () => {
  const { home } = mkHome();
  assert.equal(signedApprovalActive(home), true);
  writeMarker(home); writeHandoff(home);
  assert.equal(run(home, gmail()).decision, 'block');
  assert.equal(run(home, beeper()).decision, 'block');
});

test('条件達成: 署名承認は引き続き通る', () => {
  const { home, phone } = mkHome();
  fs.mkdirSync(signedDir(home), { recursive: true });
  fs.writeFileSync(path.join(signedDir(home), 'a.json'), JSON.stringify(signedToken(phone)));
  assert.equal(run(home, gmail()).decision, 'pass');
});

test('条件達成: 本物の未承認送信は止まる（承認なし）', () => {
  const { home } = mkHome();
  assert.equal(run(home, gmail()).decision, 'block');
});

test('鍵が空（keys=[]）は登録済みと数えない', () => {
  const { home } = mkHome();
  fs.writeFileSync(signerPubFile(home), JSON.stringify({ rpId: RP, origins: [ORIGIN], keys: [] }));
  assert.equal(signedApprovalActive(home), false);
});
