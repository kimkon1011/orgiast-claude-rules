---
name: project-secretary-app-state
description: 秘書アプリ (secretary-ask / secretary-meal / secretary-schedule) v1 の状態とブロッカー。Discord 経由のアンケート回収・会食先リストアップ・カレンダー空き抽出を扱う。
metadata: 
  node_type: memory
  type: project
  originSessionId: 3ae7128b-b515-40a6-8ef0-a8ff036aa7cf
---

# 秘書アプリ v1 状態 (2026-05-30 時点)

## できているもの
- 3 スキル設置済み (`~/.claude/skills/secretary-ask|meal|schedule/SKILL.md`)
- Drive [秘書アプリ親フォルダ](https://drive.google.com/a/orgiast.jp/drive/folders/16S-NY7OroakvUWs2Gt33hAHHYK7aQwF3) 内に 3 Sheet:
  - メンバーマスタ `17lTPhxlVlbc5KYCa34tdeuv3N4OXon1k7rA-lWc-SmQ`
  - 会食履歴 `1Kul2fb46SYUBrs49rZ9CbWYpgu0EpWXEOFQWaafRbH8`
  - 進行中アンケート `1Pmh0ur4p9lza95u78hcB41795eMYe_TTJK78A29zaUc`
- Discord bot `ClaudeInboxBridge` (ID `1508433902518141008`) は orgiast guild にいる
- claude-code 通知ch `1508437329247862794` + webhook 設定済み
- 責任者グループ ch `1427460546030207087` (kim が回答収集を流したいチャンネル)
- `~/.claude/secretary-state/polls.json` = 空配列 (まだ 1 件も実走してない)
- ローカル credential ファイル: `orgiast-discord-bot-token.txt`, `orgiast-discord-user-id.txt` etc

## 2026-05-30 追加: GAS Command Queue 雛形
`C:\Users\uers\Downloads\秘書アプリ\` に配置済み:
- `gas/Code.gs` — `setupCommandQueue` + `processCommandQueue` + 7 ハンドラ
- `gas/appsscript.json` — oauthScopes (spreadsheets/drive/script.scriptapp)
- `command-protocol.md` — Claude 側からの送信プロトコル
- `skill-patches.md` — GAS デプロイ後に 3 SKILL.md に当てる差分
- `README.md` — 全体図と setup 手順

**Why**: CLAUDE.md グローバルルール「全 GAS プロジェクトはコマンドキュー方式」未適用だった。「kim 手動 append」依存を解消するため雛形を先に作った。

## 2026-05-31 更新: self-bootstrap 化 + kim 手順シート
モバイル中継だと Claude 側 Drive MCP の権限プロンプトに kim が応答できない問題を解消するため、`Code.gs` を **GAS 自身がフォルダを作る** 方式に変更。
- `CMD_FOLDER_ID` 定数 → 削除。代わりに `PropertiesService.getScriptProperties()` の `CMD_FOLDER_ID` キーに保存
- `setupCommandQueue` がフォルダを `DriveApp.createFolder` で作成 → Script Properties に書き込み → 戻り値 JSON で `folder_id` / `folder_url` を返す
- kim 作業: ① `cd gas && clasp create --type sheets --title "秘書アプリ-CommandQueue" --parentId {MEMBERS_SHEET_ID} && clasp push -f` ② `clasp open` → ▶ `setupCommandQueue` ③ ログに出た `folder_id` を Claude チャットに貼る — の 3 ステップだけ
- 詳細手順: `C:\Users\uers\Downloads\秘書アプリ\KIM-DEPLOY.md`

**Why**: kim が PC を離れている (モバイル経由 /loop 経由 etc.) でも作業が止まらないようにする。Claude 側 Drive MCP の `search_files` / `create_file` に kim の都度承認が要らない経路を恒久化。

**How to apply**: 次回 kim から「秘書アプリ進める」と来たら、`KIM-DEPLOY.md` のステップを読みやすく要約して提示 → kim が ▶ → 返ってきた folder_id を `~/.claude/secretary-state/cmd-folder-id.txt` (1 行) と `setup-done.flag` に書く → skill-patches.md の差分を 3 SKILL.md に適用。

## ブロッカー (kim 側に依頼必要)
1. ~~**bot を責任者グループ ch に招待**~~ — ✅ 2026-05-30 解消。`1427460546030207087` で `ClaudeInboxBridge` に View / Send / Add Reactions / Read History を付与済み
2. **メンバーマスタ D 列に user_id 入力** — 古川/西/原/渡邉/竹市/kim の 6 行
3. **(GAS Queue デプロイ後)** kim が GAS エディタで `setupCommandQueue` を 1 回 ▶ 実行

## v1 妥協点
- Buttons / Modals (Discord interactions endpoint) ではなく **絵文字リアクション + 返信** で代用 (Vercel 不要にするため)。v2 で Vercel に乗せて Buttons 化する案あり
- Sheet 書き戻しは **デプロイ前はローカル JSON フォールバック / デプロイ後は GAS コマンドキュー**

## 関連
- secretary-app セッション: `f2c5599f-869c-4124-9d2a-eee5bb34ef7e` (claude-mobile)
- 関連メモリ: [[claude-mobile-architecture]] (未作成), [[orgiast-discord-bot-bridge]] (未作成)
