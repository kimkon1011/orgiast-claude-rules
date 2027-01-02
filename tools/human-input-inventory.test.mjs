import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkInventory, detectHumanInputReferences, evaluateHumanInputText, loadRoutesConfig } from './lib/human-input-inventory.mjs';
import { regexJudge } from './lib/ask-classifier.mjs';
import { findRoutes } from './lib/ai-success-routes.mjs';
import { run as runStop, applyStopRunnerPolicy, evaluateGates } from './stop-gate-runner.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = path.join(root, 'tools/human-input-inventory.mjs');
const config = loadRoutesConfig();
const temp = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k109-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };
const run = (dir, ...args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, env: { ...process.env, HUMAN_INPUT_INVENTORY_DIR: dir, HOME: dir, USERPROFILE: dir }, encoding: 'utf8' });
function useRequestDir(t, dir) {
  const old = process.env.GROBO_REQUEST_DIR;
  t.after(() => { if (old === undefined) delete process.env.GROBO_REQUEST_DIR; else process.env.GROBO_REQUEST_DIR = old; });
  process.env.GROBO_REQUEST_DIR = dir;
}
function writeRequest(dir, status, caseId = 'case1') {
  fs.writeFileSync(path.join(dir, 'req1.json'), JSON.stringify({ id: 'req1', case: caseId, status }));
}
const route = r => ({ id: r.id, result: 'failed', at: '2027-01-02T00:00:00Z',
  evidence: r.id === 'grobo-request' ? 'grobo-request:req1' : '対象端末の経路を試したが利用できなかった' });
const physical = () => ({ id: 'phone', site: '例', field: '生体認証', kind: 'physical', verdict: 'human', humanReason: '端末の生体認証が必要', routes: config.physical.map(route) });
const inventory = items => ({ case: 'case1', owner: '015', createdAt: '2027-01-02T00:00:00Z', items });
const regressionCases = JSON.parse(fs.readFileSync(path.join(root, 'tools/fixtures/human-input-inventory/false-positive-regression.json'), 'utf8'));

const incident = '再ログインは金さんのブラウザ承認が必要';
test('SR-006：再ログインの本人割り当てを棚卸しとチャットの両方で止める', () => {
  assert.ok(findRoutes('ふわVMのClaude Codeの再ログイン').some(r => r.id === 'SR-006' && r.tryFirst));
  for (const text of [incident,
    'Claude Codeの再ログインは本人の承認が要ります。', '再ログインには代表の承認が必須です。',
    'サインインはご本人の操作が必要です。', 'ログインの承認は金さんにお願いします。',
    'ログインには本人の操作が要り、時間がかかります。', 'Claude Code のログインは代表の承認が必要です。',
    'サインインにはご本人の操作が必要です。', '金さんによる再ログインの承認が必須です。',
    'ログインのブラウザ承認を金さんにお願いします。', '再ログインの承認は本人に必要です。']) {
    const result = evaluateHumanInputText(text);
    assert.equal(result.hits[0]?.kind, 'login-approval', text);
    assert.equal(result.violations[0]?.code, 'NO_INVENTORY_TAG', text);
    assert.match(result.violations[0].reason, /SR-006.*完了は未確認/);
    assert.match(regexJudge(text).items.find(i => i.kind === 'HUMAN_INPUT_UNINVENTORIED').reason, /SR-006/, text);
  }
});

test('SR-006：引用、事故説明、不要、AIの実施、既存の最終承認は通す', () => {
  for (const text of [`「${incident}」と報告された。`, `「${incident}。」と報告された。`, `> ${incident}`, `事故の説明：${incident}。`,
    '再ログインはふわが起動しグロボが承認ボタンまで押しました。本人の操作は不要です。',
    '支払いの承認は金さんにお願いします。', '12/28の報告は「再ログインは金さんのブラウザ承認が必要」と書いていた。',
    '再ログインに本人の承認は要りません。',
    'ログインは本人の操作は不要です。', '再ログインに金さんの承認は必要ありません。',
    '再ログインの承認はグロボが実施します。', '金さんの代わりにグロボがログインの承認を行った。',
    '金さんのPCでは再ログインにグロボの承認が必要です。']) {
    assert.equal(evaluateHumanInputText(text).detected, false, text);
  }
  for (const action of ['支払い', '送信', '契約', '削除', '権限変更']) {
    const text = `ログイン後の${action}は金さんの承認が必要です。`;
    assert.equal(evaluateHumanInputText(text).detected, false, text);
    assert.equal(evaluateHumanInputText(`ログイン後に金さんの${action}承認が必要です。`).detected, false);
    assert.ok(checkInventory(inventory([{ kind: 'approval', verdict: 'human', humanReason: action }]), config).allValid);
  }
  assert.equal(evaluateHumanInputText(`「${incident}」と報告された。${incident}。`).violations.length, 1);
});

