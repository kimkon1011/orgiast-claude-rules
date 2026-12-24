---
name: project_nightly_fleet_busy_xai403
description: 夜間バッチ discord-channels/x-ai-tips/feedback-zero-sweep 慢性失敗の原因確定（2026-11-20）と未実装の修正の所在
metadata:
  node_type: memory
  type: project
  originSessionId: 8f0ecab5-f8c9-450a-a019-71ead6ff4460
  modified: 2026-11-25T06:39:29.650Z
---

2026-11-25 追記（セッション 1717b038）: discord-channels は解決済み。main の discord-channel-ledger.mjs が postFleetSheet を使うようになり、11/23・24 は ok、11/22・25 は busy_exhausted の警告でエラーにならない。spooled 判定は PR#2652 で解決済み。feedback-zero-sweep に残っている exit1 は aujust の「原票の完了更新待ち」を unknown に数えている分だけで、11/25 にセッション 45d621cc が修正を進めている。旧作業ツリー C:/Users/uers/wt-nightly-kiminbox-busy は修正 commit が無いまま残っている（削除は許可待ち）。

2026-11-20 原因確定（セッション 8f0ecab5）。以下は当時の記録。
- discord-channels: tools/discord-channel-ledger.mjs が fleet sheet へ生 fetch、GAS の `{ok:false,error:'busy'}` を即失敗（7日中5日）。同型: project-locator.mjs --send（busy を成功扱い）、fleet-liveness.mjs --post-sheet。共通ヘルパ tools/lib/fleet-sheet-post.mjs の postFleetSheet へ置換する。
- x-ai-tips-collect 403: xAI `/v1/api-key` で team_blocked=true（キーは有効）。月上限$20に対しこのPCだけで11月$17.20。kim-inbox ki-20261119234809-a911 で上限変更を判断待ち。
- feedback-zero-sweep exit 1 は設計どおり（unknown 行あり）。倉庫アプリ行は kimkon1011 から cr568/warehouse-app（非公開）が見えない → ki-20261119235203-e1a5。
- 指示書: ~/.claude/night-briefs/20261120-nightly-fleet-busy-xai403.md、worktree: ~/.claude/remediate-worktrees/nightly-fleet-busy-20261120（ブランチ fix/nightly-fleet-busy-xai403）。

**Why:** 11/20 は codex-do が unattended_budget で deferred(75, retryAt 11/21 0:00 JST)。指示書に Discord/xAI/fleet sheet 等の語があると codex-do が irreversible 判定しフォールバックを無効化した。
**How to apply:** 11/21 0:00 以降に codex-do --origin unattended で指示書を実行 → Windows で node --test 再実行 → pr-land。next-session.md は保護ファイルで直接編集不可（11/20 拒否）。
