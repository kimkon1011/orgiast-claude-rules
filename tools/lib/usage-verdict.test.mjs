// usage-verdict.test.mjs — usageVerdict のテスト
import test from 'node:test';
import assert from 'node:assert/strict';
import { usageVerdict, usageVerdictLine, annotateUsageMarkdown } from './usage-verdict.mjs';

/**
 * 日時文字列(JST)をパースして ms を返す。
 */
function jstMs(str) {
  const s = String(str).trim().replace(/\//g, '-').replace(/\s+JST$/i, '');
  const withSec = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s) ? s + ':00' : s;
  return Date.parse(withSec.replace(' ', 'T') + '+09:00');
}

/**
 * takenAt から now = takenAt + 5分 を作る。
 */
function nowAfter5m(takenAt) {
  return jstMs(takenAt) + 5 * 60 * 1000;
}

// ── usageVerdict ────────────────────────────────────────────

test('リセット 2026-12-29 18:00 JST、取得 12-22 19:05、100% → 未確認(jump)', () => {
  const now = nowAfter5m('2026-12-22 19:05:00 JST');
  const v = usageVerdict({ weekPct: 100, weekResetAt: '2026-12-29 18:00:00 JST', takenAt: '2026-12-22 19:05:00 JST', now });
  assert.equal(v.ok, false);
  assert.ok(v.codes.includes('jump'));
  assert.ok(v.reasons.some(r => r.includes('急増')));
});

test('リセット 2026-12-29 18:00 JST、取得 12-22 22:35、100% → 未確認(jump)', () => {
  const now = nowAfter5m('2026-12-22 22:35:00 JST');
  const v = usageVerdict({ weekPct: 100, weekResetAt: '2026-12-29 18:00:00 JST', takenAt: '2026-12-22 22:35:00 JST', now });
  assert.equal(v.ok, false);
  assert.ok(v.codes.includes('jump'));
});

test('リセット 2026-12-29 18:00 JST、取得 12-23 06:32、3% → 確認済み', () => {
  const now = nowAfter5m('2026-12-23 06:32:00 JST');
  const v = usageVerdict({ weekPct: 3, weekResetAt: '2026-12-29 18:00:00 JST', takenAt: '2026-12-23 06:32:00 JST', now });
  assert.equal(v.ok, true);
  assert.deepEqual(v.codes, []);
});

test('リセット 2026-12-29 18:00 JST、取得 12-22 19:05、1% → 確認済み', () => {
  const now = nowAfter5m('2026-12-22 19:05:00 JST');
  const v = usageVerdict({ weekPct: 1, weekResetAt: '2026-12-29 18:00:00 JST', takenAt: '2026-12-22 19:05:00 JST', now });
  assert.equal(v.ok, true);
  assert.deepEqual(v.codes, []);
});

test('prev 34%（同じ週、1時間前）→ 100% は未確認(jump)', () => {
  const now = nowAfter5m('2026-12-22 20:05:00 JST');
  const v = usageVerdict({
    weekPct: 100,
    weekResetAt: '2026-12-29 18:00:00 JST',
    takenAt: '2026-12-22 20:05:00 JST',
    prev: { weekPct: 34, weekResetAt: '2026-12-29 18:00:00 JST', takenAt: '2026-12-22 19:05:00 JST' },
    now,
  });
  assert.equal(v.ok, false);
  assert.ok(v.codes.includes('jump'));
});

test('prev 34% → 1% は未確認(drop)', () => {
  const now = nowAfter5m('2026-12-22 20:05:00 JST');
  const v = usageVerdict({
    weekPct: 1,
    weekResetAt: '2026-12-29 18:00:00 JST',
    takenAt: '2026-12-22 20:05:00 JST',
    prev: { weekPct: 34, weekResetAt: '2026-12-29 18:00:00 JST', takenAt: '2026-12-22 19:05:00 JST' },
    now,
  });
  assert.equal(v.ok, false);
  assert.ok(v.codes.includes('drop'));
});

test('リセット 12-24 00:00、prev 78%（12-22 21:00）→ 79%（12-22 23:05）は確認済み', () => {
  const now = nowAfter5m('2026-12-22 23:05:00 JST');
  const v = usageVerdict({
    weekPct: 79,
    weekResetAt: '2026-12-24 00:00:00 JST',
    takenAt: '2026-12-22 23:05:00 JST',
    prev: { weekPct: 78, weekResetAt: '2026-12-24 00:00:00 JST', takenAt: '2026-12-22 21:00:00 JST' },
    now,
  });
  assert.equal(v.ok, true);
  assert.deepEqual(v.codes, []);
});

