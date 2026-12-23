---
name: verify-distribution-source-is-origin-main-not-worktree
description: 配布物（ONBOARDING.md 等）にルールが載っているかを判定するとき、作業ツリーや feature ブランチのファイルを見て「無い」と結論してはいけない。正本は origin/main。dirty worktree を見て「配布ギャップあり」と誤判定した実害（2026-09-17 run11→run15 で訂正）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: ef35ead5-f8f9-47fb-aeb2-3a4c3d8b6e3f
  modified: 2026-09-16T17:29:45.901Z
---

# 配布物の有無は `origin/main` で判定する（作業ツリーを見るな）

2026-09-17、内部宛メッセージの扱い（Gmail 下書き禁止・チャット表示）の監査で、run11 は
「`ONBOARDING.md` にルール本文が 0 ヒット＝配布ギャップあり」と報告し、それが next-session.md の
残 TODO として残った。run15 が独立再検証したところ、**`git show origin/main:ONBOARDING.md` の
line 47 にルールは存在**（850 行、`~/.claude/orgiast-onboarding.md` と一致）＝**配布済みでギャップなし**。
run11 が見ていたのは `fix/negative-claim-gate-restore-v2` ブランチの **dirty な作業ツリーの
旧形式ファイル（1862 行）**で、それは配布元ではなかった。

**Why:**
- 配布の実経路は `onboarding-sync.ps1` が `raw.githubusercontent.com/.../main/ONBOARDING.md` を取得する形。
  つまり正本は常に `origin/main`。作業ツリーは他セッションが編集中で、古い・別物でありうる。
- 同じ PC 上で複数セッションが 1 つの worktree を共有しているため、作業ツリーのファイルは
  「今この瞬間の誰かの途中状態」であって配布物ではない（[[feedback-concurrent-sessions-share-worktree]]）。
- 誤判定のコストは二重: ①実際には無い作業を残 TODO に積む ②「配布されている」という事実を
  覆い隠し、他 PC の Claude が同じ調査を繰り返す。

**How to apply:**
1. 「配布物 X に Y が載っているか」を判定するときは、必ず `git -C <repo> show origin/main:<path>` を見る。
   `grep <path>`（作業ツリー）や `git show HEAD:<path>`（feature ブランチの HEAD）は**証拠にならない**。
2. 判定前に `git fetch origin main` を打ってから `origin/main` を読む（ローカルの remote ref が古い可能性）。
3. 作業ツリー側が 0 ヒットでも、origin/main にヒットすれば「配布済み」。逆に作業ツリーだけに
   ヒットする場合は「まだ main に入っていない＝未配布」なので、そちらこそ報告すべきギャップ。
4. 行数が正本と食い違う（例: 850 行 vs 1862 行）ときは「別世代のファイル」を疑い、参照 ref を疑う。
5. 一般則: 外部状態の有無は一次ソース（配布物なら origin/main、外部システムなら vendor API/MCP）へ
   直接照会した結果だけで語る（[[feedback-prove-necessity-before-asking-user]] と同じ構図）。

関連: [[feedback-concurrent-sessions-share-worktree]] [[feedback-prove-necessity-before-asking-user]] [[verify-codex-do-quota-detection-false-positive]]
