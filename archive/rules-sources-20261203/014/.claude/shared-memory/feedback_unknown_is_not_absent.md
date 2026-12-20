---
name: feedback-unknown-is-not-absent
description: fail-open のガードは「判定できない」と「不在という積極的な証拠」を分けないと、抑止すべき場面でこそ効かない。テストは緑のまま機能だけ死ぬ
metadata: 
  node_type: memory
  type: feedback
  originSessionId: a55cee2f-46b0-42e6-9e4c-60b515d2de72
  modified: 2026-08-31T11:46:51.250Z
---

抑止・ガード系の機構を fail-open（判定できない時は通す）で作るとき、**「情報が無い」を一律 unknown に落とすと、
ガードが必要な場面でこそ発火しない**。「不在」は多くの場合 unknown ではなく**積極的な証拠**である。

2026-08-31 の実例（`/session-close` の未送信タブ抑止・PR #187 → #190 → #193 と3回直した）:

1. **#187**: 判定を「前回起動より後に transcript が増えたか」にした。→ transcript の bucket は
   **同じ cwd の全セッションが共有**しており、並行セッションが常時立っている環境では
   「誰かが何かを始めた」だけで抑止が解除される。実測: 20:28:53 の起動に対し 20:29:09 と 20:29:23 に
   無関係な jsonl が出現。**テスト 29/29 緑のまま機能だけ空振り**。
2. **#190**: 「注入した prompt から始まったセッションがあるか」に絞った。→ 今度は `readdir` の
   **`ENOENT` を「判定できない」として fail-open** していた。bucket 不在は
   「その cwd で一度もセッションが始まっていない」＝**未送信の積極的な証拠**。
   しかも新しい cwd では必ずここを通るので、抑止すべき場面でこそ効かない。**テスト 42/42 緑のまま**。
3. **#193**: `readdir` だけを個別の try で囲み、`ENOENT` は空配列（＝未送信）、それ以外
   （`EACCES` 等）は再 throw して fail-open。ここで初めて実行パスで抑止が発火した。

**Why:** fail-open は「壊れても止まらない」ための正しい設計だが、**unknown の範囲を広く取りすぎると
ガードが常時 open になる**。そして open は「エラーが出ない」ので、テストもログも何も言わない。

**How to apply:**
- ガードを書いたら、**判定材料が取れない各ケースを列挙して「これは unknown か、それとも証拠か」を1つずつ決める**。
  ファイル不在・ディレクトリ不在・0件・空文字は、たいてい unknown ではなく証拠。
- **ユニットテストでは絶対に出ない**。必ず**実データ・実 state に対して通しで1回踏む**。
  今回は3回とも「テストは緑、実行パスで発火しない」だった。fixture は自分が想定した世界しか再現しない。
- 発火する側／しない側の**両方**を実測する。「発火しなかった」を見たら、それが正しい判定なのか
  fail-open に落ちたのかを**必ず切り分ける**（今回は検出ブロックを実 state で再現して `dir exists = false` を掴んだ）。
- 新しいテストを足したら**条件を外して落ちることまで確認する**（異常注入）。落ちないテストは何も守っていない。
- 過剰抑止（false positive）と空振り（false negative）の**どちらが困るかを先に決める**。今回は
  「開くべきタブを永久に開かない」方が困るので、迷う所は fail-open のままにした。

関連: [[feedback_exit_zero_hides_nightly_batch_failure]]（終了コードで成功と起動を混同する同型）
[[feedback_vscode_uri_prompt_is_not_submitted]] [[feedback_distributed_tooling_silent_noop]]
[[feedback_test_under_real_runtime_conditions]]
