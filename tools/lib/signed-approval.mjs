// 金さんの署名つき承認（WebAuthn）を検証する。秘密鍵は金さんのスマホ内（指紋・顔で解錠）にあり、
// このPCには検証用の公開鍵だけを置く。AI（Claude Code・グロボ）は署名を作れない。
// トークン: { payload, assertion }。assertion の challenge は payload の正規化JSONの SHA-256。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash, createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { approved } from './approval-evidence.mjs';
import { normalizeApprovedBody, salutationHints } from './send-approval.mjs';

export const SIGNED_APPROVAL_VERSION = 1;
export const MAX_VALIDITY_MS = 24 * 3600 * 1000;
const b64u = buf => Buffer.from(buf).toString('base64url');
const sha256 = buf => createHash('sha256').update(buf).digest();

export const signedHome = home => path.join(home || process.env.ORGIAST_HOME || os.homedir(), '.claude');
export const signedDir = home => path.join(signedHome(home), 'signed-approvals');
export const signerPubFile = home => path.join(signedHome(home), 'approval-signer', 'pub.json');
export const usedFile = home => path.join(signedHome(home), 'signed-approvals-used.json');

export const bodySha256 = body => createHash('sha256').update(normalizeApprovedBody(body), 'utf8').digest('hex');
const addrs = v => [...new Set((Array.isArray(v) ? v : String(v ?? '').split(/[,;]/))
  .map(s => (String(s).match(/<([^>]+)>/)?.[1] ?? String(s)).trim().toLowerCase()).filter(Boolean))].sort();

// 署名対象。キー順を固定して正規化する。
export function canonicalPayload(p) {
  return JSON.stringify({
    v: p.v, cardId: p.cardId, to: addrs(p.to), cc: addrs(p.cc), subject: p.subject ?? '', draftId: p.draftId ?? '',
    bodySha256: p.bodySha256, answer: p.answer, issuedAt: p.issuedAt, expiresAt: p.expiresAt, nonce: p.nonce,
  });
}
export const challengeOf = payload => b64u(sha256(Buffer.from(canonicalPayload(payload), 'utf8')));

// 公開鍵ファイルを現在のユーザー（=AIの実行ユーザー）が書き換えられるなら、AIが自分の鍵に差し替えて
// 承認を偽造できてしまう。書き込めるあいだは署名経路を閉じる（tools/lock-approval-signer.ps1 を管理者で実行すると開く）。
// 一時フォルダ配下（テスト）だけはこの検査を省く。
export function pubFileIsLocked(file) {
  if (path.resolve(file).toLowerCase().startsWith(path.resolve(os.tmpdir()).toLowerCase() + path.sep)) return true;
  try { fs.closeSync(fs.openSync(file, 'r+')); return false; } catch { return true; }
}
export function readSignerPub(home) {
  try {
    const f = signerPubFile(home);
    if (!pubFileIsLocked(f)) return null;
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    return Array.isArray(j.keys) ? j : null; // { rpId, origins:[], keys:[{credentialId, spkiB64}] }
  } catch { return null; }
}

// 署名承認が実運用に乗った状態か。公開鍵が登録済み、かつ管理者ロック済み（AIが差し替えられない）の両方が真のときだけ true。
// true のあいだは、AIが書ける承認ファイル（~/.claude/send-approvals/<hash>.json と kim-ai-handoff-approvals.json）を承認として数えない。
// 未達のあいだは従来どおり読む（切替は条件達成の瞬間に自動で起きる）。
export function signedApprovalActive(home, { isLocked = pubFileIsLocked } = {}) {
  try {
    const f = signerPubFile(home);
    if (!isLocked(f)) return false;
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    return Array.isArray(j.keys) && j.keys.length > 0 && typeof j.rpId === 'string' && j.rpId !== '';
  } catch { return false; }
}

function readUsed(home) { try { return JSON.parse(fs.readFileSync(usedFile(home), 'utf8')); } catch { return {}; } }

