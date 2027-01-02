import test from 'node:test';
import assert from 'node:assert/strict';
import { isTimeoutRow, timeoutAttempts, judgeTimeoutRows, TIMEOUT_FIX_MERGED_AT, TIMEOUT_KILL_FIX_MERGED_AT, chainUnitExcess } from './timeout-waste-judge.mjs';

const SINCE = '2026-10-16T18:50:03Z';

test('timeout 行は status または timedOut で拾う（chain の有無に依存しない）', () => {
  assert.equal(isTimeoutRow({ status: 'timeout' }), true);
  assert.equal(isTimeoutRow({ timedOut: true }), true);
  assert.equal(isTimeoutRow({ status: 124, timedOut: false }), false);
  assert.equal(isTimeoutRow({ status: 'ok' }), false);
  // 2026-10-15T15:50:25Z の実例: chain を持たない単一バックエンドの timeout 行。
  assert.equal(isTimeoutRow({ provider: 'codex', timedOut: true, secs: 540.621 }), true);
});

test('chain がある行は timeout した試行だけを捨てた秒数として数える', () => {
  const row = {
    t: '2026-10-13T04:29:23.281Z', provider: 'fallback', secs: 6153.749,
    chain: [
      { backend: 'gemini-cli', outcome: 'timeout', secs: 4953.625 },
      { backend: 'cheap-code:deepseek', outcome: 'timeout', secs: 600.027 },
      { backend: 'cheap-code:deepseek', outcome: 'ok', secs: 100 },
    ],
  };
  assert.deepEqual(timeoutAttempts(row).map((a) => a.secs), [4953.625, 600.027]);
});

test('chain が無い timeout 行は行そのものの secs を 1 試行として扱う', () => {
  // 予算は主経路の既定（--timeout 1800 秒）。旧行に timeoutSecs が無いときの後方互換。
  assert.deepEqual(timeoutAttempts({ provider: 'codex', secs: 540.621 }),
    [{ backend: 'codex', model: null, secs: 540.621, budgetSecs: 1800, path: 'primary' }]);
});

test('基準時刻より前しか無ければ「未確認（再発なし）」', () => {
  const report = judgeTimeoutRows([
    { t: '2026-10-15T15:50:25.619Z', provider: 'codex', timedOut: true, secs: 540.621 },
  ], { since: SINCE });
  assert.equal(report.verdict, 'unverified-no-recurrence');
  assert.equal(report.totalTimeoutRows, 1);
  assert.equal(report.postDeployTimeoutRows, 0);
});

test('配備後の timeout が上限内なら waste-within-cap', () => {
  const report = judgeTimeoutRows([
    { t: '2026-10-17T00:00:00Z', provider: 'codex', status: 'timeout', secs: 900.4 },
  ], { since: SINCE });
  assert.equal(report.verdict, 'waste-within-cap');
  assert.equal(report.overCapRows, 0);
  assert.equal(report.maxAttemptSecs, 900.4);
  assert.equal(Math.round(report.wasteSecs), 900);
});

test('配備後に上限を超えて捨てたら waste-exceeds-cap', () => {
  const report = judgeTimeoutRows([
    { t: '2026-10-17T00:00:00Z', provider: 'fallback', status: 'timeout', secs: 4953.6, chain: [{ backend: 'gemini-cli', outcome: 'timeout', secs: 4953.6 }] },
  ], { since: SINCE });
  assert.equal(report.verdict, 'waste-exceeds-cap');
  assert.equal(report.overCapRows, 1);
});

test('--since が不正なら例外', () => {
  assert.throws(() => judgeTimeoutRows([], { since: 'not-a-date' }), /--since/);
  assert.throws(() => judgeTimeoutRows([], { capSecs: 0 }), /cap/);
});

test('#773 のマージ時刻は引き続き公開定数として固定', () => {
  assert.equal(TIMEOUT_FIX_MERGED_AT, SINCE);
});

// 2026-10-28T09:31Z の gemini-cli 1044秒/予算600秒は孫プロセス対策(13005ed 2026-10-28T19:08:39Z)の前の行。
const PRE_FIX_ROW = {
  t: '2026-10-28T09:31:24.679Z', provider: 'fallback', status: 'timeout', secs: 1091.46,
  chain: [{ backend: 'gemini-cli', model: 'gemini-3.7-flash', outcome: 'timeout', secs: 1044.395, budgetSecs: 600 }],
};

