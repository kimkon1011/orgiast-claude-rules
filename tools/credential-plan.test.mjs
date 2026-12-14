import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { loadPlanConfig, siteKey, normalizeInventory, buildPlan, renderPlan, planFilename, savePlan, loadPlans, findPlan, predictCard } from './lib/credential-plan.mjs';
import { main, readChromeInventory, INVENTORY_SQL } from './credential-plan.mjs';

const config = loadPlanConfig();
const url = 'https://login.account.rakuten.com/sso/register';
const inventory = [{ store: '1password', title: 'rakuten.com', urls: ['https://www.rakuten.co.jp/'], username: 'kimkon1011@yahoo.co.jp' }];
const base = { flow: 'signup', url, account: 'lahaina.ushimado@gmail.com', actor: 'fuwa', inventory, ledger: [], selfStore: 'unknown', now: '2026-12-13T00:00:00Z' };
const cardUrl = 'https://agent.meta.ai/connect/browser-credentials#page_url=https%3A%2F%2Flogin.account.rakuten.com%2Fsso%2Fregister&password_label=%E3%83%91%E3%82%B9%E3%83%AF%E3%83%BC%E3%83%89%E3%82%92%E4%BD%9C%E6%88%90';
const build = changes => buildPlan({ ...base, ...changes }, config);
function temp(t) { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'credential-plan-test-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; }

test('正本の置換節は指定原稿と一致し、統合したrule-blockの印と事例を保持する', () => {
  const master = fs.readFileSync(new URL('../RULES-MASTER.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const start = master.indexOf('### パスワードは、サイトに触る前に「段取り表」を作ってから扱う');
  assert.ok(start >= 0);
  // 指示で渡された rule-section.md の原稿（9804 bytes、LF）のハッシュ。
  assert.equal(createHash('sha256').update(Buffer.from(master.slice(start)).subarray(0, 9804)).digest('hex'),
    '3e8e05279fc5182b947774eae2d469087c3d36fbc04316b0762a76554ddb5907');
  assert.doesNotMatch(master, /^### AI が外部アカウントを作ったら/m);
  for (const id of ['fbb629243116f717', 'e30c309a9ce3b564', 'bf18c5a09aeaac39', '6aefa5e70259c98a']) {
    assert.ok(master.includes(`<a id="rule-${id}"></a>\n<!-- rule-block:${id} -->`));
  }
  assert.match(master, /出どころの順は「パスワードは、サイトに触る前に『段取り表』を作ってから扱う」/);
  assert.match(master, /この節の経路の順序は、確認コード・認証URL・再設定リンクを取る時の順序として使う。/);
});

test('事故30：同じ会社の別ドメインの個人用ログインにカードが結びつく', () => {
  const plan = build();
  assert.deepEqual(siteKey(url, config), { host: 'login.account.rakuten.com', domain: 'rakuten.com', group: config.siteGroups.rakuten });
  assert.equal(plan.sameSite.length, 1); assert.equal(plan.sameSite[0].matchesAccount, false);
  assert.equal(plan.card.wouldOpen, 'existing-item'); assert.equal(plan.card.usable, false);
  assert.match(plan.card.reason, /事故30 で実測/);
  assert.equal(plan.secret.strategy, 'ai-typed-mail-reset'); assert.equal(plan.secret.store, 'mail-reset');
  assert.equal(plan.human.touches, 0); assert.equal(plan.human.message, null); assert.equal(plan.session, null);
  assert.match(plan.unknowns.join('\n'), /保管庫へ書けるか未確認/);
  assert.match(plan.steps[0].what, /保管庫へ書けるかを確かめる/);
  assert.equal(plan.checks.length, 7);
  assert.equal(plan.passwordOrigin, 'ai-generated');
  assert.match(plan.delegation, /ai-account-ledger check --domain rakuten\.com --username lahaina\.ushimado@gmail\.com.*終了コード 0/s);
  for (const text of [JSON.stringify(plan), renderPlan(plan)]) assert.ok(!text.includes(inventory[0].username));
  assert.match(renderPlan(plan), /ki\*\*\*@yahoo.co.jp/);
  assert.match(plan.delegation, /入力カードを出さない/); assert.doesNotMatch(plan.delegation, /必要なら/);
});

test('AI が読めないアカウントはテイクオーバー1回、時計の直後に依頼し最後まで押す', () => {
  const plan = build({ account: 'someone@example.com' });
  assert.equal(plan.secret.strategy, 'takeover-human-typed'); assert.equal(plan.human.touches, 1);
  assert.equal(plan.human.surface, 'takeover'); assert.equal(plan.session.ttlSource, 'default'); assert.equal(plan.session.ttlMin, 10);
  assert.match(plan.steps[0].what, /準備/); assert.match(plan.steps[1].what, /時計が動き出す手順/); assert.match(plan.steps[2].what, /その直後に人へ依頼/);
  assert.match(plan.steps[3].what, /2回目の依頼を送らない/);
  assert.equal(plan.steps.length, 6); assert.match(plan.steps[4].what, /登録完了を画面で確かめる/);
  assert.match(plan.human.message, /確認に進む → 登録する」まで押してください/); assert.doesNotMatch(plan.human.message, /押さず/);
  assert.equal(plan.secret.store, 'secure-vault'); assert.equal(plan.passwordOrigin, 'human-typed');
  assert.match(plan.human.message, /同じ画面で secure-vault への保存まで/);
  assert.match(plan.steps.at(-1).what, /^仕上げ：.*依頼は1回のまま増やさない.*prove/);
  assert.doesNotMatch(renderPlan(plan), /置き場所なし/);
});

test('新規カードと自己保存の優先順位、Claude Code の human-login', () => {
  const card = build({ inventory: [] });
  assert.equal(card.card.wouldOpen, 'new-item'); assert.equal(card.card.usable, true);
  assert.equal(card.secret.strategy, 'card-new-item'); assert.equal(card.human.touches, 1); assert.equal(card.human.surface, 'card');
  assert.equal(card.passwordOrigin, 'human-typed'); assert.match(card.steps.at(-1).what, /^仕上げ：/);
  assert.match(card.human.message, /新しい項目として保存/);
  for (const inventory of [[], base.inventory]) {
    const own = build({ inventory, selfStore: 'yes' });
    assert.equal(own.secret.strategy, 'ai-generate-store'); assert.equal(own.human.touches, 0);
    assert.equal(own.human.message, null); assert.equal(own.session, null);
  }
  const cc = build({ actor: 'claude-code', account: 'someone@example.com', selfStore: 'no' });
  assert.equal(cc.card, null); assert.equal(cc.secret.strategy, 'human-login'); assert.equal(cc.human.surface, 'human-login');
  assert.match(cc.delegation, /tools\/lib\/human-login.mjs/);
  assert.equal(cc.secret.store, '1password'); assert.equal(cc.passwordOrigin, 'human-typed'); assert.doesNotMatch(renderPlan(cc), /置き場所なし/);
});

test('担当にも置き場所が無ければ段取り表を実行せず終了2にする', async () => {
  const cfg = structuredClone(config); cfg.actors.fuwa.store = '';
  assert.throws(() => buildPlan({ ...base, account: 'someone@example.com' }, cfg), error => error.message === '置き場所が決まらない段取り表は実行しない' && error.exitCode === 2);
  const output = [];
  assert.equal(await main(['plan', '--flow', 'signup', '--url', url, '--account', 'someone@example.com', '--actor', 'fuwa', '--json'], { config: cfg, output: text => output.push(text) }), 2);
  assert.match(output.join('\n'), /置き場所が決まらない段取り表は実行しない/);
});

test('signin/reset：一致項目から全件を並べ、AI 作成の台帳から人へ戻さない', () => {
  const items = [...inventory, { ...inventory[0], title: 'team', username: base.account.toUpperCase() },
    { ...inventory[0], store: 'chrome', title: 'other', username: 'other@example.com' }];
  for (const flow of ['signin', 'reset']) {
    const plan = build({ flow, inventory: items });
    assert.equal(plan.card.wouldOpen, 'fill-matching'); assert.equal(plan.card.usable, false);
    assert.deepEqual(plan.secret.sourceOrder.map(item => item.type), ['saved-login', 'saved-login', 'saved-login', 'service-mail', 'mail-reset']);
    assert.equal(plan.secret.source.title, 'team');
    assert.deepEqual(plan.secret.sourceOrder.slice(0, 3).map(item => item.title), ['team', 'rakuten.com', 'other']);
    assert.equal(plan.human.touches, 0);
    assert.match(plan.delegation, /1件ずつ試し、項目ごとに結果を分けて記録/);
    const ledger = [{ file: 'card.md', card: { domain: 'rakuten.co.jp', username: base.account, store: 'mail-reset' } }];
    const created = build({ flow, inventory: items, ledger });
    assert.equal(created.secret.source.type, 'ledger'); assert.equal(created.secret.source.store, 'mail-reset');
    assert.ok(!created.secret.sourceOrder.some(item => item.type === 'human'));
    const personal = build({ flow, account: 'someone@example.com', inventory: items });
    assert.equal(personal.secret.sourceOrder.at(-1).type, 'human');
    assert.equal(personal.secret.sourceOrder.filter(item => item.type === 'saved-login').length, 3);
    assert.ok(!personal.secret.sourceOrder.some(item => item.type === 'service-mail'));
    assert.equal(build({ flow, account: 'someone@example.com', inventory: [], ledger }).ledger.found, false);
  }
});

test('未保存のAI台帳、カードが無いsignin、実測TTL、入力検証', () => {
  const ledger = [{ file: 'card.md', card: { domain: 'rakuten.com', username: base.account } }];
  assert.match(build({ flow: 'signin', ledger }).unknowns.join('\n'), /台帳に保存先が無い/);
  const signin = build({ flow: 'signin', inventory: [], account: 'someone@example.com' });
  assert.equal(signin.card.wouldOpen, 'new-item'); assert.equal(signin.card.usable, false); assert.equal(signin.human.touches, 1);
  assert.deepEqual(signin.human.fields, ['パスワード']); assert.doesNotMatch(signin.human.message, /再入力/);
  const cfg = structuredClone(config); cfg.sites['rakuten.com'].signupSessionTtlMin = 20;
  assert.equal(buildPlan({ ...base, account: 'someone@example.com' }, cfg).session.ttlSource, 'measured');
  for (const change of [{ flow: 'other' }, { actor: 'unknown' }, { actor: '__proto__' }, { url: 'bad-url' }, { url: 'file:///tmp/test' },
    { url: 'https://a:private@example.com' }, { account: '' }, { selfStore: 'maybe' }, { now: 'never' }]) assert.throws(() => build(change));
});

test('inventory の秘密キーを再帰的に拒否し、公開メタデータの値は許す', () => {
  assert.equal(normalizeInventory(inventory)[0].store, '1password');
  for (const key of ['password', 'secret', 'token', 'pin', 'パスワード']) {
    assert.throws(() => normalizeInventory([{ ...inventory[0], [key]: 'fixture' }]), /秘密の値を一覧に入れない/);
    assert.throws(() => normalizeInventory([{ ...inventory[0], extra: { [key]: 'fixture' } }]), /秘密の値を一覧に入れない/);
  }
  assert.equal(normalizeInventory([{ ...inventory[0], title: 'password=fixture' }])[0].title, 'password=fixture');
  assert.throws(() => normalizeInventory([{ store: 'chrome', urls: ['https://a.example/'], password: 'x' }]), /秘密の値/);
  assert.throws(() => normalizeInventory([{ store: 'chrome', urls: ['https://a.example/'], password: 'x' }], { skipInvalid: true }), /秘密の値/);
  assert.throws(() => normalizeInventory([{ store: 'chrome', urls: ['android://abc@com.example.app/'] }]), /URL が不正/);
  const skipped = normalizeInventory([{ store: 'chrome', urls: ['android://abc@com.example.app/'] },
    { store: 'chrome', urls: ['https://a.example/?token=x'] }], { skipInvalid: true });
  assert.deepEqual(skipped.skipped, { nonWeb: 1, invalid: 1 });
  assert.throws(() => normalizeInventory([{ ...inventory[0], urls: ['https://a:fixture@example.com'] }]));
  const titled = build({ inventory: [{ ...inventory[0], title: inventory[0].username }] });
  assert.ok(!JSON.stringify(titled).includes(inventory[0].username));
  // 短いユーザー名の伏字で strategy や store の定数まで書き換えない。
  assert.equal(build({ inventory: [{ ...inventory[0], username: 'a' }] }).secret.strategy, 'ai-typed-mail-reset');
});

test('save/load/find はドメイングループで一致し、ファイル名はパスから逸脱しない', t => {
  const dir = temp(t), plan = build();
  const file = savePlan(dir, plan);
  assert.equal(path.dirname(file), dir); assert.equal(path.basename(file), planFilename(plan));
  assert.deepEqual(loadPlans(dir), [plan]); assert.equal(loadPlans(path.join(dir, 'missing')).length, 0);
  assert.deepEqual(findPlan(loadPlans(dir), { domain: 'www.rakuten.co.jp' }), plan);
  assert.equal(findPlan([plan], { domain: 'fake-rakuten.com' }), null);
  assert.equal(path.dirname(savePlan(dir, { ...plan, account: '../a:b/c' })), dir);
});

test('predictCard は事故30と保存された段取り表を使い、別サイトの計画を使わない', () => {
  const result = predictCard({ cardUrl, inventory, config });
  assert.equal(result.domain, 'rakuten.com'); assert.equal(result.planFound, false);
  assert.equal(result.card.wouldOpen, 'existing-item'); assert.equal(result.card.usable, false);
  assert.deepEqual(predictCard({ cardUrl, config, plan: build() }).card, build().card);
  assert.equal(predictCard({ cardUrl, config, plan: build({ url: 'https://example.com' }) }).planFound, false);
  assert.throws(() => predictCard({ cardUrl: 'https://other.test/#page_url=invalid', config }));
});

test('Chrome Login Data は非Webを除外し値にpassword等を含む公開メタデータを許す', async t => {
  const dir = temp(t), file = path.join(dir, 'Login Data');
  const output = [];
  assert.equal(await main(['inventory', '--chrome-login-data', file], { output: s => output.push(s), importSqlite: async () => { throw new Error('fixture'); } }), 3);
  assert.deepEqual(output, ['この Node では読めない']);
  let DatabaseSync;
  try { ({ DatabaseSync } = await import('node:sqlite')); } catch { t.skip('node:sqlite が無い'); return; }
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE logins (origin_url TEXT, username_value TEXT, password_value BLOB)');
  const dummy = 'DUMMY_PASSWORD_VALUE_MUST_NOT_LEAK';
  const rows = [['android://abc@com.example.app/', ''], ['https://appleid.apple.com/account/manage/password', ''],
    ['https://login.eonet.jp/a/b/initPassword', ''], ['https://www.kanbansousyoku.com/x/reset_password.html', ''],
    ['https://www.pinterest.com/login/', 'pinky@example.com'], ['https://shopping.example.com/', '']];
  const insert = db.prepare('INSERT INTO logins (origin_url, username_value, password_value) VALUES (?, ?, ?)');
  for (const row of rows) insert.run(...row, dummy);
  const before = fs.readFileSync(file);
  const items = await readChromeInventory(file); db.close();
  assert.equal(items.length, 5); assert.deepEqual(items.skipped, { nonWeb: 1, invalid: 0 });
  assert.ok(items.every(item => item.store === 'chrome'));
  assert.ok(!JSON.stringify(items).includes(dummy));
  assert.deepEqual(fs.readFileSync(file), before);
  assert.doesNotMatch(INVENTORY_SQL, /password_value/i);
  assert.equal(await main(['inventory', '--chrome-login-data', file], { output: s => output.push(s) }), 0);
  const inventoryOutput = JSON.parse(output.at(-1));
  assert.equal(inventoryOutput.items.length, 5); assert.deepEqual(inventoryOutput.skipped, { nonWeb: 1, invalid: 0 });
  assert.ok(!output.at(-1).includes(dummy)); assert.match(output.at(-1), /pi\*\*\*@example.com/);
  const listing = path.join(dir, 'inventory.json'); fs.writeFileSync(listing, JSON.stringify(inventory));
  assert.equal(await main(['plan', '--flow', 'signup', '--url', url, '--account', base.account, '--actor', 'fuwa', '--inventory', listing,
    '--chrome-login-data', file, '--ledger-dir', dir, '--json'], { output: s => output.push(s) }), 0);
  assert.deepEqual(JSON.parse(output.at(-1)).sameSite.map(item => item.store), ['1password']);
  assert.match(JSON.parse(output.at(-1)).checks[0].a, /Web 以外 1件は対象外/);
  fs.writeFileSync(listing, JSON.stringify({ items: inventory }));
  assert.equal(await main(['plan', '--flow', 'signup', '--url', url, '--account', base.account, '--actor', 'fuwa', '--inventory', listing,
    '--ledger-dir', dir, '--json'], { output: s => output.push(s) }), 0);
  let copied;
  class CopyProbe {
    constructor(copy, options) { copied = copy; assert.notEqual(copy, file); assert.equal(options.readOnly, true); }
    prepare(sql) { assert.equal(sql, INVENTORY_SQL); throw new Error('fixture'); }
    close() {}
  }
  await assert.rejects(readChromeInventory(file, { importSqlite: async () => ({ DatabaseSync: CopyProbe }) }));
  assert.equal(fs.existsSync(path.dirname(copied)), false); assert.equal(fs.existsSync(file), true);
});

test('CLI plan --json / --write / card、秘密引数はexit 64、例外原文を出さない', async t => {
  const dir = temp(t), listing = path.join(dir, 'inventory.json'), plans = path.join(dir, 'plans');
  fs.writeFileSync(listing, JSON.stringify(inventory));
  const args = ['plan', '--flow', 'signup', '--url', url, '--account', base.account, '--actor', 'fuwa', '--inventory', listing, '--ledger-dir', path.join(dir, 'absent'), '--json'];
  const cli = extra => spawnSync(process.execPath, [path.join(import.meta.dirname, 'credential-plan.mjs'), ...extra], { encoding: 'utf8', windowsHide: true });
  const result = cli([...args, '--write', plans]);
  assert.equal(result.status, 0, result.stderr);
  const plan = JSON.parse(result.stdout); assert.equal(plan.version, 1); assert.equal(plan.secret.strategy, 'ai-typed-mail-reset');
  assert.ok(fs.existsSync(plan.written)); assert.match(plan.checks[2].a, /台帳を読めなかった/);
  assert.ok(!result.stdout.includes(inventory[0].username));
  const card = cli(['card', '--card-url', cardUrl, '--plan-dir', plans, '--json']);
  assert.equal(card.status, 0, card.stderr); assert.equal(JSON.parse(card.stdout).planFound, true);
  const output = [];
  assert.equal(await main([...args, '--write'], { config: { ...config, planDirs: [plans] }, output: s => output.push(s) }), 0);
  for (const key of ['password', 'access-token', 'secret', 'pin']) {
    const rejected = cli([...args, `--${key}=fixture-value`]);
    assert.equal(rejected.status, 64); assert.ok(!(rejected.stdout + rejected.stderr).includes('fixture-value'));
  }
  fs.writeFileSync(listing, '{ invalid fixture-value');
  const bad = cli(args); assert.equal(bad.status, 64); assert.ok(!(bad.stdout + bad.stderr).includes('fixture-value'));
  fs.writeFileSync(listing, JSON.stringify([{ ...inventory[0], urls: ['not-a-url'] }]));
  const invalidUrl = cli(args); assert.equal(invalidUrl.status, 64); assert.match(invalidUrl.stdout, /URL が不正です/);
});
