---
name: feedback-push-all-before-asking-setup-run
description: 初期化関数（setupOnce 等）の実行を人に頼むのは全ファイルを push し終えてから。順序が逆だと「実行済みなのに設定が入っていない」沈黙 failure になる
metadata:
  node_type: memory
  type: feedback
  originSessionId: 24529d44-6d62-4b9d-afc5-285e34378157
  modified: 2026-10-01T12:36:54.001Z
---

**人に初期化関数を実行してもらう前に、必要なファイルを全部 push し終えておく。** push が後になると「実行済みなのに設定が入っていない」状態が生まれ、しかも多くの初期化コードは未設定値を例外にせず skip するので**エラーが1件も出ないまま機能だけ死ぬ**。

**Why**: 2026-09-06、[[project-minna-nenkin-alert]] で kim が `setupOnce()` を実行したのが 23:10 JST、webhook を入れた `Secrets.gs` を clasp push したのが **23:15 JST**。5分差で間に合わず `DISCORD_WEBHOOK_URL` が Script Property に入らないまま**1ヶ月弱**運用した。`postDiscord_` は未設定なら警告ログだけ出して return する設計だったため、Discord 通知だけが静かに死んでいた（2026-10-01 に `dumpState` で初めて発覚）。

**How to apply**:
1. 人に実行を頼むより先に `clasp push -f` 等を**完了させ**、サーバ側の内容を read-back して確認する
2. 初期化関数の**戻り値に検証結果を含める**: 設定したプロパティの有無、設置したトリガーの一覧（0件も明示）。「実行したのに入っていない」を実行直後に目視できるようにする
3. **人の再実行に依存しない逃げ道を最初から作る**。GAS ならコマンドキューのホワイトリスト（`_COMMANDS_()`）に `applySecrets` / `listTriggers` / `reinstallTriggers` 相当を入れておけば、設定漏れを Claude 側だけで直せる（[[feedback_handoff_must_be_one_click]] の①「まず Claude が自分で実行」に該当）
4. 秘密を扱う関数の戻り値は**長さと末尾数文字だけ**にする（URL 全文をログ・結果ファイル・コミットメッセージに出さない）

**検知のコツ**: 「設定したはずのものが効いているか」は、ログが無いことを根拠にしない。必ず現物を照会する（Script Properties なら `dumpState`、通知なら実送信して受信側から読み返す）。沈黙 failure は [[feedback_silent_failure_patterns]] と同型。
