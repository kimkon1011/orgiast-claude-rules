import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  longTermValue, resolveValues, tierOf, rankStuck, dailyLoopPlan,
  chasePolicy, nextChase, formatChaseLine, policyForItem,
} from './lib/stuck-value-rank.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const FIX = dir => JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'fixtures', 'stuck-value-rank', dir), 'utf8'));

// ─── 事例1: 事故#95の再現 ─────────────────────────────────────
test('事例1-長期効果額: OTA経路 unitYen=32643, perMonth=8 → 3133728', () => {
  const item = { value: { unitYen: 32643, perMonth: 8, months: 12 } };
  const result = longTermValue(item);
  assert.equal(result.known, true);
  assert.equal(result.longTermYen, 32643 * 8 * 12); // 3133728
  assert.equal(result.dailyLossYen, 32643 * 8 / 30); // ≈ 8704.8
});

test('事例1-前提解決: Beds24.unlocks=["ota"] → 長期効果額 = otaの値 = 3133728', () => {
  const items = FIX('case1-items.json');
  const { items: resolved } = resolveValues(items);
  const beds24 = resolved.find(i => i.id === 'beds24');
  const ota = resolved.find(i => i.id === 'ota');
  assert.ok(beds24._isPrerequisite);
  assert.equal(beds24._longTermYen, 32643 * 8 * 12);
  assert.equal(ota._longTermYen, 32643 * 8 * 12);
  assert.equal(ota._isPrerequisite, false);
});

test('事例1-階級: Beds24 = A（前提）, OTA = A（100万円超）', () => {
  const items = FIX('case1-items.json');
  const { items: resolved } = resolveValues(items);
  assert.equal(tierOf(resolved.find(i => i.id === 'beds24')), 'A');
  assert.equal(tierOf(resolved.find(i => i.id === 'ota')), 'A');
});

test('事例1-dailyLoopPlan: firstAction が Beds24, longTermYen=3133728, dailyLoss≈8705', () => {
  const items = FIX('case1-items.json');
  const measures = FIX('case1-measures.json');
  const plan = dailyLoopPlan(items, measures, { now: '2026-12-18T12:00:00+09:00' });
  assert.ok(plan.firstAction);
  // 新しい対策の最大効果額（232860）は前提（3,133,728）を超えない → 前提が先頭
  assert.equal(plan.firstAction.id, 'beds24');
  assert.equal(plan.firstAction.longTermYen, 3133728);
  assert.ok(plan.reason.includes('前提の詰まり'));
});

// ─── 事例2: 新対策が前提を上回る ──────────────────────────────
test('事例2-新対策(500万)が前提より大きい → その対策だけ前提より前', () => {
  const items = FIX('case2-items.json');
  const measures = FIX('case2-measures.json');
  const plan = dailyLoopPlan(items, measures, { now: '2026-12-18T12:00:00+09:00' });
  // m1 (oneTimeYen=5,000,000) > 前提 (3,133,728) → 先頭
  assert.equal(plan.order[0].id, 'm1');
  assert.equal(plan.order[0].title, '対策B 大型改善');
  // 前提（beds24）が次
  assert.equal(plan.order[1].id, 'beds24');
  // m2 (50,000) < 前提 → 前提の後
  assert.equal(plan.order[2].id, 'm2');
  assert.ok(plan.reason.includes('新しい対策'));
});

// ─── 事例3: rankStuck の並び順 ────────────────────────────────
test('事例3-rankStuck: A → U → B → C(期限あり) → C(期限なし)', () => {
  const items = FIX('case3-items.json');
  // item-a に unlocks を追加して前提にする
  const modItems = items.map(i => i.id === 'item-a' ? { ...i, unlocks: ['item-sub'] } : i);
  // item-sub がないので warnings が出るが問題ない
  const { items: mod } = resolveValues([...modItems, { id: 'item-sub', title: '子', value: { oneTimeYen: 100 } }]);
  // item-a に unlocks を再設定
  const a = mod.find(i => i.id === 'item-a');
  a.unlocks = ['item-sub'];
  const ranked = rankStuck(mod, { now: '2026-12-18T12:00:00+09:00' });
  const ids = ranked.map(e => e.item.id);
  // A（前提）→ U → B → C(期限あり) → C(期限なし)
  assert.equal(ids[0], 'item-a');   // A前提
  assert.equal(ids[1], 'item-u');   // U
  assert.equal(ids[2], 'item-b');   // B
  assert.equal(ids[3], 'item-c2');  // C 期限あり
  assert.equal(ids[4], 'item-c1');  // C 期限なし
  assert.equal(ranked[4].tier, 'C');
});

