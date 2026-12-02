---
name: feedback_self_updating_launcher_clobbers_working_copy
description: 自分を上書きして最新化するランチャは、開発中の作業コピーを黙って上書きし、テストを実行中に差し替えて偽の結果を出す。自己更新は「運用の設置先」に限定し、テストは自己更新を止めて走らせる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b154bcb5-d35b-4cfe-bbc0-0057bca4c9e3
  modified: 2026-08-31T09:54:49.000Z
---

**「リポ内に新しい自分が居たら自分を上書きする」だけの条件で自己更新を実装してはいけない。**

**Why（2026-08-31 実測・orgiast-claude-rules `tools/nightly-bootstrap.ps1`）**:
条件が「自分がリポの外にある」だけだったため、次の2つが起きた。
1. **開発中の作業コピーが main 版で黙って上書きされた**。`ORGIAST_NIGHTLY_REPO` を検証用の別クローンへ向けて
   作業コピーのラッパを起動したところ、Codex が実装したばかりの `-Shell` パラメータが**跡形もなく消えた**
   （`git status` から M が消えて clean になっていた）。
2. **テストが偽の結果を返した**。テスト前半の実行で**テスト対象のファイル自身が main 版へ差し替わり**、
   後半のテストは「新機能の無い版」を検証して `'Desktop' !== 'Core'` で落ちた。
   Codex は「全件 pass」と報告していたが、こちらで走らせると落ちた
   （[[feedback_codex_tests_can_hide_broken_feature]]）。**落ちた理由は実装ではなく差し替え**だった。

**How to apply**:
1. 自己更新は **「運用の設置先に置かれた自分」だけ**に許す。パスが所定の設置先
   （例 `$HOME\.claude\tools\<name>.ps1`）と一致することを条件に入れる。「リポ外」は条件として緩すぎる。
2. **停止スイッチを必ず用意する**（例 `ORGIAST_NIGHTLY_NO_SELF_UPDATE=1`）。テストとCIはこれを立てて走らせる。
3. 条件を満たさない時は黙って素通りせず `skip:自己更新(運用の設置先でないため)` をログに残す
   （素通りは「効いているのか壊れているのか」を後から区別できない）。
4. **自己書き換えする対象のテストは、実行中にファイルが変わらない配置で走らせる**。
   でないとテスト結果が「どの版を検証したか」に依存し、pass も fail も証拠にならない。
5. 症状の見分け方: テストが「実装したはずの機能が無い」と言い、`git status` から自分の変更が消えていたら、
   並行セッションの掃除（[[feedback_concurrent_sessions_share_worktree]]）ではなく
   **自分が起動したツール自身の自己更新**を疑う。ログに自己更新の行が出ている。

なお、**リポ内のパスから起動している運用では発火しない**ので本番影響は無かった（起動元がリポ内＝自己更新の対象外）。
影響は開発中の作業コピーとテストだけ。切り分けて報告すること。

[[feedback_scheduled_tasks_must_not_run_from_dev_tree]] [[feedback_exit_zero_hides_nightly_batch_failure]]
