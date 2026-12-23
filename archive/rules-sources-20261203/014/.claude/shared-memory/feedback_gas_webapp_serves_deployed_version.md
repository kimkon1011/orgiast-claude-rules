---
name: feedback_gas_webapp_serves_deployed_version
description: GAS WebApp の /exec は「デプロイされた版」を配信する。clasp push だけでは反映されず、新しく足した action だけが unknown_kind で落ちる。curl は -X POST と -L を併用すると本文が落ちる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 8d536c0d-1feb-406a-8453-53cf102972c4
  modified: 2026-09-03T05:35:34.347Z
---

Apps Script の WebApp を叩く自動化で、2026-09-03 に**同じ日に2回**踏んだ罠。

## 1. `/exec` は HEAD ではなく「デプロイ版」を配信する

`clasp push -f` でコードを送っても、`/exec` の挙動は**デプロイ時に固定された版のまま**。
症状が厄介で、**古い action は動き、新しく足した action だけが `unknown_kind`（や 400/500）で落ちる**。
コードを `git show origin/main:...` で読むと確かに新 action の dispatch があるので、
「コードはあるのに動かない」と原因を取り違えやすい。

**確認**: `clasp deployments` を見ると `AKfycb… @1 - task-sheet webapp v1` のように**版番号が出る**。
`@1` のまま新機能を足していたらこれが原因。

**直し方（URL を変えないこと）**:
```
clasp push -f
clasp deploy --deploymentId <既存のdeploymentId> --description "…v2"
```
`clasp deploy` を**引数なしで打つと新しい URL が発行される**。既存 URL は env や他PCに配ってあるので、
必ず `--deploymentId` で**同じデプロイを上書き**する（`配布物は貼り替え不要` の原則）。

## 2. `curl -X POST` と `-L` を併用すると本文が落ちる

Apps Script は `POST /exec` → 302 → `script.googleusercontent.com` へという流れなので、
リダイレクト追従が必須。ところが:

- `curl -L -X POST -d …` → **411 Length Required**（`-X` がリダイレクト先にも POST を強制し、本文が付かない）
- `curl -L --post301 --post302 --post303 …` → **HTML ページが返る**（同じ理由）
- `curl -L -H 'Content-Type: application/json' --data-binary @file …`（**`-X POST` を書かない**）→ **成功**

`-d`/`--data-binary` を渡せば curl は自動で POST にし、302 では正しく GET に切り替える。
`-X POST` は書かないのが正解。

**Why:** どちらも「認証・トークン・権限の問題」に見えるので、実際にはデプロイ版ずれと curl の
引数の問題なのに、OAuth や token を疑って時間を溶かす。GET は通るのに POST だけ落ちる／
一部の action だけ落ちる、という**部分的な失敗が切り分けの手がかり**。

**How to apply:**
- WebApp を足したら **必ず全 action を1つずつ叩いて verify する**（`ping` だけ通って満足しない）。
  新 action だけ落ちたら真っ先に `clasp deployments` の版番号を見る。
- `clasp run` は別条件（スクリプトを標準 GCP プロジェクトに紐付け + 自前 OAuth クライアント）が必要で、
  同意済みでも `Unable to run script function. Please make sure you have permission…` で落ちる。
  **関数を叩きたいだけなら CommandQueue（Drive フォルダに `cmd_*.json` を置く）を使う**方が確実。
- 秘匿値を Drive 経由で GAS に渡すときは、**Drive for desktop のローカルミラー**（このPCでは `H:\マイドライブ`）に
  ファイルを書けば、MCP を通さないので**トークンが会話ログに出ない**。
- 関連: [[feedback_health_signal_is_self_report_not_exit_code]]（exit 0 / ok を信じずに実物を読む）
  [[reference-clasp-create-overwrites-manifest]]

## 3. デプロイ切替は**即時でも原子的でもない**。切替の狭間で新旧が混ざる

同じ日にもう1段深い実害が出た。`clasp deploy --deploymentId <既存>` で @1 → @2 に上げた**直後**、
同じバッチの中で `upsertJob` と `claimTask` は新版で成功したのに `doneTask` だけ
`unknown_kind`（＝旧版の応答）を返した。数分後に同じ payload で再実行したら成功した。
つまり**リクエストごとに新旧どちらの版に当たるかが揺れる**。

さらに悪いのは、この揺れが**データを壊した**こと。旧版 @1 の `upsertTask` は旧レイアウト
（row1=ヘッダー）で書き戻し、新版 @2 の `claimTask` が「row1 がヘッダー」を検知して
移行処理（`insertRowBefore(1)`）を走らせ、既に row2 にあった正しいヘッダーを row3 へ押し出して
**ヘッダー行を二重化した**。「コードのバグ」に見えたが、真因は**版の混在**だった。

**How to apply（追加）:**
- **デプロイ更新の直後に本番データを触る検証をしない。** 数分置いてから、
  まず読み取り系（`ping` / `list`）で新版が返ることを確認し、その後で書き込み系を試す。
- 切替直後に一部の action だけ失敗しても、**すぐコードのバグと断定しない**。
  同じ payload を数分後に再実行して切り分ける（今回それで「不具合ではなかった」と判明した）。
- **移行ロジックは「移行先が既に正しいか」を必ず確認してから動かす。**
  「row1 が旧形式なら無条件で1行挿入」のような実装は、新旧が混ざった瞬間にデータを壊す。
  冪等性は「同じ関数を2回呼んでも安全」だけでなく「**新旧の版が同時に動いても安全**」まで必要。