test('SR-006：同一案件の stopped と3経路が必須。通常承認タグでは通さない', t => {
  const dir = temp(t);
  useRequestDir(t, dir);
  const kind = 'login-approval';
  assert.deepEqual(config[kind].map(r => r.id), ['owner-claude-code', 'fuwa', 'grobo-request']);
  const item = { id: 'auth', kind, verdict: 'human', humanReason: 'アカウント選択で停止', routes: config[kind].map(route) };
  const check = () => {
    fs.writeFileSync(path.join(dir, 'case1.json'), JSON.stringify(inventory([item])));
    return evaluateHumanInputText(incident + ' [棚卸し: case1#auth]', { inventoryDir: dir }).violations;
  };
  for (const status of ['sent', 'relayed', 'replied', 'done']) {
    writeRequest(dir, status);
    assert.match(check()[0].reason, /SR-006/);
  }
  writeRequest(dir, 'stopped', 'another');
  assert.match(check()[0].reason, /案件が一致しません/);
  writeRequest(dir, 'stopped');
  for (const required of config[kind]) {
    item.routes = config[kind].filter(r => r.id !== required.id).map(route);
    assert.match(check()[0].reason, /未棚卸し/);
  }
  item.routes = config[kind].map(route);
  assert.deepEqual(check(), []);
  item.kind = 'approval';
  assert.match(check()[0].reason, /login-approval/);
});

test('振り返りを通し、本人への割り当てを検出する', t => {
  const dir = temp(t), old = process.env.HUMAN_INPUT_INVENTORY_DIR;
  t.after(() => { if (old === undefined) delete process.env.HUMAN_INPUT_INVENTORY_DIR; else process.env.HUMAN_INPUT_INVENTORY_DIR = old; });
  process.env.HUMAN_INPUT_INVENTORY_DIR = dir;
  for (const sample of regressionCases) {
    assert.equal(detectHumanInputReferences(sample.text).length > 0, sample.detected, `${sample.id}: detect`);
    assert.equal(evaluateHumanInputText(sample.text, { inventoryDir: dir }).violations.length > 0, sample.detected, `${sample.id}: evaluate`);
    assert.equal(regexJudge(sample.text).items.some(i => i.kind === 'HUMAN_INPUT_UNINVENTORIED'), sample.detected, `${sample.id}: regexJudge`);
  }
});

