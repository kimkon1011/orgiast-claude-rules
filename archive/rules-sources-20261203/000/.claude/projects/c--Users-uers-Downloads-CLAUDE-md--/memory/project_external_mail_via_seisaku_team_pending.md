---
name: project-external-mail-via-seisaku-team-pending
description: 2026-10-28 kim依頼「Claude Code から外部へのメール送信は全て seisaku-team@orgiast.jp の Gmail」を全PC全アカウント全プロジェクトの汎用ルール化。週次リミットのリセット後の夜間に着手
metadata:
  node_type: memory
  type: project
  originSessionId: 8b5a10fd-0d37-4b52-a9a4-82f974544434
  modified: 2026-10-28T02:03:01.168Z
---

2026-10-28 kim 依頼、**週次リミットのリセット後の夜間に着手**（kim 指示。当日は7日枠 91%）。

ルール本文: Claude Code から**外部の人へ送るメールは、下書きも送信も全て seisaku-team@orgiast.jp の Gmail** を使う（kim@ や MCP の Gmail 送信=kim@ 名義は使わない）。既存の「下書きは seisaku-team@」([[feedback_mail_drafts_seisaku_team_and_presend_dup_check]]) を**送信まで**広げる。

夜間の作業:
1. orgiast-claude-rules 正本（ONBOARDING.md §1.1 の「下書き: seisaku-team@」行）を「外部メールは下書き・送信とも seisaku-team@ の Gmail」に改訂 → 圧縮版 CLAUDE.md にも反映。
2. 送信経路の確認: [[reference_seisaku_team_gmail_draft_route]] の tools/gmail-draft.mjs(DWD) に送信モードがあるか。無ければ Codex に追加させる（DWD で seisaku-team@ として send）。
3. 機械化: PreToolUse hook で `mcp__claude_ai_Gmail__send_message` / `reply` / `forward` / `create_draft` の外部宛（@orgiast.jp 以外）をブロックし、seisaku-team@ 経路へ誘導。
4. 配布は setup --converge 経由（組織指示）。fleet-mail で他PCへ取込確認。
5. 完了したら feedback memory に昇格し、このファイルを消す。

**Why:** 外部とのやり取りを制作チーム窓口に一本化し、送信履歴の重複照会を seisaku-team@ だけで済ませるため。
**How to apply:** 夜間に着手するときはこのメモから始める。
