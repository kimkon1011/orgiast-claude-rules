#!/usr/bin/env node
// 019型ループ再現テスト: 完了済みorder + 終了コード空 + 失敗継続 の3ケースで
// 標準ポーラーが「再実行しない / 上限で止めて次へ進む / 記録なしでは起動しない」ことを検証する
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseLane, validateLane, parseOrders, isClaudeLoggedOut, normalizeToStandardBlocks, headingOrderId } from './order-poll-standard.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'order-poll-test-'));
const state = path.join(root, 'state'); fs.mkdirSync(state, { recursive: true });
const orderFile = path.join(root, 'order-019.md');
fs.writeFileSync(orderFile, [
  '指示ID: 20261205-model-usage-019\n内容: モデル記録の設定 (完了済みのはず)',
  '---',
  '指示ID: 20261209-routine-classify\nkind: routine\n内容: 定型分類',
  '---',
  '指示ID: 20261209-always-fails\n内容: 常に失敗するケース',
].join('\n'));
// 015式シード: 完了済みIDを実行済みへ事前登録
fs.writeFileSync(path.join(state, 'executed-order-ids-019.json'), JSON.stringify(['20261205-model-usage-019']));
// モックランチャー: routineはDONEを出す / always-failsはexit空(=null相当で異常終了) / それ以外は成功
const mock = path.join(root, 'mock.sh');
fs.writeFileSync(mock, `#!/bin/bash
echo "$ORDER_ID $ORDER_MODEL $ORDER_LANE" >> "${root}/launches.log"
if [ "$ORDER_ID" = "20261209-routine-classify" ]; then touch "$ORDER_CASE_DIR/DONE.txt"; exit 0; fi
if [ "$ORDER_ID" = "20261209-always-fails" ]; then exit 1; fi
exit 0
`);
fs.chmodSync(mock, 0o755);
const authMock = path.join(root, 'auth.sh');
fs.writeFileSync(authMock, `#!/bin/bash
echo check >> "${root}/auth.log"
case "$MOCK_AUTH" in
  logged-out) echo '{"loggedIn":false}' ;;
  logged-out-exit1) echo '{"loggedIn":false}'; exit 1 ;;
  error) exit 1 ;;
  invalid) echo 'not JSON' ;;
  *) echo '{"loggedIn":true}' ;;
esac
`);

