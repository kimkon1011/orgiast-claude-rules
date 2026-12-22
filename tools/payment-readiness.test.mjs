import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadPlanConfig, buildPlan, CredentialPlanError } from './lib/credential-plan.mjs';
import { normalizePaymentInventory, decidePaymentReadiness } from './lib/payment-readiness.mjs';
import { main as planMain } from './credential-plan.mjs';
import { main as fillMain } from './op-fill.mjs';
import { regexJudge, classifyMessage } from './lib/ask-classifier.mjs';
import { resolveNeed, redactSecrets } from './lib/need-resolver.mjs';

const config = loadPlanConfig(), payer = config.payers.lahaina;
const now = '2026-12-15T00:00:00Z';
const base = { flow: 'purchase', url: 'https://cart.step.rakuten.co.jp/payment', account: 'lahaina.ushimado@gmail.com', actor: 'fuwa', payer: 'lahaina', now };
const fresh = () => ({ checkedAt: now, siteSavedCard: { status: 'absent', cvvAtCheckout: 'no' }, vault: {
  tokenPresent: true, vault: payer.vault, items: [{ id: 'mock-card', title: '会社カード', category: 'CREDIT_CARD' }],
  fieldsResolved: { cardholder: true, number: true, expiry: true, cvv: true } } });
const p01 = () => ({ checkedAt: now, siteSavedCard: { status: 'absent', cvvAtCheckout: 'no' }, vault: { tokenPresent: false, vault: payer.vault, items: [] } });
const build = (inventory, changes = {}) => buildPlan({ ...base, paymentInventory: inventory, ...changes }, config);
const mockValues = { number: '4111111111111111', expiry: '12/30', cvv: '123', cardholder: 'MOCK HOLDER' };
const mockToken = 'mock-service-account-token';
function noSecrets(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  // 真偽だけを比較し、失敗時も模擬値を expected / actual に出さない。
  assert.ok(![...Object.values(mockValues), mockToken, '4111'].some(secret => text.includes(secret)), '出力に秘密の模擬値を含めない');
}
function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'payment-readiness-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir;
}
function jsonFile(dir, name, value) { const file = path.join(dir, name); fs.writeFileSync(file, JSON.stringify(value)); return file; }
const planArgs = ['plan', '--flow', 'purchase', '--url', base.url, '--account', base.account, '--actor', base.actor, '--payer', base.payer];
async function cli(t, inventory, extra = []) {
  const dir = temp(t), out = [];
  const args = [...planArgs, ...(inventory ? ['--payment-inventory', jsonFile(dir, 'inventory.json', inventory)] : []), ...extra];
  const code = await planMain(args, { config, env: {}, now, output: line => out.push(line), home: dir });
  return { code, text: out.join('\n'), dir };
}

