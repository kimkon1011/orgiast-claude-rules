import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { processBatch } from './approval-chat-watch.mjs';

const root = path.resolve(import.meta.dirname, '..');
const fixtureDir = path.join(import.meta.dirname, 'fixtures/order-spec');
const fixture = id => path.join(fixtureDir, fs.readdirSync(fixtureDir).find(name => name.startsWith(`real-${id}-`)));
function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-spec-cli-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const run = (...args) => spawnSync(process.execPath, ['tools/order-spec.mjs', '--reports', dir, ...args], { cwd: root, encoding: 'utf8' });
  const exec = (expected, ...args) => { const result = run(...args); assert.equal(result.status, expected, result.stderr + result.stdout); return result.stdout; };
  const command = (expected, op, ...args) => exec(expected, `--${op}`, '--key', 'sample', ...args);
  const read = () => JSON.parse(fs.readFileSync(path.join(dir, 'order-spec/sample.json'), 'utf8'));
  const check = expected => { fs.writeFileSync(path.join(dir, 'presentation.md'), command(0, 'render')); return command(expected, 'check', '--file', path.join(dir, 'presentation.md'), '--json'); };
  return { dir, run, exec, command, read, check };
}
function setup(w) {
  w.command(0, 'init', '--original-file', fixture(72572), '--item', '塗り絵', '--original-ref', 'beeper:chat#72572');
  w.command(0, 'conditions', '--vendor', 'スプリント', '--cap', '15000');
}
function substitute(w) {
  w.command(0, 'constraint', '--id', 'C1', '--text', '普通紙は上限超過', '--vendor', 'スプリント', '--cap', '15000');
  w.command(0, 'set', '--attr', '用紙', '--value', 'マットコート90kg', '--origin', '代替:C1');
}
test('実発言をそのままCLIで検査する', t => {
  const w = workspace(t);
  for (const id of [73449, 73688, 73826, 73918, 73956]) {
    const output = w.exec(2, '--check', '--file', fixture(id), '--json'); assert.match(output, /SPEC_TABLE_MISSING/);
    if (id === 73956) assert.match(output, /SPEC_FAIL_COST/);
  }
  for (const id of [72572, 73849, 73939]) w.exec(0, '--check', '--file', fixture(id));
  assert.doesNotMatch(w.exec(0, '--check', '--file', fixture(73995), '--json'), /SPEC_FAIL_COST/);
});
test('事故再生：上限・経路変更で差し戻し、原指示の用紙へ戻して合格', t => {
  const w = workspace(t); setup(w);
  w.command(0, 'set', '--attr', '用紙', '--value', 'マットコート90kg', '--origin', '判断待ち');
  assert.match(w.check(2), /SPEC_PENDING/);
  substitute(w); w.check(0);
  const before = w.read().events;
  assert.match(w.command(2, 'reroute', '--cap', '65000'), /C1/);
  const route = w.command(2, 'reroute', '--vendor', 'グラフィック');
  for (const text of ['マットコート90kg', 'C1', 'スプリント', '普通紙']) assert.ok(route.includes(text), route);
  assert.match(w.check(2), /SPEC_ROUTE_CHANGED/);
  assert.ok(w.read().items.every(row => row.priceStatus === 'revalidate'));
  w.command(0, 'revalidate', '--attr', '用紙', '--quote', '上質紙90kg 500枚 5,240円', '--decision', 'revert');
  const ledger = w.read(); assert.equal(ledger.state, 'ok');
  assert.equal(ledger.items[0].value, '上質紙90kg'); assert.equal(ledger.items[0].origin, '原指示');
  assert.deepEqual(ledger.events.slice(0, before.length), before);
  assert.match(w.command(0, 'render'), /【元の指示との差分】\nなし/u); w.check(0);
});
test('keepには現在の条件の制約が必須で理由を差分に出す', t => {
  const w = workspace(t); setup(w); substitute(w); w.command(2, 'reroute', '--vendor', 'グラフィック');
  const before = w.read();
  w.command(2, 'revalidate', '--attr', '用紙', '--quote', 'マットコート90kg 5,240円', '--decision', 'keep');
  assert.deepEqual(w.read(), before);
  w.command(2, 'revalidate', '--attr', '用紙', '--quote', 'マットコート90kg 5,240円', '--decision', 'keep', '--constraint', 'C1');
  w.command(0, 'constraint', '--id', 'C2', '--text', '普通紙は在庫なし', '--vendor', 'グラフィック', '--cap', '15000');
  w.command(0, 'revalidate', '--attr', '用紙', '--quote', 'マットコート90kg 5,240円', '--decision', 'keep', '--constraint', 'C2', '--reason', '新条件でも普通紙は在庫なし');
  assert.equal(w.read().state, 'ok'); assert.match(w.command(0, 'render'), /新条件でも普通紙は在庫なし/u); w.check(0);
});
test('価格だけの変更も再検証、setとconditionsで迂回しない、履歴を消さない', t => {
  const w = workspace(t); setup(w);
  assert.match(w.command(2, 'reroute', '--cap', '65000'), /価格の取り直し/);
  w.command(0, 'set', '--attr', '用紙', '--value', '普通紙', '--origin', '原指示');
  assert.equal(w.read().state, 'revalidate_required');
  w.command(2, 'conditions', '--vendor', 'グラフィック', '--cap', '65000');
  w.command(2, 'init', '--original-file', fixture(72572), '--item', '塗り絵');
  w.command(2, 'revalidate', '--attr', '用紙', '--quote', 'マットコート90kg 1000円', '--decision', 'revert');
  w.command(0, 'revalidate', '--attr', '用紙', '--quote', '普通紙 1000円', '--decision', 'revert');
  assert.equal(w.read().state, 'ok');
  assert.ok(fs.readdirSync(path.join(w.dir, 'order-spec')).every(name => name.endsWith('.json')));
});
test('テンプレートは台帳なしで合格し、不正なキーと条件を拒否', t => {
  const w = workspace(t), text = w.exec(0, '--template', '--original-file', fixture(72572), '--item', '塗り絵');
  fs.writeFileSync(path.join(w.dir, 'template.md'), text);
  w.exec(0, '--check', '--file', path.join(w.dir, 'template.md'));
  w.exec(2, '--init', '--key', '../escape', '--original-file', fixture(72572), '--item', '塗り絵');
  setup(w); w.command(2, 'reroute', '--cap', 'NaN'); w.command(2, 'reroute', '--deadline', '不明');
});
test('watch再生：初回だけoutbox、再掲・本人は除外、投稿とLLM呼出しを追加しない', async t => {
  const w = workspace(t), config = JSON.parse(fs.readFileSync(path.join(root, 'config/approval-chat-watch.json'), 'utf8'));
  const state = { version: 4, items: {}, incidents: [], seen: [], cursors: {}, postsPerDay: {} };
  let analyzed = 0, posted = 0, repush = false;
  const decisions = { async analyze(message) { analyzed++; return { isAsk: !message.fromKim, isProgressQuestion: false, items: [{ title: '台紙の注文', kind: 'purchase', deadlineAt: null, ledgerRef: null, isRepush: repush }] }; },
    async resolves() { return { match: false }; }, async registers() { return { match: false }; }, async sameAsk() { return { match: false }; } };
  const message = { id: '73449', chatID: 'spec-chat', chatName: '検証', ts: '2026-12-15T09:00:00+09:00', fromKim: false, text: fs.readFileSync(fixture(73449), 'utf8') };
  const run = async msg => processBatch([msg], { state, reports: w.dir, now: Date.parse(msg.ts), config, deps: { decisions, post: async () => { posted++; } } });
  await run(message); state.seen = []; state.cursors = {}; await run(message);
  repush = true; await run({ ...message, id: 'repush' });
  await run({ ...message, id: 'human', fromKim: true });
  const events = fs.readFileSync(path.join(w.dir, 'approval-chat-watch/events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(events.filter(row => row.type === 'order-spec-check').length, 1);
  const outbox = fs.readFileSync(path.join(w.dir, 'push-outbox/approval-chat-2026-12-15.md'), 'utf8');
  assert.equal((outbox.match(/【様式差し戻し・注文仕様】/gu) || []).length, 1);
  assert.equal(posted, 0); assert.equal(analyzed, 4);
});
test('watchは判断依頼でない経路変更も案件台帳と照合し、一度だけ差し戻す', async t => {
  const w = workspace(t); setup(w); substitute(w);
  const config = JSON.parse(fs.readFileSync(path.join(root, 'config/approval-chat-watch.json'), 'utf8'));
  const state = { version: 4, items: {}, incidents: [], seen: [], cursors: {}, postsPerDay: {} };
  let calls = 0;
  const decisions = { async analyze() { calls++; return { isAsk: false, isProgressQuestion: false, items: [] }; } };
  const message = { id: 'switch', chatID: 'spec-chat', chatName: '検証', ts: '2026-12-16T09:00:00+09:00', fromKim: false, text: 'sample はグラフィックに切り替えます。' };
  for (let i = 0; i < 2; i++) await processBatch([message], { state, reports: w.dir, now: Date.parse(message.ts), config, deps: { decisions } });
  const events = fs.readFileSync(path.join(w.dir, 'approval-chat-watch/events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(events.filter(row => row.type === 'order-spec-check').length, 1);
  assert.deepEqual(events.find(row => row.type === 'order-spec-check').codes, ['SPEC_ROUTE_CHANGED']);
  assert.equal(calls, 1);
  assert.match(fs.readFileSync(path.join(w.dir, 'push-outbox/approval-chat-2026-12-16.md'), 'utf8'), /【様式差し戻し・注文仕様】SPEC_ROUTE_CHANGED/u);
});
test('複数の代替はすべて再検証、別の判断待ちも残る', t => {
  const w = workspace(t); setup(w); substitute(w);
  w.command(0, 'set', '--attr', '面', '--value', '両面', '--origin', '代替:C1');
  w.command(0, 'set', '--attr', '種類', '--value', '2種', '--origin', '判断待ち');
  assert.match(w.command(2, 'reroute', '--vendor', 'グラフィック'), /判断待ち：種類=2種/u);
  assert.equal(w.read().items.filter(row => row.status === 'revalidate').length, 2);
  w.command(0, 'revalidate', '--attr', '用紙', '--quote', '普通紙 1000円', '--decision', 'revert');
  assert.equal(w.read().state, 'revalidate_required');
  w.command(0, 'revalidate', '--attr', '面', '--quote', '片面 1000円', '--decision', 'revert');
  assert.equal(w.read().state, 'pending'); assert.match(w.check(2), /SPEC_PENDING/u);
  w.command(0, 'set', '--attr', '種類', '--value', '2種', '--origin', '決定記録:beeper:chat#74083');
  assert.equal(w.read().state, 'ok'); w.check(0);
});
