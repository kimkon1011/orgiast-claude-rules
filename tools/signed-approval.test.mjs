import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash, generateKeyPairSync, sign, randomBytes } from 'node:crypto';
import { judge } from './mail-send-approval-gate.mjs';
import { bodySha256, canonicalPayload, challengeOf, signedDir, signerPubFile, consumeSignedApproval, verifyToken } from './lib/signed-approval.mjs';

const RP = 'claude-pc.tailc5d751.ts.net';
const ORIGIN = `https://${RP}`;
const b64u = b => Buffer.from(b).toString('base64url');
const sha = b => createHash('sha256').update(b).digest();
const BODY = '平安名様\nご連絡ありがとうございます。\n以上です。';
const mkEnv = () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'signed-appr-'));
  // 「スマホ」の鍵。秘密鍵はこのテスト関数の中だけにあり、home（PC側）には公開鍵しか書かない。
  const phone = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  fs.mkdirSync(path.dirname(signerPubFile(home)), { recursive: true });
  fs.writeFileSync(signerPubFile(home), JSON.stringify({ rpId: RP, origins: [ORIGIN],
    keys: [{ credentialId: 'cred-kim-phone', spkiB64: phone.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }] }));
  return { home, phone };
};
const payloadOf = (over = {}) => ({ v: 1, cardId: 't1739s12180', to: ['heianna@example.jp'], cc: [], subject: 'ご連絡の件', draftId: '',
  bodySha256: bodySha256(BODY), answer: '送ってよい', issuedAt: new Date(Date.now() - 60000).toISOString(),
  expiresAt: new Date(Date.now() + 3600000).toISOString(), nonce: randomBytes(16).toString('hex'), ...over });
function signWith(privateKey, payload, { flags = 0x05, rp = RP, origin = ORIGIN, credentialId = 'cred-kim-phone' } = {}) {
  const authData = Buffer.concat([sha(Buffer.from(rp)), Buffer.from([flags]), Buffer.alloc(4)]);
  const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: challengeOf(payload), origin }));
  const signature = sign('sha256', Buffer.concat([authData, sha(clientDataJSON)]), { key: privateKey, dsaEncoding: 'der' });
  return { payload, assertion: { credentialId, authenticatorData: b64u(authData), clientDataJSON: b64u(clientDataJSON), signature: b64u(signature) } };
}
const put = (home, token, name = `${token.payload.nonce}.json`) => {
  fs.mkdirSync(signedDir(home), { recursive: true });
  fs.writeFileSync(path.join(signedDir(home), name), JSON.stringify(token));
};
const target = (over = {}) => ({ channel: 'gmail', to: 'heianna@example.jp', subject: 'ご連絡の件', body: BODY, ...over });
const run = (home, t = target()) => judge({ tool_name: 'x', transcript_path: '' }, { targets: [t], env: { ORGIAST_HOME: home }, home });

