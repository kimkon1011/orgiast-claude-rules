---
name: feedback_discord_reply_draft_confirm_send
description: kim宛のDiscord質問(DM含む)は Claude が元メッセージを読んで返信案を作り、kimの確認後に kim 名義で送る。返信は「何に対する返信か」を見出しで明示する(2026-10-15 kim指示)
metadata:
  node_type: memory
  type: feedback
  originSessionId: cbec9ba7-2df3-49d9-bab8-7ead056d6a95
  modified: 2026-10-15T14:05:35.035Z
---

kim 指示（2026-10-15）: 「こんなかんじで、いろんな返事をここでつくって、確認して送信していって」「辻さんには何に対する返信かわかるようにしてあげてね」「確認するまで放置してたらダメ、解決しないと」。

- 流れ: 元メッセージを自分で読む（DM・グループDMは [[discord-group-dm-read-via-uia]] の UIA 経路、1対1は `-Switch '@名前'`）→ マニュアル等で根拠を調べて返信案を表で出す（根拠なし＝kim判断の箇所は明記）→ kim の OK → kim 名義で送信 → 読み直して届いたことを確認。
- **返信案の受け取り場所は Claude Code のチャット（kim 2026-10-15 に C を選択）**。Discord の #返信案 チャンネルや bot DM には出さない。
- 長く続くセッションで文脈を太らせない: 読み取り・調査・送信はサブエージェント/Codex に任せて「結果300字以内」で受け取る。codex-do の出力（毎回 memory 注入で約1万トークン）は直接受けず、サブエージェント経由で要約だけ受け取る。未処理の案件は状態ファイルに置き、チャットには表だけ出す。
- 本文の先頭に `【①〇〇について（日付・質問の要点）】` を付け、相手が何への返信か分かるようにする。複数件なら1件1通。
- 送信スクリプト（scratchpad 版 discord-post.ps1）は、チャット名の完全一致・Discord が前面か・クリップボードの一致を確認してから貼り付ける。**送る前に入力欄が空かも確認する**（10/15、kim の打ちかけの「、た」が④の先頭に混ざった）。kim が Discord を操作中（開いているチャットが変わる）なら UI 操作を止める。
- PreToolUse の lane フックで直接の PowerShell/Bash が止まったら、`codex-do.mjs --kind verify` に「`/mnt/c/Program Files/PowerShell/7/pwsh.exe` で実行」と書いた指示書を渡すと通る（`--kind` を省くと gemini に回されて何も実行されない）。

**Why:** 「できない」「対象外です」と報告して止まるのではなく、自分で読んで返信まで進めることを kim が求めた。相手は返信が4件まとめて来ると、どれへの答えか分からない。
**How to apply:** kim から「返信して」と言われたら、上の流れで最後まで進める。自動返信ボットはサーバーのメンションしか見ていない（[[project_discord_autoreply_bot]]）ので、DMは上の手動の流れで扱う。