test('週の終わり近くの 97%（prev 95%、1時間前）→ 確認済み', () => {
  const now = nowAfter5m('2026-12-22 23:05:00 JST');
  const v = usageVerdict({
    weekPct: 97,
    weekResetAt: '2026-12-24 00:00:00 JST',
    takenAt: '2026-12-22 23:05:00 JST',
    prev: { weekPct: 95, weekResetAt: '2026-12-24 00:00:00 JST', takenAt: '2026-12-22 22:05:00 JST' },
    now,
  });
  assert.equal(v.ok, true);
  assert.deepEqual(v.codes, []);
});

test('週の終わり近くの 97% の行に「停止しているとは限らない」を含む', () => {
  const now = nowAfter5m('2026-12-22 23:05:00 JST');
  const v = usageVerdict({
    weekPct: 97,
    weekResetAt: '2026-12-24 00:00:00 JST',
    takenAt: '2026-12-22 23:05:00 JST',
    prev: { weekPct: 95, weekResetAt: '2026-12-24 00:00:00 JST', takenAt: '2026-12-22 22:05:00 JST' },
    now,
  });
  const line = usageVerdictLine(v, { weekPct: 97, takenAt: '2026-12-22 23:05:00 JST' });
  assert.ok(line.includes('停止しているとは限らない'));
});

test('2時間前の値 → 未確認(stale)', () => {
  const takenAt = '2026-12-22 19:05:00 JST';
  const now = jstMs(takenAt) + 2 * 3600 * 1000;
  const v = usageVerdict({ weekPct: 5, weekResetAt: '2026-12-29 18:00:00 JST', takenAt, now });
  assert.equal(v.ok, false);
  assert.ok(v.codes.includes('stale'));
  assert.ok(v.reasons.some(r => r.includes('120分前')));
});

test('リセットが過ぎた値 → 未確認(past_reset)', () => {
  const now = nowAfter5m('2026-12-23 06:32:00 JST');
  const v = usageVerdict({
    weekPct: 50,
    weekResetAt: '2026-12-20 18:00:00 JST', // リセット時刻が now より前
    takenAt: '2026-12-23 06:32:00 JST',
    now,
  });
  assert.equal(v.ok, false);
  assert.ok(v.codes.includes('past_reset'));
});

test('リセット 17:59:59 と 18:00:00 を同じ週とみなす', () => {
  const now = nowAfter5m('2026-12-22 20:05:00 JST');
  const v = usageVerdict({
    weekPct: 40,
    weekResetAt: '2026-12-29 18:00:00 JST',
    takenAt: '2026-12-22 20:05:00 JST',
    prev: { weekPct: 34, weekResetAt: '2026-12-29 17:59:59 JST', takenAt: '2026-12-22 19:05:00 JST' },
    now,
  });
  // sameWeek とみなされ、上昇が 20 未満（40-34=6）かつ drop でもない → ok
  assert.equal(v.ok, true);
});

test('負の weekPct → invalid', () => {
  const v = usageVerdict({ weekPct: -1, weekResetAt: '2026-12-29 18:00:00 JST', takenAt: '2026-12-22 19:05:00 JST', now: nowAfter5m('2026-12-22 19:05:00 JST') });
  assert.equal(v.ok, false);
  assert.ok(v.codes.includes('invalid'));
});

test('NaN weekPct → invalid', () => {
  const v = usageVerdict({ weekPct: NaN, weekResetAt: '2026-12-29 18:00:00 JST', takenAt: '2026-12-22 19:05:00 JST', now: nowAfter5m('2026-12-22 19:05:00 JST') });
  assert.equal(v.ok, false);
  assert.ok(v.codes.includes('invalid'));
});

test('読めない takenAt → time', () => {
  const v = usageVerdict({ weekPct: 50, weekResetAt: '2026-12-29 18:00:00 JST', takenAt: 'not-a-date', now: Date.now() });
  assert.equal(v.ok, false);
  assert.ok(v.codes.includes('time'));
});

// ── usageVerdictLine ──────────────────────────────────────────

