---
name: feedback-delegated-change-needs-live-run-before-done
description: Codex 委譲・PR マージした変更も、本番の配置から実行し外部反映は読み戻すまで完了報告しない。verify-before-done ゲートは 2026-10-23 に委譲・マージも検出するよう強化済み
metadata:
  node_type: memory
  type: feedback
  originSessionId: 5b93faa0-b8b5-44b5-bba7-84ce41081717
  modified: 2026-10-23T06:48:18.004Z
---

Codex に実装させた変更や PR マージした変更も、完了報告の前に、変更したツールを本番の配置場所（~/.claude/nightly-repo/tools/ など）から実際に起動し、送信・通知・外部反映は本物の送信先へ送って API で読み戻すところまで確認する。偽の送信関数を差し替えた確認、単体テスト、`[TESTED]` の自己申告だけでは完了にしない。

**Why:** 2026-10-23、失敗通知の修正（PR #1017/#1018）を「直しました」と報告したが、実地の確認は偽の送信関数でのテストだけだった。kim に「実際にテストして」「テストはされてたかな」と言われてから実施した。原因は次の3つ。(1) Stop ゲートの verify-before-done-detector が監督の Edit/Write しか見ておらず、Codex 委譲や PR マージを変更として扱わなかった。さらに tools/ と .claude/ が検査の対象外だった。(2) Bash で `node` を1回実行すればテスト済みとみなしていた。(3) 外部反映の読み戻しを求めていなかった。PR #1025 で直し、setup --converge で全PC・全アカウントに配布した。実際の会話記録を流し直して、最初の報告が止められ、実地テスト後の報告が通ることを確認済み。

同じ日、codex-do 経由の実装依頼が3回続けて makeloop プラグインに乗っ取られ、計画書だけを作って止まった。PR #1026 で codex-do から makeloop を無効にした。`-c plugins."makeloop@makeloop".enabled=false` は効かず（キーがドットで区切られるため）、`-c 'plugins={"makeloop@makeloop"={enabled=false}}'` で効いた。実機の確認で `MAKELOOP=yes` → `no` を確かめている。

ゲートはコマンドの文字列からツールのパスを読む。scratchpad の中で `path.join(...)` でパスを組み立てて起動すると「未実行」と判定されるので、検証のときは `node ~/.claude/nightly-repo/tools/<ツール>.mjs < 入力ファイル` のようにパスを直接書いて起動する（PR #1029 でリポ相対パスの照合とテスト結果行の誤検知は解消済み）。

**How to apply:** 完了報告の前に「変更したファイルごとに本番配置から実行したか」「外部反映を読み戻したか」を確かめる。ゲートに止められたら、`[NO-TEST-OK]` で回避せず、実際に実行する。引数を変えたら、引数の形を確かめる単体テストではなく、実機で効果が出たかを確かめる（今回、単体テストは通っていたのに makeloop は無効になっていなかった）。関連: [[feedback-failure-notice-must-carry-fix]] [[feedback_green_tests_are_not_real_data_verification]]