test('事例3-階級計算: A(500万)・B(30万)・C(5万/3万)・U', () => {
  const items = FIX('case3-items.json');
  const { items: resolved } = resolveValues(items);
  assert.equal(tierOf(resolved.find(i => i.id === 'item-a'), { aYen: 1000000, bYen: 100000 }), 'A');
  assert.equal(tierOf(resolved.find(i => i.id === 'item-b'), { aYen: 1000000, bYen: 100000 }), 'B');
  assert.equal(tierOf(resolved.find(i => i.id === 'item-c1'), { aYen: 1000000, bYen: 100000 }), 'C');
  assert.equal(tierOf(resolved.find(i => i.id === 'item-c2'), { aYen: 1000000, bYen: 100000 }), 'C');
  assert.equal(tierOf(resolved.find(i => i.id === 'item-u'), { aYen: 1000000, bYen: 100000 }), 'U');
});

test('事例3-needsEstimate: U のみ true', () => {
  const items = FIX('case3-items.json');
  const { items: resolved } = resolveValues(items);
  const ranked = rankStuck(resolved, { now: '2026-12-18T12:00:00+09:00' });
  const u = ranked.find(e => e.item.id === 'item-u');
  assert.equal(u.needsEstimate, true);
  assert.equal(u.tier, 'U');
});

// ─── 事例4: nextChase ────────────────────────────────────────
test('事例4-A期限なし・72時間超でもstopにならない', () => {
  const policy = chasePolicy('A');
  assert.ok(policy);
  assert.equal(policy.stopNoDeadline, false);
  // nextChase で due が返る
  const item = { tier: 'A', deadlineAt: null, firstSeenAt: '2026-12-10T08:00:00+09:00' };
  const config = { quietHours: { start: '23:00', end: '07:00', advanceFrom: '22:00' } };
  // now = 12/18 10:00 JST = 12/18 01:00Z, last post = 12/17 01:00Z → 24h ago
  const now = '2026-12-18T10:00:00+09:00';
  const result = nextChase(item, { now, posts: ['2026-12-17T01:00:00Z'], config });
  assert.equal(result.due, true);
  assert.equal(result.stage, 'repost');
});

test('事例4-A・24時間ごとにdue・3回後kim-inbox・48時間ごと・7回目後incident-candidate', () => {
  const policy = chasePolicy('A');
  assert.equal(policy.intervalHours, 24);
  assert.equal(policy.firstEscalateAfter, 3);
  assert.equal(policy.escalate, 'kim-inbox');
  assert.equal(policy.afterEscalateIntervalHours, 48);
  assert.equal(policy.maxPosts, 7);
  assert.equal(policy.onMax, 'incident-candidate');

  const item = { tier: 'A', deadlineAt: null, firstSeenAt: '2026-12-10T08:00:00+09:00' };
  const config = { quietHours: { start: '23:00', end: '07:00', advanceFrom: '22:00' } };

  // 初回 due（前回投稿なし）
  const r1 = nextChase(item, { now: '2026-12-18T10:00:00+09:00', posts: [], config });
  assert.equal(r1.due, true);
  assert.equal(r1.stage, 'repost');

  // posts.length=3 → 4回目の判定。3回目の後なので kim-inbox（escalated 後は48h間隔）
  const r4 = nextChase(item, { now: '2026-12-22T19:00:00+09:00', posts: [
    '2026-12-17T10:00:00Z', '2026-12-19T10:00:00Z', '2026-12-20T10:00:00Z',
  ], config });
  assert.equal(r4.stage, 'kim-inbox');

  // posts.length=7 → 8回目の判定。7回以上なので incident-candidate
  const r8 = nextChase(item, { now: '2026-12-28T10:00:00+09:00', posts: [
    '2026-12-17T10:00:00Z', '2026-12-18T10:00:00Z', '2026-12-19T10:00:00Z',
    '2026-12-21T10:00:00Z', '2026-12-22T10:00:00Z', '2026-12-23T10:00:00Z',
    '2026-12-25T10:00:00Z',
  ], config });
  assert.equal(r8.stage, 'incident-candidate');
});

