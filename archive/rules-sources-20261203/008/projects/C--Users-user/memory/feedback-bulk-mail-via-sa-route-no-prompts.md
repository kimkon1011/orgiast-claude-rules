---
name: feedback-bulk-mail-via-sa-route-no-prompts
description: 社外へメールを複数送るときは claude.ai Gmail コネクタではなく tools/gmail-draft.mjs（DWD SA）で送り、kim に確認ボタンを押させない
metadata:
  node_type: memory
  type: feedback
  originSessionId: ca82a290-320e-41ed-ac51-d7b019abd260
  modified: 2026-11-05T06:44:17.896Z
---

社外へメールを送るとき（特に複数件）は `node tools/gmail-draft.mjs --to … --subject … --body-file … --json` で下書きを作り、`--send <draftId> --json` で送る（seisaku-team@ を DWD でなりすまし。2026-11-05 時点で readonly/compose/send の3スコープとも OK）。claude.ai の Gmail コネクタ（mcp__claude_ai_Gmail__send_message）は使わない。

**Why:** 2026-11-05 ボートレース尼崎の出店打診で、コネクタ経由の送信が1通ごとに確認（YES）を求め、kim から「いちいちYESおさなくてもいいようにして」「ユーザーの手間がかからないように。Claude code の効率よりも優先」と2回指示された。settings.json の permissions.allow にコネクタを追加しても止まらなかった。SA 経由は Bash 実行なので確認が出ない。コネクタは本文中の URL も書き換える。

**How to apply:** 新規の初回打診はスレッドが無いため、--send が consistency_block（電話番号・年号を金額と誤検知）で止まる。承認済み文面と同一なら `--ack-consistency "<理由>"` を付けて送り、その理由を完了報告に書く。本文に URL を入れない。関連: [[feedback-permission-rules-claude-adds]] [[project-amagasaki-boatrace-case-008]]

## 索引の要約
- gmail-draft.mjs で送り kim に YES を押させない。コネクタは毎回確認が出る（2026-11-05）
