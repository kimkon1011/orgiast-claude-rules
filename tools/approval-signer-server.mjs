#!/usr/bin/env node
// 金さんのスマホで「送ってよい」に指紋・顔で署名してもらうための受け口。このPCに秘密鍵は無い（署名は端末内）。
// 使い方（AI側）: node tools/approval-signer-server.mjs card --card <カードID> --to a@x.jp [--cc ..] --subject "<件名>" --body-file <本文> [--hours 12]
//   → 金さんに https://<tailscale名>/approval-signer/approve/<カードID> を渡す（本文全文・宛先が画面に出る）。
// サーバー: node tools/approval-signer-server.mjs serve [--port 8787]   （127.0.0.1 のみ。外へはtailscale serveのhttpsで公開）
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { isEntry } from './is-entry.mjs';
import { signedHome, signedDir, signerPubFile, bodySha256, challengeOf, verifyToken, SIGNED_APPROVAL_VERSION } from './lib/signed-approval.mjs';

export const pendingDir = home => path.join(signedHome(home), 'signed-approvals-pending');
const cardFile = (home, id) => path.join(pendingDir(home), `${id.replace(/[^A-Za-z0-9_-]/g, '_')}.json`);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createCard({ cardId, to, cc = [], subject = '', draftId = '', body, hours = 12 }, { home, now = Date.now() } = {}) {
  if (!cardId || !body || !to?.length) throw new Error('cardId・to・bodyは必須');
  fs.mkdirSync(pendingDir(home), { recursive: true });
  fs.writeFileSync(cardFile(home, cardId), JSON.stringify({ cardId, to, cc, subject, draftId, body, expiresAt: new Date(now + Math.min(hours, 24) * 3600000).toISOString() }), 'utf8');
}
export function loadCard(cardId, { home } = {}) { try { return JSON.parse(fs.readFileSync(cardFile(home, cardId), 'utf8')); } catch { return null; } }

// 署名対象を作る（本文SHA256は保存済み本文から計算＝画面に出る本文と同じもの）
export function buildPayload(card, { now = Date.now() } = {}) {
  const exp = Math.min(Date.parse(card.expiresAt), now + 24 * 3600000);
  const payload = { v: SIGNED_APPROVAL_VERSION, cardId: card.cardId, to: card.to, cc: card.cc ?? [], subject: card.subject ?? '', draftId: card.draftId ?? '',
    bodySha256: bodySha256(card.body), answer: '送ってよい', issuedAt: new Date(now).toISOString(), expiresAt: new Date(exp).toISOString(), nonce: randomBytes(16).toString('hex') };
  return { payload, challenge: challengeOf(payload) };
}
// 署名を受け取り、検証に通ったものだけ保存する
export function acceptAssertion(body, { home, now = Date.now() } = {}) {
  const v = verifyToken({ payload: body?.payload, assertion: body?.assertion }, { home, now });
  if (!v.ok) return { ok: false, reason: v.reason };
  fs.mkdirSync(signedDir(home), { recursive: true });
  fs.writeFileSync(path.join(signedDir(home), `${v.payload.nonce}.json`), JSON.stringify({ payload: v.payload, assertion: body.assertion }), 'utf8');
  return { ok: true, nonce: v.payload.nonce };
}
// 最初の1回だけ登録できる（公開鍵のみ保存）。登録後の差し替えは管理者ロック（tools/lock-approval-signer.ps1）で防ぐ。
export function registerKey({ credentialId, spkiB64, rpId, origin }, { home } = {}) {
  const f = signerPubFile(home);
  if (fs.existsSync(f)) return { ok: false, reason: '登録済み（差し替え不可）' };
  if (!credentialId || !spkiB64 || !rpId || !origin) return { ok: false, reason: '入力不足' };
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ rpId, origins: [origin], keys: [{ credentialId, spkiB64 }] }), 'utf8');
  return { ok: true };
}

