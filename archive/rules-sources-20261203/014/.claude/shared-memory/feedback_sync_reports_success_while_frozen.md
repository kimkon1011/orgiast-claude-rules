---
name: feedback-sync-reports-success-while-frozen
description: 共有作業ツリーがブランチに停まっていると onboarding-sync は「更新しました」と報告しながら何も配らない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: caf271cd-ed2b-4167-8ccc-df9221a2ad85
  modified: 2026-08-30T11:28:56.354Z
---

**`onboarding-sync` の「tools を更新しました (git pull)」は、配布が届いた証拠にならない**（2026-08-30 実測）。`git pull --ff-only` は**そのブランチの上流**に対して成功するので、共有作業ツリー `~/orgiast-claude-rules` が別セッションのブランチに停まっていると **pull は成功 → 早期 return → main を配る zip フォールバックに永久に到達しない**。実測した kim-PC は **main より78コミット遅れ・39ファイルがドリフト**したまま、同期は毎回「更新しました」と報告していた。

**実害:** そのPCで `~/orgiast-claude-rules/tools/...` を呼ぶもの全部が古い実装になる。マキモノの重複出品ガード(PR #156/#158)が届かず**同一題材が審査待ちに8件**並んだのはこれが原因。`tool-adoption-check` の古い版は**出力ゼロ・exit 0 の無言死**をしていて、ドリフト通知そのものも止まっていた（＝自己修復の連鎖が凍結を検出できない [[feedback_self_heal_chain_must_not_be_circular]]）。

**Why:** 並行セッションが共有ツリーをブランチに置くのは日常（[[feedback_concurrent_sessions_share_worktree]]）。「成功したと報告したのに何も起きていない」は、失敗より発見が遅れる。

**How to apply:**
- 配布が届いたかは**成果物で確かめる**: `git rev-list --count HEAD..origin/main` と、期待するファイル/関数の存在（例 `grep -c findSimilarPending tools/makimono-publish.mjs`）。同期コマンドの出力を信じない。
- **ドリフトの一次確認は `node tools/version-drift.mjs`**（旧版/欠落を件数と復旧コマンド付きで出す）。ただし**そのPCのリポが古いと検査側も古い**ので、疑わしい時は `%TEMP%` に main を clone して**新しい版で検査する**。
- ツリーに未コミット変更があるファイルは zip 同期が「人の作業」として保護する＝**そのファイルだけ恒久的に凍結**する。作業中セッションが commit するまで届かない。
- 修正は fix/sync-false-success（pull 成功後に main 到達を検証し、未達なら zip へ落とす／保護した件数と代表名を必ず出す）。

**恒久対策（2026-08-30 マージ済み）:**
- PR #166 — `git pull` 成功後に `HEAD..origin/main` を数え、**未到達なら zip フォールバックへ落とす**。実測でドリフト 39件→2件。
- PR #168 — 保護判定の軸を「HEAD と差分あり」から**「main の履歴のどの版とも一致しない」**へ変更。旧配布版は履歴上の blob と必ず一致するので人の作業と機械的に切り分かる。実測で**保護 86件→11件**、旧配布版24件を解凍。**届いていなかった重複出品ガードがこのPCに配布された**（`grep -c findSimilarPending` 0→2）。untracked は常に保護、`origin/main` 無し・浅い履歴・git 失敗は全部保護（安全側）。
- 残った保護は**本物の作業中ファイルだけ**になる。それらは該当セッションが commit するまで届かないので、凍結が長引くならそのセッションを閉じさせる。