test('usageVerdictLine: 確認済みの行形式', () => {
  const v = { ok: true, reasons: [], codes: [] };
  const line = usageVerdictLine(v, { weekPct: 3, takenAt: '2026-12-23 06:32:00 JST' });
  assert.equal(line, '- 使用量の判定: 確認済み（週間3%・実測 2026-12-23 06:32 JST）');
});

test('usageVerdictLine: 未確認の行形式', () => {
  const v = { ok: false, reasons: ['急増（0%→100%、1時間あたり92.3ポイント）', 'リセット時刻が過ぎている（前の週の値）'], codes: ['jump', 'past_reset'] };
  const line = usageVerdictLine(v, { weekPct: 100, takenAt: '2026-12-22 19:05:00 JST' });
  assert.equal(line, '- 使用量の判定: 未確認（急増（0%→100%、1時間あたり92.3ポイント）／リセット時刻が過ぎている（前の週の値））。この値を人に伝えない・期限の根拠にしない');
});

// ── annotateUsageMarkdown ─────────────────────────────────────

test('annotateUsageMarkdown: 理由行の直後に挿入', () => {
  const md = '- 取得時刻: 2026-12-22 19:05:00 JST\n- 週間使用率: 100%\n- リセット日時: 2026-12-29 18:00:00 JST\n- 理由: なし\n';
  const now = nowAfter5m('2026-12-22 19:05:00 JST');
  const result = annotateUsageMarkdown(md, { weekPct: 100, weekResetAt: '2026-12-29 18:00:00 JST', takenAt: '2026-12-22 19:05:00 JST', now });
  const lines = result.markdown.split('\n');
  const reasonIdx = lines.findIndex(l => l.startsWith('- 理由:'));
  const verdictIdx = lines.findIndex(l => l.startsWith('- 使用量の判定:'));
  assert.ok(reasonIdx >= 0);
  assert.equal(verdictIdx, reasonIdx + 1);
  assert.ok(result.verdict.codes.includes('jump'));
});

test('annotateUsageMarkdown: extra usage 行の直後に挿入', () => {
  const md = '- 取得時刻: 2026-12-22 19:05:00 JST\n- 週間使用率: 100%\n- リセット日時: 2026-12-29 18:00:00 JST\n- extra usage: some\n';
  const now = nowAfter5m('2026-12-22 19:05:00 JST');
  const result = annotateUsageMarkdown(md, { weekPct: 100, weekResetAt: '2026-12-29 18:00:00 JST', takenAt: '2026-12-22 19:05:00 JST', now });
  const lines = result.markdown.split('\n');
  const extraIdx = lines.findIndex(l => l.startsWith('- extra usage:'));
  const verdictIdx = lines.findIndex(l => l.startsWith('- 使用量の判定:'));
  assert.equal(verdictIdx, extraIdx + 1);
});

test('annotateUsageMarkdown: 理由も extra usage も無ければ最初の ## 見出しの直前', () => {
  const md = '- 取得時刻: 2026-12-22 19:05:00 JST\n- 週間使用率: 100%\n- リセット日時: 2026-12-29 18:00:00 JST\n\n## 実行モデル記録\n';
  const now = nowAfter5m('2026-12-22 19:05:00 JST');
  const result = annotateUsageMarkdown(md, { weekPct: 100, weekResetAt: '2026-12-29 18:00:00 JST', takenAt: '2026-12-22 19:05:00 JST', now });
  const lines = result.markdown.split('\n');
  const verdictIdx = lines.findIndex(l => l.startsWith('- 使用量の判定:'));
  const headingIdx = lines.findIndex(l => l.startsWith('## '));
  assert.ok(verdictIdx >= 0);
  assert.ok(headingIdx >= 0);
  assert.equal(verdictIdx, headingIdx - 1);
});

test('annotateUsageMarkdown: 2回かけても判定行は1行', () => {
  const md = '- 取得時刻: 2026-12-22 19:05:00 JST\n- 週間使用率: 100%\n- リセット日時: 2026-12-29 18:00:00 JST\n- 理由: なし\n';
  const now = nowAfter5m('2026-12-22 19:05:00 JST');
  const opts = { weekPct: 100, weekResetAt: '2026-12-29 18:00:00 JST', takenAt: '2026-12-22 19:05:00 JST', now };
  const first = annotateUsageMarkdown(md, opts);
  const second = annotateUsageMarkdown(first.markdown, opts);
  const count = (second.markdown.match(/- 使用量の判定:/g) || []).length;
  assert.equal(count, 1);
});

