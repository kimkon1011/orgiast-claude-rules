import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildPlan, loadPlanConfig, predictCard } from './lib/credential-plan.mjs';
import { main as ledgerCli } from './ai-account-ledger.mjs';
import { readLedger } from './lib/ai-account-ledger.mjs';

// 実HTTPの画面遷移と注入時計。秘密の値は扱わず、2欄を同じ値で入力した事象だけを模擬する。
async function fixture(t) {
  let now = 0, serial = 0;
  const ttlMs = 1500, sessions = new Map(), accounts = new Set(), inbox = new Map();
  const events = [];
  const server = http.createServer(async (req, res) => {
    const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    try {
      assert.equal(req.headers.host, 'login.account.example-shop.test');
      let body = ''; for await (const chunk of req) body += chunk;
      const input = body ? JSON.parse(body) : {};
      events.push({ path: req.url, at: now, session: input.session });
      if (req.url === '/email') {
        const session = String(++serial);
        sessions.set(session, { account: input.account, clock: null, screen: 'code' });
        inbox.set(input.account, { code: 'TEST-CODE', session });
        return send(200, { session, screen: 'code' });
      }
      if (req.url === '/inbox') return send(200, inbox.get(input.account) || {});
      if (req.url === '/reset') {
        if (!accounts.has(input.account)) return send(404, { error: '未登録' });
        inbox.set(input.account, { reset: true });
        return send(200, { screen: 'reset-mail-sent' });
      }
      if (req.url === '/reset-complete') {
        if (!inbox.get(input.account)?.reset || !input.twoFieldsEntered || !input.sameValue) return send(400, { error: '再設定不可' });
        inbox.set(input.account, { resetComplete: true });
        return send(200, { resetComplete: true });
      }
      if (req.url === '/signin') {
        const fresh = !input.session;
        const ok = fresh && accounts.has(input.account) && inbox.get(input.account)?.resetComplete;
        return send(ok ? 200 : 403, { signedIn: Boolean(ok), fresh });
      }
      const session = sessions.get(input.session);
      if (!session) return send(404, { error: '画面なし' });
      if (req.url === '/code') {
        if (input.code !== inbox.get(session.account)?.code) return send(400, { error: '認証失敗' });
        session.clock = now; session.screen = 'name';
        return send(200, { screen: 'name', clockStarted: now });
      }
      if (session.clock === null || now - session.clock >= ttlMs) return send(410, { error: 'セッション切れ' });
      if (req.url === '/name' && session.screen === 'name') {
        session.nameReady = Boolean(input.preparedName); session.screen = 'password';
        return send(200, { screen: 'password', fields: ['パスワード', 'パスワード再入力'] });
      }
      if (req.url === '/password' && session.screen === 'password') {
        if (!input.twoFieldsEntered || !input.sameValue) return send(400, { error: '2欄が未入力または不一致' });
        session.filled = true; return send(200, { screen: 'password', buttons: ['確認に進む'] });
      }
      if (req.url === '/confirm' && session.filled && session.nameReady) {
        session.screen = 'confirm'; return send(200, { screen: 'confirm', buttons: ['登録する'] });
      }
      if (req.url === '/register' && session.screen === 'confirm') {
        accounts.add(session.account); session.screen = 'complete'; return send(200, { screen: 'complete' });
      }
      return send(400, { error: '順序不正' });
    } catch { send(500, { error: '模擬サイトエラー' }); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const call = (route, input) => new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: server.address().port, path: route, method: 'POST',
      headers: { Host: 'login.account.example-shop.test', 'Content-Type': 'application/json' } }, res => {
      let body = ''; res.on('data', chunk => body += chunk); res.on('end', () => resolve({ status: res.statusCode, ...JSON.parse(body) }));
    });
    req.on('error', reject); req.end(JSON.stringify(input));
  });
  const refresh = async account => {
    const { session } = await call('/email', { account });
    const { code } = await call('/inbox', { account });
    assert.equal((await call('/code', { session, code })).status, 200);
    assert.equal((await call('/name', { session, preparedName: true })).status, 200);
    return session;
  };
  return { call, refresh, events, ttlMs, get now() { return now; }, advance(ms) { now += ms; } };
}

