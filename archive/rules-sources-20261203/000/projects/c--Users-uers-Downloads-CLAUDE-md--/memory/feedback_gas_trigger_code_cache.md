---
name: feedback-gas-trigger-code-cache
description: GAS の clasp push 後、time-based トリガーは古いコードで動き続けることがある。Web App の ?cmd=setup を再踏みしてトリガー再作成で確実に新コードへ
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 5a9c81b8-9ef8-4f05-b687-8a6c0715b11a
---

clasp push でリモートの Code.gs を更新しても、既に動いている time-based トリガー (everyMinutes(1) など) は**古いコードのスナップショットで実行され続ける**ことがある。clasp clone で確認するとリモートには新コードが入っているのに、トリガー結果は古い挙動を返す現象。

**Why:** 2026-05-26、event-shop-rental プロジェクトで markRentalCandidatesBulk を追加して push 完了 → clasp clone で確認すると確かに新コードがリモートにある → なのにトリガーは「unknown_command:markRentalCandidatesBulk」を返し続けた（push から 20分以上経過しても）。エラーメッセージのフォーマット（"Error:" プレフィックスの有無）で、トリガーが古い processCommandQueue 実装で動いていることが確定できた。

**How to apply:**
- コマンドキュー方式 ([[feedback-gas-command-queue]]) で動かしている GAS で、push 後にコマンドの認識が古くなったら、まず Web App の `?cmd=setup` URL をユーザーに再踏みしてもらう。これで setupCommandQueue → 既存トリガー全削除 → 新コードで新規トリガー作成 となり、解決する
- Web App デプロイ自体も古いコードなら、`clasp deploy --deploymentId <既存ID> --description "..."` で同じ URL を最新版に更新（新規 deploymentId にすると URL が変わって面倒）
- トリガー再作成のコストを最小化するため、setupCommandQueue を idempotent（複数回実行しても安全）に保つ
- 診断順序: clasp clone → リモート確認 → 別ければトリガー再作成 → 解決
- 「キャッシュ TTL が短いから数分待てば直る」は通用しなかった。明示的にトリガー作り直すのが確実
- 似た予防策: COMMANDS マップ方式より switch 文方式の方が hoisting 副作用が少なく、push 後のロードが確実
