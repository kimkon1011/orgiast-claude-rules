## 概要

`killProcessTree` と `fallbackBackendTimeoutSecs` のタイムアウト超過を検出・短縮する仕組みを追加します。

### 変更内容

1. **chainUnitExcess() 追加**（`timeout-waste-judge.mjs`）
   - 個別 chain 要素の `secs` を `budgetSecs` + killGrace + tolerance と比較
   - 超過判定と超過秒数を返す

2. **ランタイム chain 超過ペナルティ**（`codex-do.mjs`）
   - cheap-first の fallback 連鎖で、予算超過した試行の超過秒を累積
   - 超過秒を `elapsedSecs` に追加し、後続 backend の予算を削る
   - 主経路 fallback 連鎖にも同じ仕組みを実装

3. **テスト追加**
   - chainUnitExcess の6種のテスト（予算内/超過/境界値/無効値/パラメータ変更/実測パターン）
   - chainBackendBudgetSecs に excessPenalty を加算した場合の動作確認

### 証拠
delegation-health の実測で timeout 超過 7件を確認:
- 主経路 2432秒/予算2400秒 → 22秒超過
- 主経路 2755秒/予算2700秒 → 45秒超過
- 主経路 2410秒/予算2400秒 → 10秒超過

### 動作
- 超過検出後、次backendの予算が excessPenalty 分だけ削られる
- 例: 900秒枠で1件目が 250秒(予算200秒) を 50秒超過 → 次backendの残り予算は 900-250-50 = 600秒
- probe_timeout（冷却中の短縮予算での timeout）は excess と数えない

### ラベル
automerge