// 署名の検証だけを行う（宛先・本文の照合は verifyForTarget）。
export function verifyToken(token, { home, now = Date.now(), body } = {}) {
  const fail = reason => ({ ok: false, reason });
  try {
    const pub = readSignerPub(home);
    if (!pub) return fail('検証用の公開鍵が未登録、または管理者ロック未実施（AIが書き換え可能なあいだは承認として読まない）');
    const { payload: p, assertion: a } = token ?? {};
    if (!p || !a) return fail('署名なし');
    if (p.v !== SIGNED_APPROVAL_VERSION) return fail('版が違う');
    const key = pub.keys.find(k => k.credentialId === a.credentialId);
    if (!key) return fail('未登録の鍵');
    const clientDataRaw = Buffer.from(a.clientDataJSON, 'base64url');
    const cd = JSON.parse(clientDataRaw.toString('utf8'));
    if (cd.type !== 'webauthn.get') return fail('署名の種類が違う');
    if (cd.challenge !== challengeOf(p)) return fail('内容と署名が一致しない（改ざん）');
    if (!(pub.origins ?? []).includes(cd.origin)) return fail('署名元のoriginが違う');
    const ad = Buffer.from(a.authenticatorData, 'base64url');
    if (ad.length < 37 || !ad.subarray(0, 32).equals(sha256(Buffer.from(pub.rpId, 'utf8')))) return fail('rpIdが違う');
    if ((ad[32] & 0x05) !== 0x05) return fail('本人確認（指紋・顔）の印が無い');
    const okSig = cryptoVerify('sha256', Buffer.concat([ad, sha256(clientDataRaw)]),
      { key: createPublicKey({ key: Buffer.from(key.spkiB64, 'base64'), format: 'der', type: 'spki' }), dsaEncoding: 'der' },
      Buffer.from(a.signature, 'base64url'));
    if (!okSig) return fail('署名が不正');
    const issued = Date.parse(p.issuedAt), exp = Date.parse(p.expiresAt);
    if (!Number.isFinite(issued) || !Number.isFinite(exp)) return fail('時刻が不正');
    if (exp - issued > MAX_VALIDITY_MS) return fail('有効期間が長すぎる');
    if (now > exp) return fail('期限切れ');
    if (now + 60000 < issued) return fail('発行時刻が未来');
    if (typeof p.nonce !== 'string' || p.nonce.length < 16) return fail('nonceが不正');
    const hints = addrs(p.to).filter(address => address.includes('@'));
    if (body && bodySha256(body) === p.bodySha256) hints.push(...salutationHints(body));
    if (typeof p.answer !== 'string' || !approved(p.answer, 'mail', hints)) return fail('金さんの回答が送信承認として読めない');
    if (!/^[a-f0-9]{64}$/.test(p.bodySha256 ?? '')) return fail('本文ハッシュが不正');
    if (readUsed(home)[p.nonce]) return fail('使用済み（再利用不可）');
    return { ok: true, payload: p };
  } catch (e) { return fail(`検証エラー: ${e.message}`); }
}

// 送る内容（target）と一致するトークンがあるときだけ承認として読む。
export function findSignedApproval(target, { home, now = Date.now() } = {}) {
  const hash = bodySha256(target?.body ?? '');
  let files = [];
  try { files = fs.readdirSync(signedDir(home)).filter(f => f.endsWith('.json')); } catch { return { ok: false, reason: '署名つき承認なし' }; }
  let lastReason = '署名つき承認なし';
  for (const f of files) {
    let token; try { token = JSON.parse(fs.readFileSync(path.join(signedDir(home), f), 'utf8')); } catch { continue; }
    if (token?.payload?.bodySha256 !== hash) continue;
    const v = verifyToken(token, { home, now, body: target.body });
    if (!v.ok) { lastReason = v.reason; continue; }
    const p = v.payload;
    if (JSON.stringify(addrs(p.to)) !== JSON.stringify(addrs(target.to))) { lastReason = '宛先が承認と違う'; continue; }
    if (JSON.stringify(addrs(p.cc)) !== JSON.stringify(addrs(target.cc))) { lastReason = 'CCが承認と違う'; continue; }
    if (p.draftId && target.draftId && p.draftId !== target.draftId) { lastReason = '下書きIDが承認と違う'; continue; }
    if (!p.draftId && (p.subject ?? '') !== (target.subject ?? '')) { lastReason = '件名が承認と違う'; continue; }
    return { ok: true, payload: p, file: f };
  }
  return { ok: false, reason: lastReason };
}

// 送信チェックを全部通ったあとに使用済みにする（再利用防止）。
export function consumeSignedApproval(nonce, { home, now = Date.now() } = {}) {
  const used = readUsed(home);
  used[nonce] = new Date(now).toISOString();
  fs.mkdirSync(path.dirname(usedFile(home)), { recursive: true });
  fs.writeFileSync(usedFile(home), JSON.stringify(used, null, 1), 'utf8');
}