// リポジトリ直下から node --test で回しても見つかるよう、テストファイル自身の場所を基準にする
const poller = path.join(path.dirname(fileURLToPath(import.meta.url)), 'order-poll-standard.mjs');
function runPoll({ file = orderFile, dir = state, auth = 'logged-in' } = {}) {
  const r = spawnSync(process.execPath, [poller, '--pc', '019', '--order-file', file, '--state-dir', dir], { windowsHide: true, encoding: 'utf8', env: { ...process.env, ORDER_POLL_LAUNCHER: `bash "${mock}"`, ORDER_POLL_AUTH_COMMAND: `bash "${authMock}"`, MOCK_AUTH: auth } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout || '';
}
// 019のポーラーは15分ごとに回る想定で5回回す
let out = '';
for (let i = 0; i < 5; i++) out += runPoll() + '\n';
const launches = fs.existsSync(path.join(root, 'launches.log')) ? fs.readFileSync(path.join(root, 'launches.log'), 'utf8').trim().split('\n').filter(Boolean) : [];
const count = id => launches.filter(l => l.startsWith(id)).length;
const failed = JSON.parse(fs.readFileSync(path.join(state, 'failed-order-ids-019.json'), 'utf8'));
const usage = fs.readFileSync(path.join(state, 'model-usage.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
const routing = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'cheap-ai-routing.json'), 'utf8'));
const defaultLane = chooseLane({ kind: undefined, body: '内容: 統括判断' }, routing);
const checks = [
  ['完了済み 20261205-model-usage-019 は1回も再実行されない', count('20261205-model-usage-019') === 0],
  ['定型ジョブは安いAIレーン (cheap-code/deepseek) で1回だけ実行され完了登録される', count('20261209-routine-classify') === 1 && launches.find(l => l.startsWith('20261209-routine'))?.includes('deepseek')],
  ['失敗ケースは最大3回で止まり failure flag が立つ (無限リトライしない)', count('20261209-always-fails') === 3 && failed.includes('20261209-always-fails')],
  ['全起動にモデル記録がある (launches数 = model-usage行数)', launches.length === usage.length],
  ['明示モデルなしの非routine orderは理由不要のopusになる', defaultLane.model === 'opus' && validateLane(defaultLane) === null],
  ['sonnetはreasonなしでは拒否される', validateLane({ lane: 'claude', model: 'sonnet', reason: '' }) === 'sonnet は reason 10文字以上が必要です'],
  ['sonnetは10文字以上のreasonがあれば許可される', validateLane({ lane: 'claude', model: 'sonnet', reason: '切り出した簡単な分類作業のため' }) === null],
  ['opusはreasonなしで許可される', validateLane({ lane: 'claude', model: 'opus', reason: '' }) === null],
];
for (const [name, pass] of checks) test(name, () => assert.ok(pass));

const headings = [
  ['## 指示 20261210-2230-015-cc-usage-self-collect', '20261210-2230-015-cc-usage-self-collect'],
  ['## 指示ID 20261210-2030-015-full-throttle（2026-12-10 20:30 ふわ…）', '20261210-2030-015-full-throttle'],
  ['## 20261211-pace-015（ふわ・AIリミット日次報告）', '20261211-pace-015'],
  ['## 常設指示 20261211-fuwa-knowledge-sheet（…）', '20261211-fuwa-knowledge-sheet'],
  ['## 指示ID: 20261211-next', '20261211-next'],
];
for (const [heading, id] of headings) {
  test(`見出しからIDを取得: ${heading}`, () => {
    const orders = parseOrders(`指示ID: previous\n内容: 前の指示\n${heading}\n内容: 本文`);
    assert.deepEqual(orders.map(o => o.id), ['previous', id]);
    assert.equal(orders[1].body, `${heading}\n内容: 本文`);
  });
}

test('従来の区切りとID書式は本文・kindも変わらない', () => {
  const a = '指示ID: old-id\nkind: routine\n内容: 定型';
  const b = 'ID： other_id\n内容: 統括';
  assert.deepEqual(parseOrders(`${a}\n---\n${b}`), [
    { id: 'old-id', kind: 'routine', body: a },
    { id: 'other_id', kind: 'supervise', body: b },
  ]);
});

test('重複IDは初出の順序とkindを維持し、後続本文を連結する', () => {
  const a = '# 指示ID： 20261211-repeat\nkind: routine';
  const b = '### 20261211-other\n内容: 20261211-mentioned を参照';
  const c = '## 指示 20261211-repeat\n追記';
  assert.deepEqual(parseOrders(`${a}\n${b}\n---\n${c}`), [
    { id: '20261211-repeat', kind: 'routine', body: `${a}\n\n${c}` },
    { id: '20261211-other', kind: 'supervise', body: b },
  ]);
});

test('本文内の別指示IDへの言及は分割もID上書きもしない', () => {
  const body = '## 20261211-own\n参照: 指示ID: 20261211-other\n#### 20261211-subheading';
  assert.deepEqual(parseOrders(body), [{ id: '20261211-own', kind: 'supervise', body }]);
});

test('ログイン切れでは起動・試行・失敗フラグ・モデル記録を消費せず、復旧後に起動する', () => {
  const dir = path.join(root, 'auth-state');
  const file = path.join(root, 'auth-order.md');
  const id = '20261211-auth-resume';
  fs.mkdirSync(dir);
  fs.writeFileSync(file, `指示ID: ${id}\n内容: 統括判断`);
  const attemptsPath = path.join(dir, 'attempts-019.json');
  fs.writeFileSync(attemptsPath, JSON.stringify({ [id]: 2 }));
  const authCount = () => fs.readFileSync(path.join(root, 'auth.log'), 'utf8').trim().split('\n').length;
  const before = authCount();
  for (let i = 0; i < 4; i++) {
    assert.match(runPoll({ file, dir, auth: i === 0 ? 'logged-out-exit1' : 'logged-out' }), /ログイン切れのため起動を保留（確認時刻: \d{4}-/);
  }
  assert.equal(authCount(), before + 4);
  assert.deepEqual(JSON.parse(fs.readFileSync(attemptsPath)), { [id]: 2 });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'failed-order-ids-019.json'))), []);
  assert.equal(fs.existsSync(path.join(dir, 'model-usage.jsonl')), false);
  assert.equal(fs.readFileSync(path.join(root, 'launches.log'), 'utf8').includes(id), false);
  assert.match(runPoll({ file, dir }), /completed/);
  assert.equal(authCount(), before + 5);
  assert.deepEqual(JSON.parse(fs.readFileSync(attemptsPath)), { [id]: 3 });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'executed-order-ids-019.json'))), [id]);
});