const domain = 'example-shop.test';
const url = `http://login.account.${domain}/register`;
const inventory = [{ store: '1password', title: '個人用', urls: [`http://www.${domain}/`], username: 'personal@example.net' }];
const config = { ...loadPlanConfig(), siteGroups: { shop: [domain] }, sites: { [domain]: { signupSessionTtlMin: 0.025, finalButtons: ['確認に進む', '登録する'] } }, keepWarmMarginMin: 0.01 };
const planFor = account => buildPlan({ flow: 'signup', url, account, actor: 'fuwa', inventory, ledger: [], selfStore: 'unknown', now: '2026-12-13T00:00:00Z' }, config);
const cardUrl = `https://agent.meta.ai/connect/browser-credentials#page_url=${encodeURIComponent(url)}&password_label=${encodeURIComponent('パスワードを作成')}`;
function mockCard() {
  const predicted = predictCard({ cardUrl, inventory, config });
  return { ...predicted, screen: '既存項目の設定', fields: [] };
}
const type = (site, session) => site.call('/password', { session, twoFieldsEntered: true, sameValue: true });
const finish = async (site, session) => {
  assert.equal((await site.call('/confirm', { session })).screen, 'confirm');
  assert.equal((await site.call('/register', { session })).screen, 'complete');
};

test('A 事故30の旧手順：空振りカード2回＋期限切れからの直接入力2回＝4回', async t => {
  const site = await fixture(t), account = 'someone@example.com';
  let session = await site.refresh(account), touches = 0;
  for (let i = 0; i < 2; i++) {
    touches++; const card = mockCard(); assert.equal(card.card.wouldOpen, 'existing-item'); assert.deepEqual(card.fields, []);
  }
  site.advance(site.ttlMs + 1); // 準備と人待ちで時間切れ
  touches++;
  assert.equal((await type(site, session)).error, 'セッション切れ');
  // 「押さずに戻す」ため確定されず、確認時にも失効している。
  assert.equal((await site.call('/confirm', { session })).error, 'セッション切れ');
  session = await site.refresh(account);
  touches++; assert.equal((await type(site, session)).status, 200); await finish(site, session);
  assert.equal(touches, 4);
  assert.equal((await site.call('/signin', { account })).signedIn, false); // 保存・再設定の証拠もない
});

test('B AIメール：段取り表でカード0回・人0回、mail-resetで別セッションからサインイン', async t => {
  const site = await fixture(t), account = 'lahaina.ushimado@gmail.com', plan = planFor(account);
  const ledgerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'credential-plan-e2e-'));
  t.after(() => fs.rmSync(ledgerDir, { recursive: true, force: true }));
  assert.equal(plan.secret.strategy, 'ai-typed-mail-reset'); assert.equal(plan.human.touches, 0);
  assert.equal(plan.secret.store, 'mail-reset'); assert.equal(plan.card.usable, false);
  let cards = 0, touches = 0, session;
  const executed = [];
  for (const step of plan.steps) {
    executed.push(step.n);
    if (/保管庫へ書けるかを確かめる/.test(step.what)) continue; // 模擬保管庫はAI書込不可と確認
    if (/時計が動かない準備/.test(step.what)) site.advance(5000); // 時計が始まる前に済ませる
    else if (/時計が動き出す手順/.test(step.what)) session = await site.refresh(account);
    else if (/パスワード欄では AI が生成/.test(step.what)) assert.equal((await type(site, session)).status, 200);
    else if (/最後のボタンまで押したら/.test(step.what)) await finish(site, session);
    else if (/置き場所 mail-reset/.test(step.what)) {
      assert.equal((await site.call('/reset', { account })).status, 200);
      assert.equal((await site.call('/inbox', { account })).reset, true);
    } else if (/新しいブラウザ/.test(step.what)) {
      assert.equal((await site.call('/reset-complete', { account, twoFieldsEntered: true, sameValue: true })).resetComplete, true);
      const fresh = await site.call('/signin', { account }); assert.equal(fresh.signedIn, true); assert.equal(fresh.fresh, true);
    } else if (/add → prove/.test(step.what)) {
      const deps = { output: () => {}, now: '2026-12-13T00:01:00Z', env: {} };
      const common = ['--dir', ledgerDir, '--domain', domain, '--username', account];
      assert.equal(ledgerCli(['add', ...common, '--service', domain, '--created-by', 'fuwa'], deps), 0);
      assert.equal(ledgerCli(['prove', ...common, '--store', plan.secret.store, '--proof', `${account} の受信箱で再設定メールを確認`,
        '--fresh-signin-context', '新しいセッションから再設定経路でサインイン成功'], deps), 0);
    }
    if (step.who === 'human') touches++;
    if (plan.secret.strategy === 'card-new-item') cards++;
  }
  assert.equal(executed.length, plan.steps.length); assert.equal(touches, 0); assert.equal(cards, 0);
  assert.ok(site.events.find(event => event.path === '/code').at >= 5000);
  const [entry] = readLedger(ledgerDir);
  assert.equal(entry.card.store, 'mail-reset'); assert.equal(entry.validation.complete, true);
});

