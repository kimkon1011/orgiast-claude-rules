---
name: feedback-codex-stale-base-reverts-merged-work
description: 共有ツリーの HEAD が origin/main より古いまま Codex に委譲すると、成果物が main のマージ済み機能を巻き戻す。origin/main から worktree を切り、削除行を必ず目視する
metadata:
  node_type: memory
  type: feedback
---

Codex は**渡された作業ツリーの現在の HEAD**を基点に作業する。共有リポで HEAD が古いブランチに
居座っていると（並行セッションが多いと普通に起きる）、Codex の成果物は「新機能の追加」と同時に
**main にマージ済みの機能を削除した差分**になる。本人は退行に気付かず「全緑」と報告する。

**実測 2026-09-13（keyserve Phase B/C）**: HEAD が `fix/negative-claim-gate-restore-v2`(0b2be6b) で
origin/main より4PR分古かった。Codex の enroll 実装は正しかったが、同じコミットで Phase D-3（PR #379）が
全部消えていた: `keySyncIsStale()` 削除 / 状態ファイルが `.keys-sync-state.json` → 旧名 `onboarding-sync-keys.json`
に逆戻り（全PCが鍵同期状態を喪失する）/「秘密が1つも無い＝締め出し」の自己通報が `return` に置換。
**同型の退行は前日 PR #379 のレビューでも1度差し戻している**（2回連続で踏んだ）。

**How to apply:**
1. 委譲の前に `git log --oneline -1 HEAD` と `git log --oneline -1 origin/main` を比べる。
2. ズレていたら **`git worktree add <tmp> -b <branch> origin/main` で独立ツリーを切って** そこを cwd に渡す。
   共有ツリーの HEAD は動かさない（他セッションが乗っている）。[[feedback-concurrent-sessions-share-worktree]]
3. Codex がバンドル/別クローンで返してきたら**ブランチを丸ごと merge しない**。
   意図したファイルだけ `git checkout <codex-ref> -- <files>` で載せ替える。
4. **受け入れ判定は「追加行」ではなく「削除行」で行う**:
   `git diff origin/main -- <file> | grep "^-" | grep -v "^---"` を目で読み、
   削除行が今回の機能に必要なものだけか確認する。今回は3行まで絞れた。
5. 守りたい機能は**名前を挙げて grep で存在確認**する（Codex の「全緑」報告は根拠にならない）。

**Why:** 退行が入るのは新機能のレビューで注意が「追加された行」に向くから。削除行を見る手順に
してあれば機械的に捕まる。[[feedback-codex-report-green-but-windows-fails]]