test('正しい署名は承認として通る', () => {
  const { home, phone } = mkEnv();
  put(home, signWith(phone.privateKey, payloadOf()));
  assert.equal(run(home).decision, 'pass');
});
test('署名済みのToと本文に一致する宛先指定だけを通す', () => {
  for (const [answer, expected] of [['平安名さんに送って', 'pass'], ['heianna@example.jpへ送って', 'pass'],
    ['佐藤さんに送って', 'block'], ['過去の担当者に送って', 'block']]) {
    const { home, phone } = mkEnv();
    put(home, signWith(phone.privateKey, payloadOf({ answer })));
    assert.equal(run(home).decision, expected, answer);
  }
});
test('署名なし（トークン無し）は止まる', () => {
  const { home } = mkEnv();
  assert.equal(run(home).decision, 'block');
});
test('AIが自分で作った署名（別の鍵）は止まる', () => {
  const { home } = mkEnv();
  const attacker = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  put(home, signWith(attacker.privateKey, payloadOf()));
  assert.equal(run(home).decision, 'block');
});
test('署名値が空・でたらめは止まる', () => {
  const { home, phone } = mkEnv();
  const t = signWith(phone.privateKey, payloadOf()); t.assertion.signature = b64u(randomBytes(70));
  put(home, t);
  assert.equal(run(home).decision, 'block');
  assert.equal(verifyToken({ payload: payloadOf() }, { home }).ok, false);
});
test('改ざん（回答原文・期限・件名を書き換え）は止まる', () => {
  for (const patch of [{ answer: 'OK' }, { expiresAt: new Date(Date.now() + 7200000).toISOString() }, { subject: '別件' }, { to: ['other@example.jp'] }]) {
    const { home, phone } = mkEnv();
    const t = signWith(phone.privateKey, payloadOf());
    t.payload = { ...t.payload, ...patch };
    put(home, t);
    assert.equal(run(home, target({ to: patch.to ? 'other@example.jp' : 'heianna@example.jp', subject: patch.subject ?? 'ご連絡の件' })).decision, 'block', JSON.stringify(patch));
  }
});
test('宛先違いは止まる（本物の署名でも）', () => {
  const { home, phone } = mkEnv();
  put(home, signWith(phone.privateKey, payloadOf()));
  assert.equal(run(home, target({ to: 'someone-else@example.jp' })).decision, 'block');
  assert.equal(run(home, target({ cc: 'cc@example.jp' })).decision, 'block');
});
test('本文違い（1文字でも）は止まる', () => {
  const { home, phone } = mkEnv();
  put(home, signWith(phone.privateKey, payloadOf()));
  assert.equal(run(home, target({ body: BODY + '追記' })).decision, 'block');
});
test('件名違いは止まる', () => {
  const { home, phone } = mkEnv();
  put(home, signWith(phone.privateKey, payloadOf()));
  assert.equal(run(home, target({ subject: '別の件名' })).decision, 'block');
});
test('期限切れは止まる', () => {
  const { home, phone } = mkEnv();
  put(home, signWith(phone.privateKey, payloadOf({ issuedAt: new Date(Date.now() - 7200000).toISOString(), expiresAt: new Date(Date.now() - 3600000).toISOString() })));
  assert.equal(run(home).decision, 'block');
});
test('有効期間が24時間超は止まる', () => {
  const { home, phone } = mkEnv();
  put(home, signWith(phone.privateKey, payloadOf({ expiresAt: new Date(Date.now() + 3 * 86400000).toISOString() })));
  assert.equal(run(home).decision, 'block');
});
test('再利用は止まる（使用済みnonce）', () => {
  const { home, phone } = mkEnv();
  const t = signWith(phone.privateKey, payloadOf()); put(home, t);
  const first = run(home);
  assert.equal(first.decision, 'pass');
  consumeSignedApproval(first.signedNonces[0], { home });
  assert.equal(run(home).decision, 'block');
});
test('本人確認の印（UV）が無い署名・rpId違い・origin違いは止まる', () => {
  for (const opt of [{ flags: 0x01 }, { rp: 'evil.example' }, { origin: 'https://evil.example' }]) {
    const { home, phone } = mkEnv();
    put(home, signWith(phone.privateKey, payloadOf(), opt));
    assert.equal(run(home).decision, 'block', JSON.stringify(opt));
  }
});
test('回答が承認として読めない文（送らないで）は止まる', () => {
  const { home, phone } = mkEnv();
  put(home, signWith(phone.privateKey, payloadOf({ answer: 'まだ送らないで' })));
  assert.equal(run(home).decision, 'block');
});
test('公開鍵が未登録なら止まる', () => {
  const { home, phone } = mkEnv();
  fs.rmSync(signerPubFile(home));
  put(home, signWith(phone.privateKey, payloadOf()));
  assert.equal(run(home).decision, 'block');
});
test('正規化: CRLF・前後空白が違っても同じ本文として通る／宛先は<>付き・大文字小文字無視', () => {
  const { home, phone } = mkEnv();
  put(home, signWith(phone.privateKey, payloadOf()));
  assert.equal(run(home, target({ body: ` ${BODY.replace(/\n/g, '\r\n')} \n`, to: '平安名 <HEIANNA@example.jp>' })).decision, 'pass');
});
test('AIが書けるsend-approvals等は今回の仕組みでは承認に数えない（署名経路は署名だけを見る）', () => {
  const { home } = mkEnv();
  // 署名トークンの無い状態で、AIが任意の承認風JSONを signed-approvals に置いても通らない
  fs.mkdirSync(signedDir(home), { recursive: true });
  fs.writeFileSync(path.join(signedDir(home), 'fake.json'), JSON.stringify({ payload: payloadOf(), assertion: { credentialId: 'cred-kim-phone', authenticatorData: '', clientDataJSON: '', signature: '' } }));
  assert.equal(run(home).decision, 'block');
});

test('公開鍵ファイルをAIの実行ユーザーが書き換えられる間（ロック未実施）は署名経路を閉じる', async () => {
  const { fileURLToPath } = await import('node:url');
  const { pubFileIsLocked } = await import('./lib/signed-approval.mjs');
  const dir = fs.mkdtempSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '.lockchk-'));
  try {
    const f = path.join(dir, 'pub.json'); fs.writeFileSync(f, '{}');
    assert.equal(pubFileIsLocked(f), false); // 書き込める＝未ロック
    assert.equal(pubFileIsLocked(path.join(dir, 'missing.json')), true); // 開けない（存在しない）は閉じる側で別途失敗
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