test('事例4-C期限なし・既存どおりstop（nextChase は null を返す）', () => {
  const r = chasePolicy('C');
  assert.equal(r, null);
  const item = { tier: 'C', deadlineAt: null, firstSeenAt: '2026-12-10T08:00:00+09:00' };
  const config = { quietHours: { start: '23:00', end: '07:00', advanceFrom: '22:00' } };
  const result = nextChase(item, { now: '2026-12-18T10:00:00+09:00', posts: [], config });
  assert.equal(result.due, false);
  assert.equal(result.stage, null);
});

test('事例4-23:30はdueにならない（静音時間）', () => {
  const item = { tier: 'A', deadlineAt: null, firstSeenAt: '2026-12-10T08:00:00+09:00' };
  const config = { quietHours: { start: '23:00', end: '07:00', advanceFrom: '22:00' } };
  const result = nextChase(item, { now: '2026-12-18T23:30:00+09:00', posts: ['2026-12-17T10:00:00Z'], config });
  assert.equal(result.due, false);
});

test('事例4-22:10は前倒しdue（翌朝までにdueになる）', () => {
  const item = { tier: 'A', deadlineAt: null, firstSeenAt: '2026-12-10T08:00:00+09:00' };
  const config = { quietHours: { start: '23:00', end: '07:00', advanceFrom: '22:00' } };
  // 22:10 JST = 13:10Z, 前回投稿から24h経過 → 22:00-23:00 で翌朝7時までにdueになるので前倒しdue
  // posts 0時Z = 9時JST, 22:10JST - 9:00JST = 13h では足りないので、もっと古い投稿を使う
  const result = nextChase(item, { now: '2026-12-18T22:10:00+09:00', posts: ['2026-12-16T22:00:00Z'], config });
  assert.equal(result.due, true);
});

// ─── 事例5: approval-chat-watch 側の統合（純関数のみ）──────
test('事例5-formatChaseLine: value あり → 効果行が含まれる', () => {
  const item = {
    _longTermYen: 3133728,
    _dailyLossYen: 8705,
    _valueKnown: true,
    deadlineAt: '2026-12-20T18:00:00+09:00',
    blocker: '書類不足',
    replyExample: '書類を再送します',
  };
  const line = formatChaseLine(item);
  assert.match(line, /効果 長期約313万円/);
  assert.match(line, /1日あたり約8705円の損/);
  assert.match(line, /崩れる期限/);
  assert.match(line, /止まっている理由: 書類不足/);
  assert.match(line, /返事の例: 書類を再送します/);
});

test('事例5-formatChaseLine: value なし → 効果行なし', () => {
  const item = {
    _longTermYen: 0,
    _dailyLossYen: 0,
    _valueKnown: false,
    deadlineAt: null,
    blocker: '未記入',
    replyExample: '未記入',
  };
  const line = formatChaseLine(item);
  assert.doesNotMatch(line, /効果/);
  assert.match(line, /崩れる期限 未記入/);
});

test('事例5-rankStuck: A（valueあり）が先頭', () => {
  const items = FIX('case5-items-value.json');
  const { items: resolved } = resolveValues(items);
  const ranked = rankStuck(resolved, { now: '2026-12-18T12:00:00+09:00' });
  assert.equal(ranked[0].item.id, 'item-a-value');
  assert.equal(ranked[0].tier, 'A');
  assert.equal(ranked[1].item.id, 'item-c-no-value');
  assert.equal(ranked[1].tier, 'U');
});

// ─── 事例6: 循環・存在しないID ────────────────────────────────
test('事例6-循環参照の警告が出る・処理が落ちない', () => {
  const items = FIX('case6-items.json');
  const { items: resolved, warnings } = resolveValues(items);
  // 循環と存在しないIDの warning
  assert.ok(warnings.length >= 2);
  assert.ok(warnings.some(w => w.includes('循環参照')));
  assert.ok(warnings.some(w => w.includes('存在しない id')));
  // 処理が中断されていない
  assert.equal(resolved.length, 3);
  assert.ok(resolved.find(i => i.id === 'cycle-a'));
  assert.ok(resolved.find(i => i.id === 'cycle-b'));
  assert.ok(resolved.find(i => i.id === 'missing-ref'));
});