test('既定の基準は孫プロセス対策の配備日以降で、配備前の超過行は回帰として数えない', () => {
  // 2026-11-04: sync taskkill の待ちで締切+16秒まで伸びた行(2026-11-01T16:18:49Z)を除外するため
  // 基準を kill 順序修正の配備へ進めた。値そのものは配備のたびに動くので、下限だけを固定する。
  assert.ok(Date.parse(TIMEOUT_KILL_FIX_MERGED_AT) >= Date.parse('2026-10-28T19:08:39Z'));
  assert.ok(Date.parse(TIMEOUT_KILL_FIX_MERGED_AT) > Date.parse('2026-11-01T16:18:49.555Z'));
  // 2026-12-23: forceTimer/timer を ref に修正（WSL codex timeout 超過防止）。
  // 2026-12-15〜22 の7件（max 3606.4秒/予算3600秒）を除外するため基準を進めた。
  assert.ok(Date.parse(TIMEOUT_KILL_FIX_MERGED_AT) > Date.parse('2026-12-22T15:29:17Z'),
    'timer ref 修正前の timeout 超過（12/15〜22）を除外するため基準は12月22日以降');
  const report = judgeTimeoutRows([PRE_FIX_ROW]);
  assert.equal(report.verdict, 'unverified-no-recurrence');
  assert.equal(report.totalTimeoutRows, 1);
  assert.equal(report.overCapRows, 0);
});

// 基準日は配備のたびに動くので、配備後の行は基準からの相対時刻で作る。
const AFTER_BASELINE = (offsetSecs = 3600) => new Date(Date.parse(TIMEOUT_KILL_FIX_MERGED_AT) + offsetSecs * 1000).toISOString();

test('既定の基準でも、配備後に予算を超えた試行は waste-exceeds-cap のまま', () => {
  const report = judgeTimeoutRows([
    PRE_FIX_ROW,
    { ...PRE_FIX_ROW, t: AFTER_BASELINE() },
  ]);
  assert.equal(report.verdict, 'waste-exceeds-cap');
  assert.equal(report.overCapRows, 1);
});

test('既定の基準でも、配備後の予算内 timeout は waste-within-cap', () => {
  const report = judgeTimeoutRows([
    PRE_FIX_ROW,
    { t: AFTER_BASELINE(1800), provider: 'fallback', status: 'timeout', secs: 601.958,
      chain: [{ backend: 'deepseek', outcome: 'timeout', secs: 601.958, budgetSecs: 600 }] },
  ]);
  assert.equal(report.verdict, 'waste-within-cap');
  assert.equal(report.postDeployTimeoutRows, 1);
});

// 2026-11-04 実測: timeout_waste_exceeds_cap の唯一の証拠は「予算210秒の主経路が 226.786 秒」。
// 内訳は sync taskkill の待ち 10 秒 + 締切後の猶予 5 秒 + 起動分で、kill を非同期化し猶予タイマーを
// kill より先に張れば締切+猶予(215秒級)に収まる。判定側も猶予を許容に入れ、締切+猶予+許容の
// 範囲内は捨てた秒数とみなさない。
test('締切後の kill 猶予（既定5秒）は予算超過として数えない', () => {
  const within = judgeTimeoutRows([
    { t: AFTER_BASELINE(), provider: 'codex', model: 'codex-cli/gpt-5.6-sol', timedOut: true, status: 'timeout', secs: 215.2, timeoutSecs: 210 },
  ]);
  assert.equal(within.verdict, 'waste-within-cap');
  assert.equal(within.overCapRows, 0);
  assert.equal(within.killGraceSecs, 5);

  // 修正前の実測値（締切+16.8秒）は猶予 5 秒 + 許容 5 秒を超えるので回帰として残る。
  const over = judgeTimeoutRows([
    { t: AFTER_BASELINE(), provider: 'codex', model: 'codex-cli/gpt-5.6-sol', timedOut: true, status: 'timeout', secs: 226.786, timeoutSecs: 210 },
  ]);
  assert.equal(over.verdict, 'waste-exceeds-cap');
  assert.equal(over.overCapAttempts[0].killGraceSecs, 5);
  assert.equal(over.overCapAttempts[0].path, 'primary');
});