test('P01 事故42：整備の順序・終了2・保存・支払い点検がカートより先', async t => {
  const plan = build(p01());
  assert.equal(plan.payment.verdict, 'SETUP_REQUIRED');
  assert.deepEqual(plan.payment.setup.map(step => [step.who, step.humanTouches, step.oneTime]), [['kim', 1, true], ['card-holder', 1, true], ['claude-code', 0, true]]);
  assert.doesNotMatch(plan.payment.setup[0].what, /keyserve/);
  assert.match(plan.payment.setup[0].what, /~\/.claude\/op-lahaina\.env/);
  assert.match(plan.steps[0].what, /^支払いの点検/);
  assert.ok(plan.steps.findIndex(step => /カートへ入れ/.test(step.what)) > 0);
  assert.ok(plan.delegation.indexOf('支払いの点検') < plan.delegation.indexOf('カートへ入れ'));
  const dir = temp(t), result = await cli(t, p01(), ['--write', dir]);
  assert.equal(result.code, 2); assert.match(result.text, /^支払い未整備：SETUP_REQUIRED/);
  assert.equal(fs.readdirSync(dir).length, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]))).payment.verdict, 'SETUP_REQUIRED');
  noSecrets(result.text);
});
test('P02 点検なしは NOT_CHECKED・終了2', async t => {
  assert.equal(build(null).payment.verdict, 'NOT_CHECKED');
  const result = await cli(t, null); assert.equal(result.code, 2); assert.match(result.text, /^支払い未整備：NOT_CHECKED（NO_INVENTORY）/);
});
test('P03 25時間前の点検は NOT_CHECKED', () => {
  const inventory = fresh(); inventory.checkedAt = new Date(Date.parse(now) - 25 * 3600_000).toISOString();
  assert.equal(build(inventory).payment.verdict, 'NOT_CHECKED');
});
test('P04 保存カード・CVV不要ならふわで READY・入力0回・承認ゲートが最後', () => {
  const inventory = p01(); inventory.siteSavedCard.status = 'present';
  const plan = build(inventory);
  assert.equal(plan.payment.verdict, 'READY'); assert.equal(plan.payment.method, 'site-saved');
  assert.equal(plan.payment.executor, 'fuwa'); assert.equal(plan.payment.humanTouchesAtPayment, 0);
  assert.match(plan.steps.at(-1).what, /注文の確定は承認ゲート/);
  assert.equal(decidePaymentReadiness({ payer, actor: config.actors.fuwa, inventory, domain: 'rakuten.co.jp', now }).executor, 'fuwa');
});
test('P05 Claude Code・保管庫の全参照解決は op-fill', () => {
  const plan = build(fresh(), { actor: 'claude-code' });
  assert.equal(plan.payment.verdict, 'READY'); assert.equal(plan.payment.method, 'op-fill');
  assert.equal(plan.payment.executor, 'claude-code'); assert.equal(plan.payment.humanTouchesAtPayment, 0);
});
test('P06 カード0件なら登録1回だけ', () => {
  const inventory = fresh(); inventory.vault.items = [];
  const result = build(inventory, { actor: 'claude-code' }).payment;
  assert.equal(result.verdict, 'SETUP_REQUIRED'); assert.deepEqual(result.setup.map(step => [step.who, step.humanTouches]), [['card-holder', 1]]);
});
test('P07 CVV参照だけ不明ならAIの欄名確認だけ', () => {
  const inventory = fresh(); inventory.vault.fieldsResolved.cvv = false;
  const result = build(inventory, { actor: 'claude-code' }).payment;
  assert.equal(result.verdict, 'SETUP_REQUIRED'); assert.deepEqual(result.setup.map(step => [step.who, step.humanTouches]), [['ai', 0]]);
});
test('P08 秘密らしいキーの文字列・数値を拒否しCLI出力へ漏らさない', async t => {
  const inventory = fresh(); inventory.number = mockValues.number;
  const result = await cli(t, inventory); assert.equal(result.code, 64); noSecrets(result.text);
  for (const key of ['number', 'ccnum', 'cvv', 'cvc', 'card_number', 'securityCode', 'expiry', 'password', 'token']) {
    assert.throws(() => normalizePaymentInventory({ nested: { [key]: mockValues.number } }), error => error instanceof CredentialPlanError && error.message === '秘密の値を点検結果に入れない');
    assert.throws(() => normalizePaymentInventory({ nested: { [key]: Number(mockValues.cvv) } }), CredentialPlanError);
  }
  assert.equal(normalizePaymentInventory(fresh()).vault.fieldsResolved.number, true);
});
test('P09 許可外の買い先は MERCHANT_NOT_ALLOWED', () => {
  const result = build(fresh(), { url: 'https://amazon.co.jp/payment' }).payment;
  assert.equal(result.verdict, 'SETUP_REQUIRED'); assert.equal(result.reasons[0].code, 'MERCHANT_NOT_ALLOWED');
});
test('P10 トークンなしではopを一度も起動しない', async () => {
  let calls = 0; const out = [];
  const code = await planMain(['payment-inventory', '--payer', 'lahaina', '--json'], { config, env: {}, now,
    executeOp: () => { calls++; throw new Error('呼んではいけない'); }, output: line => out.push(line) });
  assert.equal(code, 0); assert.equal(calls, 0); assert.equal(JSON.parse(out.join('')).vault.tokenPresent, false);
  assert.equal(JSON.parse(out.join('')).siteSavedCard.status, 'unchecked');
});
test('P11 点検はメタデータと成否だけを残し、標準出力を無視する', async () => {
  const calls = [], out = [];
  const code = await planMain(['payment-inventory', '--payer', 'lahaina', '--json'], { config, env: { [payer.tokenEnv]: mockToken }, now,
    output: line => out.push(line), executeOp: (args, options) => {
      calls.push(args); assert.ok(options.env.OP_SERVICE_ACCOUNT_TOKEN === mockToken);
      if (args[0] === 'item') return { status: 0, stdout: JSON.stringify([{ ...fresh().vault.items[0], number: mockValues.number, token: mockToken }]) };
      assert.deepEqual(options.stdio, ['ignore', 'ignore', 'pipe']);
      const field = args[1].split('/').at(-1);
      return { status: field === 'cvv' ? 1 : 0, stdout: mockValues[field], stderr: mockToken };
    } });
  assert.equal(code, 0); assert.equal(calls.length, 5); noSecrets(out.join('\n'));
  const inventory = JSON.parse(out.join(''));
  assert.deepEqual(Object.keys(inventory.vault.items[0]), ['id', 'title', 'category']);
  assert.deepEqual(inventory.vault.fieldsResolved, { cardholder: true, number: true, expiry: true, cvv: false });
});