test('事例6-循環時は自分の値を使う', () => {
  const items = FIX('case6-items.json');
  const { items: resolved } = resolveValues(items);
  const a = resolved.find(i => i.id === 'cycle-a');
  const b = resolved.find(i => i.id === 'cycle-b');
  // 循環なので unlocks は解決せず自分の値のみ
  assert.equal(a._longTermYen, 100000);
  assert.equal(b._longTermYen, 200000);
});

test('事例6-存在しないIDの参照は無視、かつ warnings に出る', () => {
  const items = FIX('case6-items.json');
  const { warnings } = resolveValues(items);
  assert.ok(warnings.some(w => w.includes('nonexistent-id')));
});

// ─── 境界値・ユーティリティ ────────────────────────────────────
test('longTermValue: value が無い → known:false', () => {
  assert.deepEqual(longTermValue({}), { known: false, longTermYen: 0, dailyLossYen: 0 });
  assert.deepEqual(longTermValue({ value: null }), { known: false, longTermYen: 0, dailyLossYen: 0 });
  assert.deepEqual(longTermValue({ value: {} }), { known: false, longTermYen: 0, dailyLossYen: 0 });
});

test('longTermValue: oneTimeYen のみ', () => {
  const r = longTermValue({ value: { oneTimeYen: 500000 } });
  assert.equal(r.longTermYen, 500000);
  assert.equal(r.dailyLossYen, 0);
});

test('tierOf: 閾値オーバーライド', () => {
  const item = { _longTermYen: 500000, _valueKnown: true, _isPrerequisite: false };
  assert.equal(tierOf(item, { aYen: 1000000, bYen: 100000 }), 'B');
  assert.equal(tierOf(item, { aYen: 300000, bYen: 100000 }), 'A');
  assert.equal(tierOf(item, { aYen: 1000000, bYen: 600000 }), 'C');
});

test('chasePolicy: B tier → intervalHours 48', () => {
  const p = chasePolicy('B');
  assert.ok(p);
  assert.equal(p.intervalHours, 48);
  assert.equal(p.maxPosts, 3);
  assert.equal(p.escalate, 'kim-inbox');
  assert.equal(p.stopNoDeadline, false);
});

test('chasePolicy: C → null, U → null', () => {
  assert.equal(chasePolicy('C'), null);
  assert.equal(chasePolicy('U'), null);
});

// ─── policyForItem ──────────────────────────────────────────────
test('policyForItem: A の value あり → ポリシーを返す', () => {
  const item = { value: { oneTimeYen: 2000000 } };
  const p = policyForItem(item);
  assert.ok(p);
  assert.equal(p.intervalHours, 24);
  assert.equal(p.firstEscalateAfter, 3);
  assert.equal(p.maxPosts, 7);
});

test('policyForItem: B の value あり → ポリシーを返す', () => {
  const item = { value: { oneTimeYen: 300000 } };
  const p = policyForItem(item);
  assert.ok(p);
  assert.equal(p.intervalHours, 48);
  assert.equal(p.maxPosts, 3);
});

test('policyForItem: C の value あり → null', () => {
  const item = { value: { oneTimeYen: 50000 } };
  assert.equal(policyForItem(item), null);
});

test('policyForItem: U の value あり（数値なし）→ null', () => {
  const item = { value: { unitYen: 'abc' } };
  assert.equal(policyForItem(item), null);
});

test('policyForItem: value なし・unlocks なし → null', () => {
  assert.equal(policyForItem({}), null);
});

test('policyForItem: unlocks のみ（自分の値なし）→ U なので null', () => {
  const item = { unlocks: ['child'] };
  // unlocks のみ・自分の値なし → tier U → chasePolicy('U')=null
  assert.equal(policyForItem(item), null);
});

test('policyForItem: tierConfig オーバーライドを反映する', () => {
  const item = { value: { oneTimeYen: 500000 } };
  const p = policyForItem(item, { aYen: 300000, bYen: 100000 });
  assert.ok(p);
  assert.equal(p.intervalHours, 24);
  const p2 = policyForItem(item, { aYen: 1000000, bYen: 600000 });
  assert.equal(p2, null);
});