test('2026-10-20 の実例（主経路 codex / 1800.28 秒 / chain 無し）は上限超過ではない', () => {
  const report = judgeTimeoutRows([
    { t: '2026-10-20T10:30:41.198Z', provider: 'codex', model: 'codex-cli/gpt-5.6-sol', lane: 'default_sol', timedOut: true, status: 'timeout', exitCode: 124, secs: 1800.28 },
  ], { since: SINCE });
  assert.equal(report.verdict, 'waste-within-cap');
  assert.equal(report.overCapRows, 0);
  assert.deepEqual(report.overCapAttempts, []);
  assert.equal(report.events[0].attempts[0].budgetSecs, 1800);
  assert.equal(report.events[0].attempts[0].path, 'primary');
});

test('主経路は記録された --timeout を予算に使う', () => {
  const report = judgeTimeoutRows([
    { t: '2026-10-21T00:00:00Z', provider: 'codex', timedOut: true, secs: 1800.28, timeoutSecs: 1800 },
  ], { since: SINCE });
  assert.equal(report.verdict, 'waste-within-cap');
  assert.equal(report.events[0].attempts[0].budgetSecs, 1800);
});

test('主経路でも与えた予算を超えたら上限超過としてバックエンドを残す', () => {
  const report = judgeTimeoutRows([
    { t: '2026-10-21T00:00:00Z', provider: 'codex', model: 'codex-cli/gpt-5.6-sol', timedOut: true, secs: 1900, timeoutSecs: 1800 },
  ], { since: SINCE });
  assert.equal(report.verdict, 'waste-exceeds-cap');
  assert.equal(report.overCapRows, 1);
  assert.deepEqual(report.overCapBackends, ['codex']);
  assert.equal(report.overCapAttempts[0].path, 'primary');
  assert.equal(report.overCapAttempts[0].budgetSecs, 1800);
});

// 2026-11-12 実測: gpt-6-astra が --timeout 3000 で 3025 秒動いた。予算 3000 を 25 秒超えているため
// waste-exceeds-cap（TIMEOUT_KILL_FIX_MERGED_AT より前なので明示的に since を指定）。
test('2026-11-12 実例（主経路 codex gpt-6-astra / 3025.112 秒 / timeoutSecs=3000）は上限超過', () => {
  const report = judgeTimeoutRows([
    {
      t: '2026-11-12T01:33:52.714Z',
      provider: 'codex',
      model: 'codex-cli/gpt-6-astra',
      lane: 'long_timeout',
      timedOut: true,
      status: 'timeout',
      timeoutSecs: 3000,
      secs: 3025.112,
      origin: 'unattended',
    },
  ], { since: '2026-11-03T15:38:52Z' }); // 古い基準時刻で判定
  assert.equal(report.verdict, 'waste-exceeds-cap');
  assert.equal(report.overCapRows, 1);
  assert.equal(report.overCapAttempts[0].path, 'primary');
  assert.equal(report.overCapAttempts[0].backend, 'codex');
  assert.equal(report.overCapAttempts[0].budgetSecs, 3000);
  assert.equal(report.overCapAttempts[0].secs, 3025.112);
  assert.equal(report.maxAttemptSecs, 3025.112);
});

test('チェーン試行は記録された budgetSecs を予算に使う', () => {
  const report = judgeTimeoutRows([
    { t: '2026-10-21T00:00:00Z', provider: 'fallback', timedOut: true, secs: 950, chain: [
      { backend: 'gemini-cli', outcome: 'timeout', secs: 950, budgetSecs: 900 },
    ] },
  ], { since: SINCE });
  assert.equal(report.verdict, 'waste-exceeds-cap');
  assert.deepEqual(report.overCapBackends, ['gemini-cli']);
  assert.equal(report.overCapAttempts[0].path, 'fallback');
});

test('チェーン試行で budgetSecs が無い旧行は既定 900 秒で判定する', () => {
  const report = judgeTimeoutRows([
    { t: '2026-10-21T00:00:00Z', provider: 'fallback', timedOut: true, secs: 1000, chain: [
      { backend: 'cheap-code:deepseek', outcome: 'timeout', secs: 1000 },
    ] },
  ], { since: SINCE });
  assert.equal(report.verdict, 'waste-exceeds-cap');
  assert.equal(report.events[0].attempts[0].budgetSecs, 900);
});