const PAGE = (card, mount) => `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>送信承認</title>
<body style="font-family:sans-serif;max-width:640px;margin:1em auto;padding:0 1em"><h2>送信の承認（${esc(card.cardId)}）</h2>
<p><b>宛先</b> <span id=to>${esc(card.to.join(', '))}</span><br><b>CC</b> <span id=cc>${esc((card.cc ?? []).join(', ') || 'なし')}</span><br><b>件名</b> <span id=sub>${esc(card.subject || card.draftId)}</span></p>
<pre id=body style="white-space:pre-wrap;border:1px solid #888;padding:.6em">${esc(card.body)}</pre>
<button id=ok style="font-size:1.3em;padding:.6em 1.2em">送ってよい（指紋・顔で署名）</button><p id=msg></p>
<script>
const b64u=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
const fromb64u=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const M=${JSON.stringify(mount)};
document.getElementById('ok').onclick=async()=>{const m=document.getElementById('msg');try{
 const r=await (await fetch(M+'/api/challenge/${esc(card.cardId)}')).json();
 const norm=document.getElementById('body').textContent.replace(/\\r\\n/g,'\\n').trim();
 const h=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(norm)))].map(x=>x.toString(16).padStart(2,'0')).join('');
 const shown=s=>document.getElementById(s).textContent;
 if(h!==r.payload.bodySha256||r.payload.to.join(', ')!==shown('to')||(r.payload.cc.join(', ')||'なし')!==shown('cc')||(r.payload.subject||r.payload.draftId)!==shown('sub')||r.payload.answer!=='送ってよい'){m.textContent='画面の内容と署名対象が一致しません。署名しません。';return}
 const pub=await (await fetch(M+'/api/pub')).json();
 const c=await navigator.credentials.get({publicKey:{challenge:fromb64u(r.challenge),rpId:pub.rpId,userVerification:'required',allowCredentials:pub.keys.map(k=>({type:'public-key',id:fromb64u(k.credentialId)}))}});
 const a=c.response;const out=await (await fetch(M+'/api/assert',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({payload:r.payload,assertion:{credentialId:b64u(c.rawId),authenticatorData:b64u(a.authenticatorData),clientDataJSON:b64u(a.clientDataJSON),signature:b64u(a.signature)}})})).json();
 m.textContent=out.ok?'承認しました。閉じて構いません。':'失敗: '+out.reason}catch(e){m.textContent='失敗: '+e.message}};
</script>`;
const REG = mount => `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;padding:1em">
<h2>承認用の鍵を登録（最初の1回だけ）</h2><button id=r style="font-size:1.3em;padding:.6em">登録する（指紋・顔）</button><p id=m></p><script>
const b64u=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
document.getElementById('r').onclick=async()=>{const m=document.getElementById('m');try{
 const c=await navigator.credentials.create({publicKey:{challenge:crypto.getRandomValues(new Uint8Array(32)),rp:{name:'orgiast approval',id:location.hostname},user:{id:crypto.getRandomValues(new Uint8Array(16)),name:'kim',displayName:'kim'},pubKeyCredParams:[{type:'public-key',alg:-7}],authenticatorSelection:{userVerification:'required',residentKey:'discouraged'}}});
 const o=await (await fetch(${JSON.stringify(mount)}+'/api/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({credentialId:b64u(c.rawId),spkiB64:btoa(String.fromCharCode(...new Uint8Array(c.response.getPublicKey()))),rpId:location.hostname,origin:location.origin})})).json();
 m.textContent=o.ok?'登録しました。':'失敗: '+o.reason}catch(e){m.textContent='失敗: '+e.message}};</script>`;

export function handle(method, url, bodyText, { home, mount = '/approval-signer' } = {}) {
  const p = url.startsWith(mount) ? url.slice(mount.length) : url;
  const json = o => [200, 'application/json', JSON.stringify(o)];
  try {
    let m;
    if (method === 'GET' && (m = p.match(/^\/approve\/([\w-]+)$/))) { const c = loadCard(m[1], { home }); return c ? [200, 'text/html; charset=utf-8', PAGE(c, mount)] : [404, 'text/plain', 'no card']; }
    if (method === 'GET' && p === '/register') return [200, 'text/html; charset=utf-8', REG(mount)];
    if (method === 'GET' && p === '/api/pub') { const f = signerPubFile(home); return fs.existsSync(f) ? [200, 'application/json', fs.readFileSync(f, 'utf8')] : [404, 'text/plain', 'no key']; }
    if (method === 'GET' && (m = p.match(/^\/api\/challenge\/([\w-]+)$/))) { const c = loadCard(m[1], { home }); return c ? json(buildPayload(c)) : [404, 'text/plain', 'no card']; }
    if (method === 'POST' && p === '/api/assert') return json(acceptAssertion(JSON.parse(bodyText), { home }));
    if (method === 'POST' && p === '/api/register') return json(registerKey(JSON.parse(bodyText), { home }));
  } catch (e) { return [400, 'text/plain', e.message]; }
  return [404, 'text/plain', 'not found'];
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2), opt = n => args[args.indexOf(n) + 1];
  if (args[0] === 'card') {
    createCard({ cardId: opt('--card'), to: opt('--to').split(','), cc: opt('--cc')?.split(',') ?? [], subject: opt('--subject') ?? '', draftId: opt('--draft') ?? '',
      body: fs.readFileSync(opt('--body-file'), 'utf8'), hours: Number(opt('--hours') ?? 12) });
    console.log(`カード作成: /approval-signer/approve/${opt('--card')}`);
  } else if (args[0] === 'serve') {
    const port = Number(opt('--port') ?? 8787);
    http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; if (b.length > 200000) req.destroy(); });
      req.on('end', () => { const [s, t, o] = handle(req.method, req.url, b); res.writeHead(s, { 'content-type': t, 'cache-control': 'no-store' }); res.end(o); }); }).listen(port, '127.0.0.1');
    console.log(`approval-signer: http://127.0.0.1:${port}`);
  } else { console.error('card | serve'); process.exit(2); }
}