test('nextChase: B tier maxPosts超えでstop', () => {
  const item = { tier: 'B', deadlineAt: '2026-12-20T18:00:00+09:00', firstSeenAt: '2026-12-10T08:00:00+09:00' };
  const config = { quietHours: { start: '23:00', end: '07:00', advanceFrom: '22:00' } };
  const now = '2026-12-19T21:00:00+09:00';
  // 0 posts → due, stage=repost
  assert.equal(nextChase(item, { now, posts: [], config }).stage, 'repost');
  // 1 post → due, stage=kim-inbox (B tier escalates after 1)
  assert.equal(nextChase(item, { now, posts: ['2026-12-16T14:00:00Z'], config }).stage, 'kim-inbox');
  // 3 posts (maxPosts) → stop
  assert.equal(nextChase(item, { now, posts: ['2026-12-14T14:00:00Z', '2026-12-15T14:00:00Z', '2026-12-16T14:00:00Z'], config }).stage, 'stop');
});

test('longTermValue: months 既定値12', () => {
  const r = longTermValue({ value: { unitYen: 10000, perMonth: 2 } });
  assert.equal(r.longTermYen, 10000 * 2 * 12);
});

test('longTermValue: months 明示指定', () => {
  const r = longTermValue({ value: { unitYen: 10000, perMonth: 2, months: 6 } });
  assert.equal(r.longTermYen, 10000 * 2 * 6);
});

test('resolveValues: unlocks 先の合計（複数）', () => {
  const items = [
    { id: 'root', unlocks: ['child1', 'child2'], title: 'root' },
    { id: 'child1', value: { oneTimeYen: 100000 }, title: 'c1' },
    { id: 'child2', value: { oneTimeYen: 200000 }, title: 'c2' },
  ];
  const { items: resolved } = resolveValues(items);
  const root = resolved.find(i => i.id === 'root');
  assert.equal(root._longTermYen, 300000); // max(0, 100000+200000)
});

test('rankStuck: firstSeenAt で昇順', () => {
  const items = [
    { id: 'a', title: 'A', value: { oneTimeYen: 50000 }, firstSeenAt: '2026-12-12T08:00:00+09:00' },
    { id: 'b', title: 'B', value: { oneTimeYen: 50000 }, firstSeenAt: '2026-12-10T08:00:00+09:00' },
    { id: 'c', title: 'C', value: { oneTimeYen: 50000 }, firstSeenAt: '2026-12-11T08:00:00+09:00' },
  ];
  const { items: resolved } = resolveValues(items);
  const ranked = rankStuck(resolved, { now: '2026-12-18T12:00:00+09:00' });
  // 同額・同 deadline（無し）→ firstSeenAt 昇順
  assert.equal(ranked[0].item.id, 'b');
  assert.equal(ranked[1].item.id, 'c');
  assert.equal(ranked[2].item.id, 'a');
});

test('dailyLoopPlan: changeMethod は 2日以上続く前提で true', () => {
  const items = [
    { id: 'old-prereq', title: '古い前提', unlocks: ['child'], firstSeenAt: '2026-12-10T08:00:00+09:00' },
    { id: 'child', value: { oneTimeYen: 100000 }, title: '子', firstSeenAt: '2026-12-10T08:00:00+09:00' },
  ];
  const plan = dailyLoopPlan(items, [], { now: '2026-12-18T12:00:00+09:00' });
  assert.equal(plan.changeMethod, true);
});

test('dailyLoopPlan: 新しく発生した前提は changeMethod:false', () => {
  const items = [
    { id: 'new-prereq', title: '新しい前提', unlocks: ['child'], firstSeenAt: '2026-12-18T08:00:00+09:00' },
    { id: 'child', value: { oneTimeYen: 100000 }, title: '子', firstSeenAt: '2026-12-10T08:00:00+09:00' },
  ];
  const plan = dailyLoopPlan(items, [], { now: '2026-12-18T12:00:00+09:00' });
  assert.equal(plan.changeMethod, false);
});