test('チェーン試行は budgetSecs が記録されていれば既定より大きい予算を認める', () => {
  const report = judgeTimeoutRows([
    { t: '2026-10-21T00:00:00Z', provider: 'fallback', timedOut: true, secs: 1100, chain: [
      { backend: 'gemini-cli', outcome: 'timeout', secs: 1100, budgetSecs: 1200 },
    ] },
  ], { since: SINCE });
  assert.equal(report.verdict, 'waste-within-cap');
  assert.equal(report.events[0].attempts[0].budgetSecs, 1200);
});

// 2026-12-25〜26 実測のパターン: 主経路 codex が timeoutSecs を 10〜55 秒超過。
// killProcessTree と ref された main timer により、超過は killGrace(5秒) + 許容(5秒) = 10秒以内に
// 収まるべきだが、timer が unref だった時期は 55 秒まで超過した。
// ここでは超過の検出と killGrace の許容を検証する。
test('主経路の timeout 超過が killGrace を超えたら waste-exceeds-cap として検出する', () => {
  // 10秒超過（killGrace 5秒 + 許容 5秒 をちょうど超える）→ waste-exceeds-cap
  const over = judgeTimeoutRows([
    { t: AFTER_BASELINE(), provider: 'codex', model: 'codex-cli/gpt-5.6-sol', timedOut: true, status: 'timeout', secs: 2411, timeoutSecs: 2400 },
  ]);
  assert.equal(over.verdict, 'waste-exceeds-cap');
  assert.equal(over.overCapRows, 1);
  assert.equal(over.overCapAttempts[0].path, 'primary');
  assert.equal(over.overCapAttempts[0].backend, 'codex');
  assert.equal(over.overCapAttempts[0].budgetSecs, 2400);
  assert.equal(over.overCapAttempts[0].secs, 2411);
  assert.equal(over.overCapAttempts[0].killGraceSecs, 5);

  // 55秒超過 → waste-exceeds-cap
  const over55 = judgeTimeoutRows([
    { t: AFTER_BASELINE(), provider: 'codex', model: 'codex-cli/gpt-5.6-sol', timedOut: true, status: 'timeout', secs: 2755, timeoutSecs: 2700 },
  ]);
  assert.equal(over55.verdict, 'waste-exceeds-cap');
  assert.equal(over55.overCapRows, 1);
  assert.equal(over55.overCapAttempts[0].budgetSecs, 2700);

  // 超過が killGrace + tolerance 以内（32秒超過/予算2400、killGrace 5 + tolerance 5 = 10）
  // 32 > 10 → waste-exceeds-cap
  const over32 = judgeTimeoutRows([
    { t: AFTER_BASELINE(), provider: 'codex', model: 'codex-cli/gpt-5.6-sol', timedOut: true, status: 'timeout', secs: 1832, timeoutSecs: 1800 },
  ]);
  assert.equal(over32.verdict, 'waste-exceeds-cap');
  assert.equal(over32.overCapRows, 1);

  // 超過が killGrace + tolerance 以内（17秒超過/予算3000、killGrace 5 + tolerance 5 = 10）
  // 17 > 10 → waste-exceeds-cap
  const over17 = judgeTimeoutRows([
    { t: AFTER_BASELINE(), provider: 'codex', model: 'codex-cli/gpt-6-astra', timedOut: true, status: 'timeout', secs: 3017, timeoutSecs: 3000 },
  ]);
  assert.equal(over17.verdict, 'waste-exceeds-cap');
  assert.equal(over17.overCapRows, 1);

  // 超過が killGrace + tolerance 以内（9秒超過）→ waste-within-cap（許容範囲内）
  const within = judgeTimeoutRows([
    { t: AFTER_BASELINE(), provider: 'codex', model: 'codex-cli/gpt-5.6-sol', timedOut: true, status: 'timeout', secs: 1809, timeoutSecs: 1800 },
  ]);
  assert.equal(within.verdict, 'waste-within-cap');
  assert.equal(within.overCapRows, 0);
});