test('Claudeログイン切れでも定型ジョブは安いAIレーンで起動する', () => {
  const file = path.join(root, 'routine.md');
  const dir = path.join(root, 'routine-state');
  fs.writeFileSync(file, '指示ID: 20261211-auth-routine\nkind: routine');
  const before = fs.readFileSync(path.join(root, 'auth.log'), 'utf8');
  assert.match(runPoll({ file, dir, auth: 'logged-out' }), /completed/);
  assert.equal(fs.readFileSync(path.join(root, 'auth.log'), 'utf8'), before);
});

for (const auth of ['error', 'invalid']) {
  test(`ログイン確認不能 (${auth}) は従来どおり起動する`, () => {
    const file = path.join(root, `${auth}.md`);
    const dir = path.join(root, `${auth}-state`);
    fs.writeFileSync(file, `指示ID: 20261211-auth-${auth}`);
    assert.match(runPoll({ file, dir, auth }), /completed/);
  });
}

test('ログイン確認は20秒でタイムアウトし、起動を保留しない', () => {
  let calls = 0;
  let timeout;
  const held = isClaudeLoggedOut('claude auth status', (_command, _args, options) => {
    calls++;
    timeout = options.timeout;
    return { error: Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }), stdout: '{"loggedIn":false}' };
  });
  assert.equal(calls, 1);
  assert.equal(timeout, 20_000);
  assert.equal(held, false);
});

// ── normalizeToStandardBlocks: 連続同一IDで境界を二重に作らない（本文の黙った欠落の再発防止）──
// 実害: inbound-router が書く「見出し行＋同一IDの平文『指示ID: X』行」で境界が2つでき、
// 本文（種別・作業・### 項目）が2ブロック目に分離していた。
const inboundOrder = [
  '## 指示 20261212-1742-018-inbound-gakkai-d81adb（2026-12-12 17:42 inbound-router 自動振り分け）',
  '指示ID: 20261212-1742-018-inbound-gakkai-d81adb',
  '- 種別: 受信の振り分け（gakkai）／件数 25',
  '- 作業: 各項目について対応',
  '### 項目',
  '- [line] 最初の項目',
  '- [mail] 2件目の項目',
].join('\n');

test('見出し＋同一IDの平文行が続いても、そのIDは1ブロックだけになる', () => {
  const orders = parseOrders(normalizeToStandardBlocks(inboundOrder));
  const id = '20261212-1742-018-inbound-gakkai-d81adb';
  assert.deepEqual(orders.map(o => o.id), [id]);
  assert.equal(orders.filter(o => o.id === id).length, 1);
});

test('見出し＋同一IDの平文行が続いても、本文（### 項目と最初の項目行）が残る', () => {
  const [order] = parseOrders(normalizeToStandardBlocks(inboundOrder));
  assert.ok(order.body.includes('### 項目'), order.body);
  assert.ok(order.body.includes('- [line] 最初の項目'), order.body);
  assert.ok(order.body.includes('- 種別: 受信の振り分け（gakkai）／件数 25'), order.body);
});

test('IDが変われば従来どおり境界を作り、後続の本文も落ちない', () => {
  const text = [
    inboundOrder,
    '## 指示 20261212-1742-018-inbound-gakkai-42ae33（2026-12-12 17:42 inbound-router 自動振り分け）',
    '指示ID: 20261212-1742-018-inbound-gakkai-42ae33',
    '### 項目',
    '- [mail] 別IDの項目',
  ].join('\n');
  const orders = parseOrders(normalizeToStandardBlocks(text));
  assert.deepEqual(orders.map(o => o.id), [
    '20261212-1742-018-inbound-gakkai-d81adb',
    '20261212-1742-018-inbound-gakkai-42ae33',
  ]);
  assert.ok(orders[1].body.includes('- [mail] 別IDの項目'), orders[1].body);
});

