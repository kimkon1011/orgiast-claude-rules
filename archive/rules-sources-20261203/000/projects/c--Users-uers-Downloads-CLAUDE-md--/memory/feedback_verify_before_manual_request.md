---
name: feedback-verify-before-manual-request
description: user に手作業を頼む前に、その作業が本当に必要か必ず先回りで診断・確認する（全プロジェクト共通）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: e15415c2-f1d3-440f-9619-1cfa49a2a957
  modified: 2026-08-27T08:08:53.931Z
---

user に **手作業（トグル/設定変更/ボタン押下/ファイル添付など）を依頼する前**に、必ず先回りで「その作業が本当に必要か」を診断する。**推測で依頼してはいけない**。

**Why:** user の本業時間を侵食する最大の罪は **「実は不要だった作業」を頼むこと**。本件の発端は `clasp run` のエラー `Script function not found. Please make sure script is deployed as API executable.` を見て「Apps Script API トグルが OFF だろう」と推測で依頼 → user が確認したら **元からON** だった、というケース。エラーの真因は OAuth スコープ不足だったのに、表層メッセージで判断して user の時間を奪った。トグルが ON か OFF かは本来 user に聞かなくても、別経路（`clasp run` を試して別エラーに変わるか / 設定ページを Drive MCP で読む / Cloud Console API で確認）で診断可能だった。

**How to apply:**

依頼を出す前に必ず以下のチェックリストを通る:

1. **エラーメッセージを表層で解釈しない**。同じ文言が複数原因で出るときは、公式ドキュメント / 過去Issue / 実コードで挙動を確認する
2. **プログラム的に確認できる経路を全部試す**:
   - CLI で状態を取れるか（`gh status`, `clasp list-deployments`, `vercel ls`, `npm config get` 等）
   - API / MCP で読めるか（Drive MCP, Sheets MCP, GitHub MCP 等）
   - ローカル設定ファイルから判別できるか
3. **仮説が複数あるなら、user に頼まなくて済む方を先に検証**する。3つ仮説があって、うち1つだけが user 作業を要するなら、残り2つを潰してからにする
4. **手作業が本当に必要と判明したら、その根拠も併記して依頼**する（「`clasp run` を試したらこのエラー、ログから OAuth スコープが原因と判明、Webアプリ化以外の経路がないので…」）

**やってはいけない:**

- 「エラー出た → user 設定が怪しい → user に作業依頼」を 1 行思考でやる
- 「念のため確認してください」型の予防的依頼（無駄）
- 1 回確認したらわかる項目を「user が知っているはずだから聞こう」で済ませる

## 再発例（2026-08-27・「その手順は今いる環境では実行不能」パターン）
`claude.exe` の起動時警告「this workspace has not been trusted → 信頼ダイアログを承認するか `hasTrustDialogAccepted: true` にせよ」を読んで、
**警告文の指示をそのまま kim への手順に書き写した**（VSCode でフォルダを開いて信頼ダイアログを承認）。
kim 指摘: **「そもそも今やり取りしているのがその VSCode なので、開いても何も起きない」**。
- 誤り①: **VSCode のワークスペース信頼と Claude Code の `hasTrustDialogAccepted` は別物**。拡張で作業している限りそのダイアログは構造上出ない＝**実行不能な手順**を渡した
- 誤り②（本質）: **「その承認が何を通すのか」を先に見ていなかった**。無視されていた `permissions.allow` は1件だけで、
  中身は過去セッションのスクラッチパッド絶対パス（実体は既に消滅）＝**二度とマッチしない死んだエントリ**。
  該当行を消すだけで警告は消え、**権限は1つも付与せず kim の手作業もゼロ**で終わった
→ 追加のチェック項目: **エラー/警告が「こうせよ」と書いていても、それを手順に写す前に「そもそもそれは何を許可する操作か／今の環境で実行可能か」を確認する。**
ツールの指示文は user への依頼文ではない。承認を求める前に**承認対象の中身を1件ずつ読む**（読んだ結果「不要」になることが実際にある）。
関連: [[feedback_scheduled_jobs_need_pinned_checkout]]（同じセッションで見つけた、警告の表層ではなく実行経路を疑う型）

**全プロジェクト共通**: 2026-05-25 user 指示で恒久ルール化。[[project-orgiast-onboarding-guide]] にも反映。関連: [[feedback-action-url-always]] [[feedback-automate-everything-possible]] [[feedback-gas-claude-execution]]

## 索引の要約
- **警告文の「こうせよ」を手順に写す前に**、承認対象の中身と今の環境を見る
