# 見張りジョブの標準形

1. 作戦ボードや台帳の参照には、手元の写しを使う。作戦ボードの4タブは共通の更新ジョブで取得する。各見張りは必要なタブだけを読み、古い・読めない・写しがない場合も監視本体を実行する。
2. 本体の実行後に毎回 `ran` を記録する。実行できなかった回は `skipped` と理由を残す。別の定期ジョブで監査する。
3. 参照できないときに止めてよいのは社外送信・支払い・削除・権限変更だけ。これらの判断には最新の情報を確認する。
4. 新しいジョブ本文は登録前に lint に通し、検出事項を直す。

```sh
# 共通の更新ジョブ。強制再取得は refresh --force
node tools/board-cache.mjs refresh
node tools/board-cache.mjs status

# 各見張りの参照と、本体実行後の記録
node tools/board-cache.mjs get --tab 必読 --json
node tools/watch-core-heartbeat.mjs record --pc 018 --job hourly-watch --interval-min 60 --core ran

# 本体を実行できなかった回だけ ran の代わりに記録
node tools/watch-core-heartbeat.mjs record --pc 018 --job hourly-watch --interval-min 60 --core skipped --reason "監視対象に接続できず"

# 独立した監査と登録前の検査
node tools/watch-core-heartbeat.mjs audit --json
node tools/watch-precondition-lint.mjs --file prompts/hourly-watch.md
```

既定の保存先は `%USERPROFILE%/gb-reports/` 配下の `board-cache` と `watch-heartbeat`。それぞれ `BOARD_CACHE_DIR` と `WATCH_HEARTBEAT_DIR` で変更できる。
`get --json` は状態行の次に JSON を出す。取得から24時間超は `stale=true`、写しなしは `MISSING`。更新失敗でも前回の写しを使い、4回連続失敗で `status` が終了コード2を返す。

監査は本体停止（周期の2倍超）、連続スキップ（2回以上）、記録停止（周期の3倍超）を `ALERTS.md` に書く。
`audit --notify-order` は心拍フォルダの親にある `order-<PC>.md` に追記する。同じPC・ジョブの未解決通知は24時間に1回まで。監査と lint は検出時に終了コード2を返す。