test('annotateUsageMarkdown: 確認済みのとき行が出る', () => {
  const md = '- 取得時刻: 2026-12-23 06:32:00 JST\n- 週間使用率: 3%\n- リセット日時: 2026-12-29 18:00:00 JST\n- 理由: なし\n';
  const now = nowAfter5m('2026-12-23 06:32:00 JST');
  const result = annotateUsageMarkdown(md, { weekPct: 3, weekResetAt: '2026-12-29 18:00:00 JST', takenAt: '2026-12-23 06:32:00 JST', now });
  assert.ok(result.markdown.includes('確認済み'));
  assert.equal(result.verdict.ok, true);
});

// ── 追加: takenAt が ms 数値でも動く ──────────────────────────

test('takenAt が ms 数値でも動く', () => {
  const takenMs = jstMs('2026-12-22 19:05:00 JST');
  const now = takenMs + 5 * 60 * 1000;
  const v = usageVerdict({ weekPct: 100, weekResetAt: jstMs('2026-12-29 18:00:00 JST'), takenAt: takenMs, now });
  assert.equal(v.ok, false);
  assert.ok(v.codes.includes('jump'));
});

test('時差なしはJST、60分ちょうどは有効、リセットちょうどは前週', () => {
  const sample = { weekPct: 3, takenAt: '2026-12-23 06:32', weekResetAt: '2026/12/23 07:32:00 JST' };
  assert.deepEqual(usageVerdict({ ...sample, now: '2026-12-22T22:32:00Z' }).codes, ['past_reset']);
  assert.equal(usageVerdict({ ...sample, now: '2026-12-23T07:31:59' }).ok, true);
  for (const takenAt of [sample.takenAt, '2026-12-22T21:32:00Z', '2026/12/23 06:32:00 JST']) {
    assert.equal(usageVerdictLine({ ok: true }, { ...sample, takenAt }),
      '- 使用量の判定: 確認済み（週間3%・実測 2026-12-23 06:32 JST）');
  }
});

test('急増は20ポイント以上かつ毎時15ポイント超、減少は1ポイント超', () => {
  const weekResetAt = '2026-12-24 00:00';
  const sample = { weekResetAt, takenAt: '2026-12-22 23:05', now: '2026-12-22 23:10' };
  const prev = { weekResetAt, takenAt: '2026-12-22 22:05', weekPct: 34 };
  const codes = (weekPct, override = {}) => usageVerdict({ ...sample, weekPct, prev: { ...prev, ...override } }).codes;
  assert.deepEqual(codes(54), ['jump']);
  assert.deepEqual(codes(53), []);
  assert.deepEqual(codes(64, { takenAt: '2026-12-22 21:05' }), []);
  assert.deepEqual(codes(33), []);
  assert.deepEqual(codes(1, { weekResetAt: '2026-12-23 23:50' }), []);
  assert.deepEqual(codes(100, { takenAt: '不明' }), []);
  assert.deepEqual(codes(100, { takenAt: sample.takenAt }), []);
});

test('判定行の重複を除き、先頭見出し・空行・CRLF・末尾改行の有無を保つ', () => {
  const sample = { weekPct: 3, weekResetAt: '2026-12-29 18:00', takenAt: '2026-12-23 06:32', now: '2026-12-23 06:37' };
  const line = usageVerdictLine({ ok: true }, sample);
  const annotate = md => annotateUsageMarkdown(md, sample).markdown;
  assert.equal(annotate('## 見出し\n\n'), line + '\n## 見出し\n\n');
  assert.equal(annotate('本文\n\n'), '本文\n\n' + line + '\n');
  assert.equal(annotate('- 理由: なし'), '- 理由: なし\n' + line);
  assert.equal(annotate('理由: なし\n次の行'), '理由: なし\n' + line + '\n次の行');
  const md = '- 使用量の判定: 古い\r\n- extra usage: なし\r\n- 使用量の判定: 古い\r\n\r\n- 理由: なし';
  const expected = '- extra usage: なし\r\n' + line + '\r\n\r\n- 理由: なし';
  assert.equal(annotate(md), expected);
  assert.equal(annotate(expected), expected);
});
