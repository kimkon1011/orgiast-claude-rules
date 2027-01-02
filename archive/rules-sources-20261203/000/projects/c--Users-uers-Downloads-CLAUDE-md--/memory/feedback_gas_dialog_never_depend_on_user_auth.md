---
name: feedback-gas-dialog-never-depend-on-user-auth
description: bound script のダイアログ内 google.script.run は報告者本人の承認に依存して「承認が必要です」で全滅する。文脈はテンプレート埋め込み、送信は kim 権限の Web アプリへフォールバックさせる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 7e5d7b50-b7a5-4809-8917-a4ff493ab9e8
  modified: 2026-09-10T07:23:07.669Z
---

# GAS bound ダイアログの機能を `google.script.run` の成功に依存させない（2026-09-10 実害）

社員（白川さん）が master「正式：reブースタスク進捗管理表」の 🐛 不具合・要望ダイアログで送信 →
「その操作を実行するには承認が必要です」。同じダイアログで「対象案件」欄も `(取得できませんでした)`
＝ 起動時の `Feedback_getContext()` も同じ理由で落ちていた。ダイアログ自体は開く（メニュー実行は通る）。
本番コードはローカルと一致、manifest scope は 2 か月変更なし。**コードのバグではなく構造の問題**。

**Why**: bound script のダイアログ iframe から呼ぶ `google.script.run` は「ダイアログを開いた人の承認」で走るとは限らない。
Chrome に個人 Gmail と orgiast.jp を同時ログインしていると既定アカウント側で走り、承認が無いので全部落ちる（メニューを押した本人の承認は通っているのに）。
社員の多くがこの状態（CLAUDE.md の `/a/orgiast.jp/` ルールと同じ根）。
そして報告者にしか再現できず、開発側（kim アカウント）では絶対に再現しない。

**How to apply**:
- ダイアログが必要とする文脈（シート名・URL・報告者メール）は **`showXxxDialog()` の中（＝承認済みのメニュー実行）で取り、`HtmlService.createTemplateFromFile` の `<?= json ?>` を data 属性に埋め込む**。起動後に `google.script.run` で取りに行かない。
- 送信は `google.script.run` を一次、**`withFailureHandler` に入ったら kim 権限の Web アプリ（USER_DEPLOYING / ANYONE_ANONYMOUS）へ `fetch(POST)`**。
  Content-Type ヘッダを付けない（text/plain のまま。付けると preflight で死ぬ）。GAS Web アプリは 302 に `Access-Control-Allow-Origin: <Origin>` を返す（実測）。
- 成功ハンドラで falsy / `ok:false` を受けた時はフォールバックしない（サーバは動いた＝記録済みの可能性）。両経路が I 列 `受付ID` に同じ submitId を書き、Web アプリ側で dedup。
- 送信元に `/ webapp` を付けて、フォールバック発火数を後から数えられるようにしておく。
- 検証は Playwright で **example.com 等の外部オリジンから fetch** すれば CORS 込みで Layer2 になる（ログイン不要）。
  今回: 行 9 に記録・画像保存・通知 `notified:true`・同 submitId 再送で `dedup:true` を実測。
- 実体: booth `src/FeedbackApi.js` `FeedbackApi_submitFromDialog`（deployment `AKfycbw029LM…` @41）、
  bound `Code.js` `FEEDBACK_SUBMIT_WEBAPP_URL` / `FeedbackDialog.html` `submitViaWebApp`。
  他の bound ダイアログ（`UploadPdf.html` 預かり素材アップロード、`NewCaseForm`）も同じ構造なので、同症状が出たら同じ型で直す。

関連: [[feedback_gas_script_run_cannot_return_date]] [[feedback-bug-form-requires-discord-notify]] [[project_booth_app_feedback_and_learning_loop]]