test('同一IDでも間に別IDが入れば境界を作る', () => {
  const text = [
    '## 指示ID: 20261212-a-018',
    '内容: A',
    '## 指示ID: 20261212-b-018',
    '内容: B',
    '## 指示ID: 20261212-a-018',
    '内容: Aの追記',
  ].join('\n');
  assert.equal((normalizeToStandardBlocks(text).match(/^---$/gm) || []).length, 3);
});

// 既存記法（追加指示・訂正指示・裸ID・依頼ID・本文中の言及）の挙動は変えない
for (const [line, expected] of [
  ['## 追加指示 20261210-2013-018-furuyakami-layout-verify（ふわ）', '20261210-2013-018-furuyakami-layout-verify'],
  ['## 訂正指示2 20261210-2052-018-pace-not-fullthrottle', '20261210-2052-018-pace-not-fullthrottle'],
  ['## 20261211-pace-018（ふわ・AIリミット日次報告）', '20261211-pace-018'],
  ['## 【緊急】指示 20261211-1720-018-gakkai-app-restore', '20261211-1720-018-gakkai-app-restore'],
  ['依頼ID： 20261212-1742-018-inbound-gakkai-42ae33', '20261212-1742-018-inbound-gakkai-42ae33'],
  ['## 常設指示 20261211-fuwa-knowledge-sheet（ふわ発、2026-12-11）', '20261211-fuwa-knowledge-sheet'],
  ['指示 20261210-2030-018-full-throttle（フル稼働）は取り消す。', null],
  ['指示ID 20261210-2030-018-full-throttle の「…」', null],
]) {
  test(`headingOrderId の既存挙動を維持: ${line.slice(0, 44)}`, () => {
    assert.equal(headingOrderId(line), expected);
  });
}

// 正本の parseOrders は同一IDを連結するため、上の2件だけではバグ版も通ってしまう。
// 境界そのもの（--- と canonical「指示ID: X」の重複）を直接見て、欠落の原因を固定する。
// 018 の派生実装（parseOrders が連結しない）では、この重複が本文の欠落そのものになる。
test('見出し＋同一IDの平文行では --- 境界を二重に作らない', () => {
  const normalized = normalizeToStandardBlocks(inboundOrder);
  assert.equal((normalized.match(/^---$/gm) || []).length, 1, normalized);
  // 2ブロック目に本文だけが取り残されていないこと
  const blocks = normalized.split(/^---$/m).map(b => b.trim()).filter(Boolean);
  assert.equal(blocks.length, 1, normalized);
});

// 境界の抑止は「直前の非空行が同じIDの見出し／指示ID: 行」のときだけ。
// 本文を挟んで同じIDが再び出てきたら、従来どおり境界を作る（抑止を広げると後続の本文を
// 前の指示の続きとして飲み込み、取り違えの元になる）。
test('同一IDでも本文を挟んで再出現すれば従来どおり境界を作る', () => {
  const text = [
    '## 指示ID: 20261212-far-018',
    '内容: 最初の本文',
    '',
    '## 指示ID: 20261212-far-018',
    '内容: 追記の本文',
  ].join('\n');
  const normalized = normalizeToStandardBlocks(text);
  assert.equal((normalized.match(/^---$/gm) || []).length, 2, normalized);
  const orders = parseOrders(normalized);
  assert.deepEqual(orders.map(o => o.id), ['20261212-far-018']);
  assert.ok(orders[0].body.includes('内容: 最初の本文'), orders[0].body);
  assert.ok(orders[0].body.includes('内容: 追記の本文'), orders[0].body);
});