test('事故の六項目は成功経路によりすべて差し戻す', () => {
  const data = JSON.parse(fs.readFileSync(path.join(root, 'tools/fixtures/human-input-inventory/k109-ota-inventory.json')));
  const result = checkInventory(data, config);
  assert.equal(result.invalid.length, 6);
  for (const row of result.results) assert.match(row.errors.join(' '), /AI 側でできる/);
});
test('当時の状態報告と誤った決まりを検出する', t => {
  const dir = temp(t);
  const samples = [
    '残りは金さんの本人入力5件（Booking.com パスワード作成／Airbnb 生年月日と同意／Expedia 6桁コード／楽天Oyado パスワード／Agoda プロフィール）です。お手すきの時に約20分でお願いします。',
    '金さんの作業5件の段取り1枚を作った。5画面は 015 の Chrome に「金さんが入れる直前」で開いてある。',
    'Booking.com「パスワードを作成」画面で、新しいパスワードを2回入力してください（パスワードは AI が入れない決まりのため）。',
    'パスワード・確認コードは AI が入れない決まり',
    '金さんが座ったら一気に終わる段取り\n| 1 | Booking.com | … | パスワード（大小英字＋数字・10文字以上）を2回→「アカウントを作成」 | 不要 | 3分 |',
  ];
  for (const sample of samples) {
    assert.ok(evaluateHumanInputText(sample, { inventoryDir: dir }).violations.length, sample);
    assert.ok(regexJudge(sample).items.some(i => i.kind === 'HUMAN_INPUT_UNINVENTORIED'), sample);
  }
});
test('有効な棚卸しだけ通し、承認には注意を返す', t => {
  const dir = temp(t), obj = inventory([physical()]);
  useRequestDir(t, dir); writeRequest(dir, 'stopped');
  fs.writeFileSync(path.join(dir, 'case1.json'), JSON.stringify(obj));
  assert.equal(evaluateHumanInputText('金さんの作業は生体認証です [棚卸し: case1#phone]。', { inventoryDir: dir }).violations.length, 0);
  const old = process.env.HUMAN_INPUT_INVENTORY_DIR;
  try {
    process.env.HUMAN_INPUT_INVENTORY_DIR = dir;
    assert.ok(!regexJudge('金さんの作業は生体認証です [棚卸し: case1#phone]。').items.some(i => i.kind === 'HUMAN_INPUT_UNINVENTORIED'));
    assert.ok(regexJudge('金さんの作業です [棚卸し: case1#missing]。').items.some(i => i.kind === 'HUMAN_INPUT_UNINVENTORIED'));
  } finally { if (old === undefined) delete process.env.HUMAN_INPUT_INVENTORY_DIR; else process.env.HUMAN_INPUT_INVENTORY_DIR = old; }
  assert.ok(evaluateHumanInputText('金さんの作業です [棚卸し: case1#phone]。金さんの入力です。', { inventoryDir: dir }).violations.length);
  assert.ok(evaluateHumanInputText('金さんの作業です [棚卸し: case1#missing]。', { inventoryDir: dir }).violations.length);
  obj.items[0].verdict = 'ai'; fs.writeFileSync(path.join(dir, 'case1.json'), JSON.stringify(obj));
  assert.ok(evaluateHumanInputText('金さんの作業です [棚卸し: case1#phone]。', { inventoryDir: dir }).violations.length);
  const approval = checkInventory(inventory([{ id: 'pay', kind: 'approval', verdict: 'human', humanReason: '支払いの承認' }]), config);
  assert.equal(approval.allValid, true); assert.match(approval.results[0].warnings[0], /承認待ち/);
});
test('過去、AI実施、否定、コードは除外し、別の現在文は除外しない', () => {
  for (const text of ['事故#109 では5件が本人入力に分類された。', 'パスワードは015が決めて入力し、ドキュメントに記録した。', '金さんの入力は不要です。', '「金さんの作業です」', '```\n金さんの作業です\n```']) assert.equal(evaluateHumanInputText(text).violations.length, 0, text);
  assert.ok(evaluateHumanInputText('事故#109 では本人入力に分類された。金さんの作業が残っています。').violations.length);
});
test('不足した証跡・時刻・種類・未実施は違反', () => {
  for (const mutate of [i => i.routes[0].evidence = '短い', i => delete i.routes[0].at, i => i.kind = 'unknown', i => i.routes[0].result = 'untried', i => i.routes[0].result = 'other']) {
    const item = physical(); mutate(item); assert.equal(checkInventory(inventory([item]), config).allValid, false);
  }
});
test('CLI の終了コードと追記、pushable を確認', t => {
  const dir = temp(t), file = path.join(dir, 'case1.json');
  useRequestDir(t, dir); writeRequest(dir, 'stopped');
  const bad = physical(); bad.id = 'bad'; bad.routes[0].result = 'untried';
  fs.writeFileSync(file, JSON.stringify(inventory([physical(), bad])));
  assert.equal(run(dir, 'check', '--file', file).status, 1);
  assert.equal(run(dir, 'check', '--file', path.join(dir, 'missing')).status, 2);
  assert.equal(run(dir, 'scan-text', '--file', file, '--json').status, 0);
  const text = path.join(dir, 'text.txt'); fs.writeFileSync(text, '金さんの作業です');
  assert.equal(run(dir, 'scan-text', '--file', text, '--json').status, 1);
  assert.equal(run(dir, 'pushable', '--inventory-dir', dir, '--write').status, 0);
  const md = fs.readFileSync(path.join(dir, 'PUSHABLE.md'), 'utf8');
  assert.match(md, /case1 \/ phone/); assert.match(md, /差し戻し[\s\S]*case1\/bad/);
  for (const field of ['one', 'two']) assert.equal(run(dir, 'new', '--case', 'newcase', '--site', 'test', '--field', field, '--kind', 'otp', '--write').status, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'newcase.json'))).items.length, 2);
});
test('Stop ゲートは違反を止め off では通す', async t => {
  const dir = temp(t), old = process.env.HUMAN_INPUT_INVENTORY_GATE, oldDir = process.env.HUMAN_INPUT_INVENTORY_DIR;
  t.after(() => { if (old === undefined) delete process.env.HUMAN_INPUT_INVENTORY_GATE; else process.env.HUMAN_INPUT_INVENTORY_GATE = old; if (oldDir === undefined) delete process.env.HUMAN_INPUT_INVENTORY_DIR; else process.env.HUMAN_INPUT_INVENTORY_DIR = oldDir; });
  process.env.HUMAN_INPUT_INVENTORY_DIR = dir; delete process.env.HUMAN_INPUT_INVENTORY_GATE;
  const ctx = { assistantText: '金さんの作業です', finalText: '金さんの作業です', humanText: '', turnText: '', transcriptRaw: '', input: {}, sessionId: 'test' };
  const result = await evaluateGates(ctx, { home: dir });
  assert.ok(result.results.some(r => r.name === 'human-input-inventory-gate' && r.decision === 'block'));
  const fp = regressionCases.find(c => c.id === 'FP1').text;
  const fpResult = await evaluateGates({ ...ctx, assistantText: fp, finalText: fp }, { home: dir });
  assert.equal((await fpResult.retry('human-input-inventory-gate')).decision, 'pass');
  process.env.HUMAN_INPUT_INVENTORY_GATE = 'off';
  assert.equal((await result.retry('human-input-inventory-gate')).decision, 'pass');
});

