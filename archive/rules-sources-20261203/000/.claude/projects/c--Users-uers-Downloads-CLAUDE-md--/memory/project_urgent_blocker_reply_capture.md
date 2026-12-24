---
name: project_urgent_blocker_reply_capture
description: "割り込み（urgent-blocker）への kim の返事は、表示した別セッションの次の発言として自動記録される（2026-11-19 PR #2394）"
metadata:
  node_type: memory
  type: project
  originSessionId: 5bb17d54-6306-4881-9710-52d097cd8ae6
  modified: 2026-11-19T06:34:24.758Z
---

urgent-blocker の割り込みを表示したセッションでは、kim の次の発言が返事として自動で記録され、項目は `answered` になって再表示が止まる。登録元のセッションには「別セッションで kim が返事済み」として届く。

**Why:** 以前は解決するには手で `--resolve` を打つしかなく、kim の返事が台帳に戻らなかった。そのため同じ質問が全セッションに出続け、kim は何度も同じ返事をさせられていた（014 の DWD 鍵配布の件は返事済みのまま 61 セッション・182 回再表示）。

**How to apply:**
- 返事として記録したという通知が出て、発言がその質問と無関係なら、その場で `node tools/urgent-blocker.mjs --reopen <id>` を打って戻す
- 登録元で返事を受け取って作業を終えたら `--resolve <id>`
- 返事を手で記録するときは `--answer <id> --text "..."`
- 同じ型の未対応: kim-awaiting / kim-inbox の ask も、`--answer` を打たない限り返事が記録されない。[[feedback_concurrent_sessions_share_worktree]]（nightly-repo を直接いじると他セッションに上書きされるため、専用の worktree と PR で着地させる）