test('空行だけを挟んだ同一IDの平文行は隣接とみなして境界を作らない', () => {
  const text = [
    '## 指示 20261212-blank-018（inbound-router 自動振り分け）',
    '',
    '指示ID: 20261212-blank-018',
    '### 項目',
    '- [line] 本文',
  ].join('\n');
  const normalized = normalizeToStandardBlocks(text);
  assert.equal((normalized.match(/^---$/gm) || []).length, 1, normalized);
  const orders = parseOrders(normalized);
  assert.deepEqual(orders.map(o => o.id), ['20261212-blank-018']);
  assert.ok(orders[0].body.includes('- [line] 本文'), orders[0].body);
});

test('相談の見出しだけにIDがあっても正規化とパースで本文を拾う', () => {
  const id = '20261212-1655-014-fuwa-routing-design';
  const text = `## 相談 ${id}（ふわ）\n受付の相談本文`;
  const normalized = normalizeToStandardBlocks(text);
  assert.ok(normalized.includes(`指示ID: ${id}`));
  for (const input of [text, normalized]) {
    const orders = parseOrders(input);
    assert.equal(orders.length, 1);
    assert.equal(orders[0].id, id);
    assert.match(orders[0].body, /受付の相談本文/);
  }
});

test('直接の指示が先で同じ回に受付を起動せず、次回は受付を最大1束起動する', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-priority-'));
  const file = path.join(dir, 'order.md');
  const direct = '20261213-1530-000-direct';
  const bundles = Array.from({ length: 8 }, (_, i) => (
    i === 0 ? '## 20261213-1530-000-intake（inbound-router 自動振り分け）'
      : `## 20261213-1530-000-inbound-${i}`
  ));
  fs.writeFileSync(file, [...bundles, `## 相談 ${direct}（ふわ）`].join('\n---\n'));
  const poll = () => {
    const result = spawnSync(process.execPath, [poller, '--pc', '019', '--order-file', file, '--state-dir', dir, '--dry-run'], { windowsHide: true, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.split('\n').filter(line => line.includes('dry-run launch'));
  };
  const first = poll();
  assert.equal(first.length, 1);
  assert.ok(first[0].startsWith(direct));
  fs.writeFileSync(path.join(dir, 'executed-order-ids-019.json'), JSON.stringify([direct]));
  const second = poll();
  assert.equal(second.length, 1);
  assert.match(second[0], /^20261213-1530-000-intake:/);
});

test('事故71: 解除の重複6件は試行せず一度だけ記録し、offなら7件起動する', () => {
  const file = path.join(root, 'order-000.md');
  fs.copyFileSync(new URL('./fixtures/remedy-repeat-20261215-orderdir/order-000.md', import.meta.url), file);
  const dir = path.join(root, 'repeat');
  function dry(mode) {
    const r = spawnSync(process.execPath, [poller, '--pc', '000', '--order-file', file, '--state-dir', dir, '--dry-run'],
      { windowsHide: true, encoding: 'utf8', env: { ...process.env, REMEDY_REPEAT_STATE_DIR: dir, ORDER_POLL_REPEAT_GUARD: mode } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  }
  const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
  const first = dry('on');
  assert.equal(first.match(/dry-run launch/g).length, 1);
  assert.match(first, /1240-000-unblock-014: dry-run launch/);
  assert.equal(first.match(/skip \(同じ対策の繰り返し: kind=unlock-request 前回=/g).length, 6);
  dry('on');
  assert.equal(JSON.parse(read('repeat-skipped.json')).length, 6);
  assert.equal(read('remedy-repeat-alert.md').trim().split('\n').length, 6);
  assert.deepEqual(JSON.parse(read('executed-order-ids-000.json')), []);
  assert.deepEqual(JSON.parse(read('attempts-000.json')), { '20261215-1240-000-unblock-014': 2 });
  assert.equal(dry('off').match(/dry-run launch/g).length, 7);
  fs.writeFileSync(path.join(dir, 'executed-order-ids-000.json'), JSON.stringify(['20261215-1240-000-unblock-014']));
  fs.appendFileSync(file, '\n## 指示 20261215-1620-000-inbound-014\n014のロック解除');
  assert.match(dry('on'), /1620-000-inbound-014: dry-run launch/);
});

// ── 再発行指示の完了済み検出 ──
function runReissue({executed, failed}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'reissue-'));
  const X = '20261224-1830-000-dist-whystop';
  const Y = X + '-r1';
  const orderBody = [
    '## 指示 '+X,
    '指示ID: '+X,
    '- 内容: 配布',
    '---',
    '## 再発行指示 '+Y+'（order-pickup-watch・元ID '+X+'）',
    '指示ID: '+Y,
    '元の指示 '+X+' が拾われていません',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'order.md'), orderBody);
  if (executed) {
    fs.writeFileSync(path.join(dir, 'executed-order-ids-019.json'), JSON.stringify(executed));
  }
  if (failed) {
    fs.writeFileSync(path.join(dir, 'failed-order-ids-019.json'), JSON.stringify(failed));
  }
  const out = runPoll({ file: path.join(dir, 'order.md'), dir });
  const lines = out.split('\n');
  const executedAfter = JSON.parse(fs.readFileSync(path.join(dir, 'executed-order-ids-019.json'), 'utf8'));
  fs.rmSync(dir, { recursive: true, force: true });
  return { lines, executed: executedAfter };
}

test('再発行指示: 元の指示が実行済みのときは再発行を実行せず、再発行IDをexecutedに入れる', () => {
  const { lines, executed } = runReissue({ executed: ['20261224-1830-000-dist-whystop'] });
  const Y = '20261224-1830-000-dist-whystop-r1';
  const line = lines.find(l => l.startsWith(Y + ':'));
  assert.ok(line, '再発行指示の結果行が見つかりません');
  assert.ok(line.includes('元の指示が実行済み: 20261224-1830-000-dist-whystop'), line);
  assert.ok(executed.includes(Y));
});

test('再発行指示: 元の指示が失敗済みのときは通常実行されcompletedになる', () => {
  const { lines } = runReissue({ failed: ['20261224-1830-000-dist-whystop'] });
  const Y = '20261224-1830-000-dist-whystop-r1';
  const line = lines.find(l => l.startsWith(Y + ':'));
  assert.ok(line, '再発行指示の結果行が見つかりません');
  assert.ok(line.includes('completed'), line);
});

test('再発行指示: 元の指示が未実行（executed/failedどちらにもない）のときは元指示が実行され、再発行は実行済みとしてスキップされる', () => {
  const { lines, executed } = runReissue({});
  const X = '20261224-1830-000-dist-whystop';
  const Y = X + '-r1';
  const xLine = lines.find(l => l.startsWith(X + ':'));
  const yLine = lines.find(l => l.startsWith(Y + ':'));
  assert.ok(xLine, '元の指示の結果行が見つかりません');
  assert.ok(xLine.includes('completed'), xLine);
  assert.ok(yLine, '再発行指示の結果行が見つかりません');
  assert.ok(yLine.includes('元の指示が実行済み'), yLine);
  assert.ok(executed.includes(Y));
});

test('再発行指示: 再発行自身がexecutedに入っているときは元の指示だけ実行される', () => {
  const { lines } = runReissue({ executed: ['20261224-1830-000-dist-whystop-r1'] });
  const X = '20261224-1830-000-dist-whystop';
  const xLine = lines.find(l => l.startsWith(X + ':'));
  assert.ok(xLine, '元の指示の結果行が見つかりません');
  assert.ok(xLine.includes('completed'), xLine);
});

test('新たに読めた古い指示だけを保留し、既知と直近は時刻なしでも実行する', () => {
  const dir = path.join(root, 'migration');
  const file = path.join(root, 'migration.md');
  const jst = Date.now() + 9 * 3600000;
  const fourDaysAgo = new Date(jst - 96 * 3600000).toISOString().slice(0, 10).replaceAll('-', '');
  const stamp = new Date(jst).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  const ids = ['20200101-0900-019-known', '20200101-1000-019-old', fourDaysAgo + '-pace-008', stamp + '-019-new', stamp.slice(0, 8) + '-foo'];
  fs.writeFileSync(file, ids.map(id => '指示ID: ' + id).join('\n'));
  const output = runPoll({ file, dir });
  for (const id of ids.slice(1, 3)) assert.ok(output.includes(id + ': skip (旧書式・72時間超。起動せず一覧のみ)'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'executed-order-ids-019.json'))), [ids[0], ids[3], ids[4]]);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'attempts-019.json')))), [ids[0], ids[3], ids[4]]);
});