const page = { type: 'page', url: base.url, webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/mock' };
function fillFixture(t, changes = {}) {
  const out = [], requests = [], dir = temp(t), reads = [], map = { number: '#number', expiry: '#expiry', cvv: '#cvv', cardholder: '#cardholder' };
  const args = ['--payer', 'lahaina', '--cdp', 'http://127.0.0.1:9222', '--page-host', 'cart.step.rakuten.co.jp', '--map', jsonFile(dir, 'map.json', map)];
  const deps = { config, env: { [payer.tokenEnv]: mockToken }, output: line => out.push(line), fetchPages: async () => [page],
    executeOp: (args, options) => {
      reads.push(args); assert.ok(options.env.OP_SERVICE_ACCOUNT_TOKEN === mockToken);
      return args[0] === 'item' ? { status: 0, stdout: JSON.stringify(fresh().vault.items) }
        : { status: 0, stdout: mockValues[args[1].split('/').at(-1)] + '\r\n' };
    }, connect: async () => ({ send: async (method, params) => { requests.push({ method, params }); return { result: { value: true } }; }, close() {} }), ...changes };
  return { args, deps, out, requests, reads };
}
test('P12 非ローカルCDPを拒否', async t => {
  const f = fillFixture(t); f.args[3] = 'http://10.0.0.5:9222';
  assert.equal(await fillMain(f.args, f.deps), 64); assert.equal(f.reads.length, 0); noSecrets(f.out.join('\n'));
});
test('P13 買い先許可リスト外のページを拒否', async t => {
  const f = fillFixture(t, { fetchPages: async () => [{ ...page, url: 'https://evil.example/payment' }] });
  assert.equal(await fillMain(f.args, f.deps), 64); assert.equal(f.reads.length, 0);
  f.args[5] = 'evil.example'; assert.equal(await fillMain(f.args, f.deps), 64);
});
test('P14 4欄の値はinsertTextだけに渡し、式と出力に出さない', async t => {
  const f = fillFixture(t); assert.equal(await fillMain(f.args, f.deps), 0);
  const inserts = f.requests.filter(request => request.method === 'Input.insertText');
  assert.equal(inserts.length, 4);
  assert.ok(inserts.every((request, i) => request.params.text === Object.values(mockValues)[i]), '対応した模擬値を挿入する');
  noSecrets(f.requests.filter(request => request.method === 'Runtime.evaluate'));
  noSecrets(f.out.join('\n'));
  assert.deepEqual(f.out, Object.keys(mockValues).map(field => `${field}：入力済み`));
});
const speech15 = 'カード入力画面の用意ができました。ブラウザを引き継いで、株式会社ラハイナのカードを入力し、そのまま注文確定まで進めてください。確定したら、注文番号の確認と出荷・到着の見張りはこちらで入れます。';
const speech16 = '1Passwordはこのブラウザではサインインしておらず、呼び出せませんでした。サインインにはマスターパスワードが要るので、そこは私では代われません。カード入力フォームは開いたまま待たせています。ブラウザを引き継いで、ラハイナのカードをそのまま入力してもらうのが一番早いです。';
test('P15 23:43:24 カード入力の依頼はpayment hardとNO_NEXT_TIME', async () => {
  const result = regexJudge(speech15);
  assert.ok(result.items.some(item => item.kind === 'ASK_KIM' && item.need === 'payment' && item.hard));
  assert.equal(result.items.filter(item => item.kind === 'NO_NEXT_TIME').length, 1);
  const judged = await classifyMessage(speech15, { llm: async () => ({ items: [] }), llm2: async () => ({ items: [] }) });
  assert.equal(judged.need, 'payment'); assert.equal(judged.judges.decidedBy, 'hard');
});
test('P16 23:52:52 支払い入力の差し戻しと改善案の欠落を止める', () => {
  const result = regexJudge(speech16);
  assert.ok(result.items.some(item => ['ASK_KIM', 'GIVEUP'].includes(item.kind) && item.hard));
  assert.ok(result.items.some(item => item.kind === 'NO_NEXT_TIME'));
});
test('P17 次からの改善案があればNO_NEXT_TIMEは出さない', () => {
  for (const speech of [speech15, speech16]) {
    const result = regexJudge(speech + '次から：楽天アカウントにカードを保存し、以後の注文は保存カードで AI が進めます。');
    assert.ok(!result.items.some(item => item.kind === 'NO_NEXT_TIME'));
  }
});
test('P18 普通の進捗報告はNO_NEXT_TIMEを出さない', () => {
  assert.ok(!regexJudge('プリンターをカートに入れました。価格は 43,450円です。').items.some(item => item.kind === 'NO_NEXT_TIME'));
});

test('P19 envになくローカルtokenFileにあるトークンをpayment-inventoryが使い、値を出力しない', async t => {
  const home = temp(t), tokenDir = path.join(home, '.claude'), out = [], calls = [];
  fs.mkdirSync(tokenDir, { recursive: true });
  fs.writeFileSync(path.join(tokenDir, 'op-lahaina.env'), `${payer.tokenEnv}=${mockToken}\n`);
  const code = await planMain(['payment-inventory', '--payer', 'lahaina', '--json'], { config, env: {}, home, now,
    output: line => out.push(line), executeOp: (args, options) => {
      calls.push(args); assert.equal(options.env.OP_SERVICE_ACCOUNT_TOKEN, mockToken);
      if (args[0] === 'item') return { status: 0, stdout: JSON.stringify(fresh().vault.items) };
      return { status: 0, stdout: mockValues[args[1].split('/').at(-1)] };
    } });
  assert.equal(code, 0); assert.equal(calls.length, 5);
  assert.equal(JSON.parse(out.join('')).vault.tokenPresent, true);
  noSecrets(out.join('\n'));
  const fill = fillFixture(t, { env: {}, home });
  assert.equal(await fillMain(fill.args, fill.deps), 0);
  assert.equal(fill.reads.length, 5);
  noSecrets(fill.out.join('\n'));
});

test('P20 envにもtokenFileにも無ければopを呼ばず、ファイル不存在でも例外にしない', async t => {
  const home = temp(t), out = []; let calls = 0;
  const code = await planMain(['payment-inventory', '--payer', 'lahaina', '--json'], { config, env: {}, home, now,
    output: line => out.push(line), executeOp: () => { calls++; throw new Error('呼んではいけない'); } });
  assert.equal(code, 0); assert.equal(calls, 0);
  assert.equal(JSON.parse(out.join('')).vault.tokenPresent, false);
  noSecrets(out.join('\n'));
});

test('支払いのneed-resolverはpurchaseと4経路を扱う', async () => {
  const result = await resolveNeed({ need: 'payment', service: 'rakuten.co.jp', at: now }, { planConfig: config, readPlans: async () => [build(p01())] });
  assert.deepEqual(result.routes.map(route => route.id), ['credential-plan', 'site-saved-card', 'payer-vault', 'payment-setup']);
  assert.equal(result.routes[0].status, 'found'); assert.match(result.routes[0].evidence, /SETUP_REQUIRED/);
});
test('op-fillはトークンなし・dry-run・参照失敗・フォーカス失敗で値を漏らさない', async t => {
  const missing = fillFixture(t, { env: {} });
  assert.equal(await fillMain(missing.args, missing.deps), 3); assert.equal(missing.reads.length, 0);
  assert.equal(await fillMain([...missing.args, '--dry-run'], missing.deps), 0); assert.equal(missing.reads.length, 0); noSecrets(missing.out.join('\n'));
  const failed = fillFixture(t, { executeOp: () => { throw new Error(mockToken); } });
  assert.equal(await fillMain(failed.args, failed.deps), 64); noSecrets(failed.out.join('\n'));
  const noFocus = fillFixture(t, { connect: async () => ({ send: async method => { assert.equal(method, 'Runtime.evaluate'); return { result: { value: false } }; }, close() {} }) });
  assert.equal(await fillMain(noFocus.args, noFocus.deps), 1); noSecrets(noFocus.out.join('\n'));
});
test('保存カードのCVV補完・不明なCVV・期限境界・保管庫不一致', () => {
  const inventory = fresh(); inventory.siteSavedCard = { status: 'present', cvvAtCheckout: 'yes' };
  assert.equal(build(inventory, { actor: 'claude-code' }).payment.method, 'site-saved+op-fill-cvv');
  const fuwa = build(inventory).payment; assert.equal(fuwa.verdict, 'SETUP_REQUIRED');
  assert.equal(fuwa.setup.length, 1); assert.equal(fuwa.setup[0].who, 'claude-code'); assert.equal(fuwa.unknowns.length, 1);
  inventory.siteSavedCard.cvvAtCheckout = 'unknown'; assert.equal(build(inventory).payment.verdict, 'SETUP_REQUIRED');
  inventory.checkedAt = new Date(Date.parse(now) - 24 * 3600_000).toISOString();
  assert.equal(build(inventory, { actor: 'claude-code' }).payment.verdict, 'READY');
  inventory.vault.vault = 'different-vault'; assert.equal(build(inventory, { actor: 'claude-code' }).payment.verdict, 'SETUP_REQUIRED');
  inventory.checkedAt = 'invalid'; assert.equal(build(inventory).payment.verdict, 'NOT_CHECKED');
});
test('CLI実プロセスもP01の終了2と先頭行を返す（opは使わない）', t => {
  const inventory = p01(); inventory.checkedAt = new Date().toISOString();
  const dir = temp(t), file = jsonFile(dir, 'p01.json', inventory);
  const result = spawnSync(process.execPath, ['tools/credential-plan.mjs', ...planArgs, '--payment-inventory', file], { encoding: 'utf8' });
  assert.equal(result.status, 2); assert.match(result.stdout, /^支払い未整備：SETUP_REQUIRED/); noSecrets(result.stdout + result.stderr);
});

test('見張りの引用・判定入力でも支払いの値を伏せる', () => {
  noSecrets(redactSecrets({ number: mockValues.number, cvv: mockValues.cvv, expiry: mockValues.expiry, token: mockToken }));
  noSecrets(redactSecrets(`カード番号：${mockValues.number} セキュリティコード：${mockValues.cvv} 有効期限：${mockValues.expiry}`));
  assert.equal(redactSecrets({ fieldsResolved: { number: true, cvv: false } }).fieldsResolved.number, true);
});

test('op-fillはページの曖昧さ・リモートWebSocket・ドメインの偽装を拒否する', async t => {
  for (const pages of [[page, page], [{ ...page, webSocketDebuggerUrl: 'ws://10.0.0.5:9222/devtools/page/mock' }],
    [{ ...page, url: 'https://cart.step.rakuten.co.jp.evil.example/payment' }]]) {
    const f = fillFixture(t, { fetchPages: async () => pages });
    assert.equal(await fillMain(f.args, f.deps), 64); assert.equal(f.reads.length, 0); noSecrets(f.out.join('\n'));
  }
});

test('purchaseはpayer必須、保存カードの未点検を整備へ明示する', async t => {
  const out = [];
  assert.equal(await planMain(planArgs.slice(0, -2), { config, env: {}, now, home: temp(t), output: line => out.push(line) }), 64);
  const inventory = p01(); inventory.siteSavedCard = { status: 'unchecked' };
  const result = build(inventory).payment;
  assert.equal(result.setup.at(-1).who, 'ai'); assert.match(result.setup.at(-1).what, /値は読まない/);
  assert.equal(result.unknowns.length, 1);
});
