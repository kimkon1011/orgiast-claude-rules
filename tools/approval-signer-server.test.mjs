import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createCard, buildPayload, acceptAssertion, registerKey, handle, loadCard } from './approval-signer-server.mjs';
import { signerPubFile, signedDir } from './lib/signed-approval.mjs';
import { judge } from './mail-send-approval-gate.mjs';

const RP = 'claude-pc.tailc5d751.ts.net', ORIGIN = `https://${RP}`;
const b64u = b => Buffer.from(b).toString('base64url');
const sha = b => createHash('sha256').update(b).digest();
const BODY = 'お世話になっております。\nご確認ください。';
function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'signer-srv-'));
  const phone = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const reg = registerKey({ credentialId: 'c1', spkiB64: phone.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), rpId: RP, origin: ORIGIN }, { home });
  assert.equal(reg.ok, true);
  createCard({ cardId: 'card-1', to: ['a@example.jp'], subject: '件名', body: BODY }, { home });
  return { home, phone };
}
const phoneSign = (privateKey, { challenge }) => {
  const ad = Buffer.concat([sha(Buffer.from(RP)), Buffer.from([0x05]), Buffer.alloc(4)]);
  const cd = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin: ORIGIN }));
  return { credentialId: 'c1', authenticatorData: b64u(ad), clientDataJSON: b64u(cd), signature: b64u(sign('sha256', Buffer.concat([ad, sha(cd)]), { key: privateKey, dsaEncoding: 'der' })) };
};

test('カード→署名→受理→送信チェックが承認として読む（端から端）', () => {
  const { home, phone } = setup();
  const r = buildPayload(loadCard('card-1', { home }));
  const out = acceptAssertion({ payload: r.payload, assertion: phoneSign(phone.privateKey, r) }, { home });
  assert.equal(out.ok, true);
  assert.equal(fs.readdirSync(signedDir(home)).length, 1);
  assert.equal(judge({ tool_name: 'x' }, { targets: [{ channel: 'gmail', to: 'a@example.jp', subject: '件名', body: BODY }], env: { ORGIAST_HOME: home }, home }).decision, 'pass');
});
test('別の鍵（AI）で作った署名は受理されず保存もされない', () => {
  const { home } = setup();
  const attacker = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const r = buildPayload(loadCard('card-1', { home }));
  const out = acceptAssertion({ payload: r.payload, assertion: phoneSign(attacker.privateKey, r) }, { home });
  assert.equal(out.ok, false);
  assert.equal(fs.existsSync(signedDir(home)), false);
});
test('鍵登録は1回だけ（2回目＝差し替えは拒否）', () => {
  const { home } = setup();
  assert.equal(registerKey({ credentialId: 'x', spkiB64: 'AAAA', rpId: RP, origin: ORIGIN }, { home }).ok, false);
  assert.ok(fs.existsSync(signerPubFile(home)));
});
test('HTTP入口: 承認ページに本文全文と宛先が出る／カードなしは404／HTMLは無害化', () => {
  const { home } = setup();
  createCard({ cardId: 'xss', to: ['a@example.jp'], body: '<script>alert(1)</script>' }, { home });
  const [s, , html] = handle('GET', '/approval-signer/approve/card-1', '', { home });
  assert.equal(s, 200); assert.ok(html.includes('ご確認ください。') && html.includes('a@example.jp'));
  assert.equal(handle('GET', '/approval-signer/approve/none', '', { home })[0], 404);
  assert.ok(!handle('GET', '/approval-signer/approve/xss', '', { home })[2].includes('<script>alert(1)'));
});
