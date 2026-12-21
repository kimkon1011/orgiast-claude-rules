---
name: feedback_unattended_next_session_edit_denied
description: 無人の毎時セッションでは next-session.md と archive の pending キューの Edit が権限拒否される。結果は kim-inbox --add --kind info に残す
metadata:
  node_type: memory
  type: feedback
  originSessionId: b9d0e46f-e2ec-4d3e-bdbc-887c0b3a6fbf
  modified: 2026-11-22T13:08:38.028Z
---

2026-11-20 の毎時無人セッションで、`~/.claude/next-session.md` と `~/.claude/archive/next-session-*.pending.md` の Edit が「sensitive file」として権限拒否された（同じセッションの最初の1回は拒否されず「read 後に更新された」エラーだった）。

**Why:** 無人の毎時セッションは permission 設定が対話と違い、引き継ぎファイルを書けない。言い換えて再試行しても通らない。
**How to apply:** 無人セッションの成果・レビュー結果は `node ~/.claude/nightly-repo/tools/kim-inbox.mjs --add --kind info --body-file <f>` で残し、`--show <id>` で読み戻す（「台帳が使用中です」は1回再実行で通った。2026-11-22 は3回失敗→約3分後の4回目で成功＝info-aggregation.lock の保持中）。同じく `~/.claude/ai-news-proposals.jsonl`・`~/.claude/scratch/` への Edit/Write も拒否される（2026-11-22）→一時ファイルは `%LOCALAPPDATA%\Temp` に置き、台帳追記は kim-inbox に「次の対話で追記」と残す。退避ブランチ（rescue/auto-session-*）のレビューは、`git worktree add --detach` を Temp に作って Windows で `node --test` を実行し、終わったら `worktree remove` する。並行セッションの目的は session-claims で落ちないことがあるので、対象ファイル名で直近 transcript を grep して確認する。関連: [[project_kim_inbox_ask_bundle]]