// ─── 並び順の詳細確認（事例3のプロパティ） ────────────────────
test('rankStuck の各エントリに rank・tier・longTermYen・dailyLossYen・isPrerequisite が含まれる', () => {
  const items = [
    { id: 'test-a', title: 'テストA', value: { oneTimeYen: 2000000 }, firstSeenAt: '2026-12-10T08:00:00+09:00' },
  ];
  const { items: resolved } = resolveValues(items);
  const ranked = rankStuck(resolved, { now: '2026-12-18T12:00:00+09:00' });
  const entry = ranked[0];
  assert.ok(typeof entry.rank === 'number');
  assert.ok(typeof entry.tier === 'string');
  assert.ok(typeof entry.longTermYen === 'number');
  assert.ok(typeof entry.dailyLossYen === 'number');
  assert.ok(typeof entry.isPrerequisite === 'boolean');
});

test('longTermValue: value に数値でないプロパティがあっても落ちない', () => {
  const r = longTermValue({ value: { unitYen: 'abc', perMonth: null, oneTimeYen: undefined } });
  assert.equal(r.known, false);
});

// ─── 事例7: dailyLoopPlan の新並び ──────────────────────────────
test('事例7-dailyLoopPlan: 前提→未記入→残り(同額firstSeenAt→deadlineAt)・blocked', () => {
  const items = FIX('case7-items.json');
  const measures = FIX('case7-measures.json');
  const plan = dailyLoopPlan(items, measures, { now: '2026-12-18T06:00:00+09:00' });

  // 期待する並び: beds24-kyc → aw-unknown → aw-big → m1 → aw-print → m2
  const ids = plan.order.map(i => i.id);
  assert.equal(ids[0], 'beds24-kyc', '前提が先頭');
  assert.equal(ids[1], 'aw-unknown', '未記入が次');
  assert.equal(ids[2], 'aw-big', '同額232860はfirstSeenAtありが先');
  assert.equal(ids[3], 'm1', '対策firstSeenAtなしが後');
  assert.equal(ids[4], 'aw-print', '同額16500はdeadlineAtありが先');
  assert.equal(ids[5], 'm2', '対策deadlineAtなしが後');

  // ota が blocked
  assert.ok(Array.isArray(plan.blocked));
  assert.equal(plan.blocked.length, 1);
  assert.equal(plan.blocked[0].id, 'ota');
  assert.equal(plan.blocked[0].blockedBy, 'beds24-kyc');
});

test('事例7-dailyLoopPlan: firstAction は beds24-kyc', () => {
  const items = FIX('case7-items.json');
  const measures = FIX('case7-measures.json');
  const plan = dailyLoopPlan(items, measures, { now: '2026-12-18T06:00:00+09:00' });
  assert.equal(plan.firstAction.id, 'beds24-kyc');
  // 対策が前提を上回らない
  assert.ok(plan.reason.includes('前提の詰まり'));
});

test('事例7-dailyLoopPlan: changeMethod は 2日超で true', () => {
  const items = FIX('case7-items.json');
  const measures = FIX('case7-measures.json');
  const plan = dailyLoopPlan(items, measures, { now: '2026-12-18T06:00:00+09:00' });
  // beds24-kyc firstSeenAt 12/10 → 12/18 で 8日超
  assert.equal(plan.changeMethod, true);
});

test('事例7-aw-unknown needsEstimate が表示用に反映される', () => {
  const items = FIX('case7-items.json');
  const { items: resolved } = resolveValues(items);
  const ranked = rankStuck(resolved, { now: '2026-12-18T06:00:00+09:00' });
  const u = ranked.find(e => e.item.id === 'aw-unknown');
  assert.equal(u.needsEstimate, true);
  assert.equal(u.tier, 'U');
  assert.equal(u.longTermYen, 0);
});

test('事例7-blocked の ota は _longTermYen が正しく設定されている', () => {
  const items = FIX('case7-items.json');
  const measures = FIX('case7-measures.json');
  const plan = dailyLoopPlan(items, measures, { now: '2026-12-18T06:00:00+09:00' });
  const ota = plan.blocked.find(i => i.id === 'ota');
  assert.ok(ota);
  // ota 自体の値は 32643 * 8 * 12 = 3133728
  assert.equal(ota._longTermYen, 32643 * 8 * 12);
  // order に ota は含まれない
  assert.equal(plan.order.find(i => i.id === 'ota'), undefined);
});