for (const arrivalMs of [100, 5000]) test(`B 個人メール：到着${arrivalMs}msでも人1回・カード0回で最終ボタンまで完了`, async t => {
  const site = await fixture(t), account = 'someone@example.com', plan = planFor(account);
  assert.equal(plan.secret.strategy, 'takeover-human-typed'); assert.equal(plan.human.touches, 1);
  assert.match(plan.human.message, /確認に進む → 登録する」まで押してください/);
  assert.match(plan.steps[3].what, /2回目の依頼を送らない/);
  site.advance(5000); // 氏名等の準備を先に終える
  let session = await site.refresh(account), requests = 1, touches = 0, cards = 0, waited = 0, refreshes = 0;
  const interval = (plan.session.ttlMin - plan.session.keepWarmMarginMin) * 60_000;
  while (waited + interval < arrivalMs) {
    site.advance(interval); waited += interval;
    session = await site.refresh(account); refreshes++;
  }
  site.advance(arrivalMs - waited);
  touches++; assert.equal((await type(site, session)).status, 200);
  await finish(site, session); // 引き継いだ人が続けて押す。AIへ戻す待ち時間はない
  assert.equal(touches, 1); assert.equal(requests, 1); assert.equal(cards, 0);
  assert.equal(refreshes > 0, arrivalMs > site.ttlMs);
  assert.equal(plan.secret.store, 'secure-vault');
  assert.match(plan.steps.at(-1).what, /^仕上げ：.*同じ画面で secure-vault への保存まで/);
});

test('事故33：人が登録完了して未保存でも16分後のsweepが再設定を指示し、prove後は0件になる', async t => {
  const site = await fixture(t), account = 'lahaina.ushimado@gmail.com';
  const ledgerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'credential-plan-incident33-'));
  t.after(() => fs.rmSync(ledgerDir, { recursive: true, force: true }));
  const state = path.join(ledgerDir, 'sweep-state.json'), inbox = path.join(ledgerDir, 'inbox.txt'), output = [];
  const deps = now => ({ output: text => output.push(text), now, env: {} });

  const session = await site.refresh(account);
  assert.equal((await type(site, session)).status, 200); await finish(site, session);
  const common = ['--dir', ledgerDir, '--domain', domain, '--username', account];
  assert.equal(ledgerCli(['add', ...common, '--service', '楽天型fixture', '--signup-email', account, '--created-by', 'fuwa', '--store', 'secure-vault', '--password-origin', 'human-typed'], deps('2026-12-14T00:00:00Z')), 0);
  assert.equal(ledgerCli(['sweep', '--dir', ledgerDir, '--state', state, '--inbox', inbox, '--overdue-minutes', '15'], deps('2026-12-14T00:16:00Z')), 2);
  const overdue = fs.readFileSync(path.join(ledgerDir, '_overdue.md'), 'utf8');
  assert.match(overdue, /楽天型fixture/); assert.match(overdue, /再設定を自分で発行/); assert.match(overdue, /金さんに聞かない/);

  assert.equal((await site.call('/reset', { account })).status, 200);
  assert.equal((await site.call('/reset-complete', { account, twoFieldsEntered: true, sameValue: true })).resetComplete, true);
  const fresh = await site.call('/signin', { account }); assert.equal(fresh.signedIn, true); assert.equal(fresh.fresh, true);
  assert.equal(ledgerCli(['prove', ...common, '--store', 'secure-vault', '--proof', '模擬保管庫一覧に1件', '--fresh-signin-context', '新しい模擬セッションで保存ログインだけで成功'], deps('2026-12-14T00:17:00Z')), 0);
  assert.equal(ledgerCli(['sweep', '--dir', ledgerDir, '--state', state, '--inbox', inbox], deps('2026-12-14T00:18:00Z')), 0);
  assert.match(fs.readFileSync(path.join(ledgerDir, '_overdue.md'), 'utf8'), /保存漏れ 0件/);
});