test('主経路 timeout 超過の overCapAttempts に path/backend/model を正しく載せる', () => {
  const report = judgeTimeoutRows([
    { t: AFTER_BASELINE(), provider: 'codex', model: 'codex-cli/gpt-5.6-sol', timedOut: true, status: 'timeout', secs: 2432, timeoutSecs: 2400 },
  ]);
  assert.equal(report.overCapAttempts.length, 1);
  const a = report.overCapAttempts[0];
  assert.equal(a.path, 'primary');
  assert.equal(a.backend, 'codex');
  assert.equal(a.model, 'codex-cli/gpt-5.6-sol');
  assert.equal(a.secs, 2432);
  assert.equal(a.budgetSecs, 2400);
  assert.equal(a.killGraceSecs, 5);
  assert.equal(a.provider, 'codex');
  assert.ok(a.t);
});

// chain unit(entry, secs) — 個別チェーン要素の secs が budgetSecs を超えているか判定する
test('chainUnitExcess は予算内の chain 要素を超過なしと判定する', () => {
  const result = chainUnitExcess({ backend: 'gemini-cli', secs: 195, budgetSecs: 200 });
  assert.equal(result.exceeds, false);
  assert.equal(result.excessSecs, 0);
  assert.equal(result.backend, 'gemini-cli');
});

test('chainUnitExcess は予算+猶予+許容を超えた chain 要素を超過ありと判定する', () => {
  // 予算 200 + 猶予 5 + 許容 5 = 210 秒。215 > 210 → 超過
  const result = chainUnitExcess({ backend: 'cheap-code:deepseek', secs: 215, budgetSecs: 200 });
  assert.equal(result.exceeds, true);
  assert.equal(Math.round(result.excessSecs), 5);
  assert.equal(result.backend, 'cheap-code:deepseek');
});

test('chainUnitExcess は猶予と許容を超えない範囲の超過を超過なしと判定する', () => {
  // 予算 200 + 猶予 5 + 許容 5 = 210 秒。205 ≤ 210 → 超過なし
  const result = chainUnitExcess({ backend: 'gemini-cli', secs: 205, budgetSecs: 200 });
  assert.equal(result.exceeds, false);
});

test('chainUnitExcess は secs が無効な chain 要素を超過なしと判定する', () => {
  assert.equal(chainUnitExcess({}).exceeds, false);
  assert.equal(chainUnitExcess(null).exceeds, false);
  assert.equal(chainUnitExcess({ secs: NaN, budgetSecs: 200 }).exceeds, false);
  assert.equal(chainUnitExcess({ secs: 100 }).exceeds, false);
});

test('chainUnitExcess は killGraceSecs / toleranceSecs を引数で変更できる', () => {
  // 予算 200 + 猶予 10 + 許容 10 = 220 秒。215 ≤ 220 → 超過なし
  const within = chainUnitExcess({ backend: 'gemini-cli', secs: 215, budgetSecs: 200 }, { killGraceSecs: 10, toleranceSecs: 10 });
  assert.equal(within.exceeds, false);

  // 予算 200 + 猶予 0 + 許容 0 = 200 秒。205 > 200 → 超過
  const over = chainUnitExcess({ backend: 'gemini-cli', secs: 205, budgetSecs: 200 }, { killGraceSecs: 0, toleranceSecs: 0 });
  assert.equal(over.exceeds, true);
});

test('chainUnitExcess は excessive な entry の excessSecs を正しく計算する（2026-12-25〜26 実測パターン）', () => {
  // 主経路: 予算 2400 + 猶予 5 + 許容 5 = 2410 秒。2432 - 2410 = 22 秒超過
  const result = chainUnitExcess({ secs: 2432, budgetSecs: 2400, backend: 'codex' });
  assert.equal(result.exceeds, true);
  assert.equal(result.excessSecs, 22);
  assert.equal(Math.round(result.allowable), 2410);

  // 主経路: 予算 2700 + 猶予 5 + 許容 5 = 2710 秒。2755 - 2710 = 45 秒超過
  const result2 = chainUnitExcess({ secs: 2755, budgetSecs: 2700, backend: 'codex' });
  assert.equal(result2.exceeds, true);
  assert.equal(result2.excessSecs, 45);

  // chain fallback: 予算 900 + 猶予 5 + 許容 5 = 910 秒。950 - 910 = 40 秒超過
  const result3 = chainUnitExcess({ secs: 950, budgetSecs: 900, backend: 'gemini-cli' });
  assert.equal(result3.exceeds, true);
  assert.equal(result3.excessSecs, 40);
});