test('全5種類でグロボ依頼の実記録が必須。承認とAI完結は従来どおり', t => {
  const dir = temp(t);
  useRequestDir(t, dir);
  for (const kind of ['password', 'otp', 'profile', 'consent', 'physical']) {
    const item = { ...physical(), kind, routes: config[kind].map(route) };
    const grobo = item.routes.find(r => r.id === 'grobo-request');
    const check = () => checkInventory(inventory([item]), config);
    const error = () => check().invalid[0].errors.join(' ');
    grobo.result = 'unavailable';
    assert.match(error(), /グロボへの依頼を出さずに使えないと判断しています/);
    grobo.result = 'failed';
    grobo.evidence = '実際には依頼していない任意の長文';
    assert.match(error(), /grobo-request:<id>/);
    grobo.evidence = '記録は grobo-request:missing';
    assert.match(error(), /依頼記録を確認できません/);
    grobo.evidence = '記録は grobo-request:req1';
    for (const status of ['sent', 'relayed', 'replied', 'done']) {
      writeRequest(dir, status);
      assert.match(error(), ['sent', 'relayed'].includes(status) ? /グロボの返答待ち。本人への依頼はまだ出さない/ : /stopped/);
    }
    writeRequest(dir, 'stopped', 'another');
    assert.match(error(), /案件が一致しません/);
    writeRequest(dir, 'stopped');
    assert.ok(check().allValid, kind);
    item.routes = item.routes.filter(r => r !== grobo);
    assert.match(error(), /未棚卸し：grobo-request/);
    item.verdict = 'ai';
    assert.ok(check().allValid);
  }
});

test('実行不能の新しい表現を検出し、引用・事故説明・分類の議論は通す', () => {
  const samples = ['AIではログインできない', 'AIがログインできない', 'needs-login',
    '本人の認証が要る', '本人の操作が要る', '金さんのリモート操作'];
  for (const verb of ['実行', '操作', 'ログイン']) {
    for (const subject of ['では', 'が', 'は']) samples.push('Claude Code' + subject + verb + 'できない');
  }
  for (const text of samples) {
    assert.equal(detectHumanInputReferences(text).length, 1, text);
    assert.equal(evaluateHumanInputText(text).violations[0].code, 'NO_INVENTORY_TAG');
    for (const past of ['「' + text + '」と報告された。', '事故の説明：' + text + '。', text + 'という分類を検討。']) {
      assert.equal(detectHumanInputReferences(past).length, 0, past);
    }
  }
  assert.equal(detectHumanInputReferences('金さんのリモート操作は不要です。').length, 0);
});

test('共通の本番設定でも未依頼を止め、停止記録がある本人操作・承認・引用は妨げない', async t => {
  const home = temp(t);
  useRequestDir(t, home);
  for (const [key, value] of Object.entries({ ORGIAST_HOME: home, HUMAN_INPUT_INVENTORY_DIR: home, HUMAN_INPUT_INVENTORY_GATE: 'on' })) {
    const previous = process.env[key];
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
    process.env[key] = value;
  }
  const options = { mode: 'off', policyOptions: { home, hostname: 'fresh-PC',
    keepDenyFile: path.join(root, 'config/gate-keep-deny.json'), notify: async () => ({ delivered: 'mock' }), refresh: async () => {} } };
  const check = async (id, text) => applyStopRunnerPolicy(await runStop({ session_id: id, assistant_text: text },
    { assistantText: text, humanText: '', raw: '' }, options), options);
  const denied = await check('missing', 'Claude Codeではログインできない。');
  assert.match((await check('relogin', incident)).reason, /SR-006/);
  assert.equal(denied.decision, 'block');
  assert.match(denied.reason, /grobo-request\.mjs --send/);
  fs.writeFileSync(path.join(home, 'case1.json'), JSON.stringify(inventory([physical()])));
  const request = '本人の操作が要る [棚卸し: case1#phone]。';
  writeRequest(home, 'sent');
  assert.equal((await check('waiting', request)).decision, 'block');
  writeRequest(home, 'stopped');
  for (const [id, text] of [['valid', request], ['approval', '支払いは金さんの承認待ちです。'], ['quote', '「本人の操作が要る」という分類を調べた。']]) {
    assert.notEqual((await check(id, text)).decision, 'block', id);
  }
});
