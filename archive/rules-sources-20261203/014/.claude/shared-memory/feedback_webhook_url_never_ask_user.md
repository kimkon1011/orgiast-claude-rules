---
name: feedback_webhook_url_never_ask_user
description: Discord の webhook URL は user にコピーさせない。台帳にはURLを置かず、CLI がローカルから解決する（2026-08-31 kim 指示）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b24fd901-3c41-4844-bf93-0725ccd74f39
  modified: 2026-08-31T03:50:38.590Z
---

webhook URL が要るときは **user に「Discord で作ってURLを貼って」と依頼しない**:

```
node ~/orgiast-claude-rules/tools/discord-webhook.mjs "<webhook名 or チャンネル名>"
```
そのPCの `~/.claude/discord-webhooks.json` と `~/.claude/*.env` から URL を解決して stdout に返す。`--json` は URL を含めない。無ければ台帳の `Webhook` タブが「どのPCのどのファイルにあるか」を返す。

**台帳に webhook URL 本体を書いてはならない。** クラウド台帳は **orgiast.jp ドメイン全員が編集可**（実測 2026-08-31）で、webhook URL は持っているだけで任意チャンネルに投稿できる鍵。台帳に載せるのは 名前 / 対象チャンネル / 状態 / 用途 / 保管場所 だけ（[[project_cloud_ledger_discord_tab]]）。

**Why:** kim 指示「ウェブフックもクラウド台帳に入れられるかな。いちいちコピーしろって手間がかかるから」。nishi@orgiast.jp の Claude が「Discord で3クリックして webhook を作ってURLを貼って」と kim に依頼していた（[[feedback_minimize_user_work_absolute]] 違反）。

**How to apply:** 新規 webhook が必要なら `--create <チャンネルID>`。ただし Bot `ClaudeInboxBridge` の権限は実測 68608（View Channel / Send Messages / Read History のみ）で **MANAGE_WEBHOOKS が無く 403**。この権限付与だけは Discord の仕様上 Bot 自身では不可能（自分が持たない権限は付与できない）＝ kim の1回きりのUI操作が唯一の経路。付与後は作成・ローカル登録・台帳反映まで全自動。
