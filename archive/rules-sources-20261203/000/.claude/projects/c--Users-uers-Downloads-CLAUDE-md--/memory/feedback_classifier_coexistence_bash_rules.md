---
name: feedback-classifier-coexistence-bash-rules
description: "auto mode classifier 拒否(14日で246回/5,394呼出)の9割は「ルール文が classifier 禁止カテゴリを命じている」と「cd X && cmd 連結で allow ルールが当たらない」。Bash 規約と専用ツール経由で回避し、拒否されたら言い換え再試行しない"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 607e1343-a4ea-4f8d-b7f3-5e42e4e01b38
  modified: 2026-09-17T12:23:42.878Z
  count: 4
  critical: true
  status: PROMOTED
---

**classifier 拒否は言い換え再試行せず、原因を「ルール側」か「書き方」かで切り分ける。**（kim 2026-09-17 決定、実測に基づく）

**Why:** 2026-09-04〜17 の transcript 集計で、ツール呼び出し 5,394 回のうち classifier 拒否 246 回（Bash 123 / Read 16 / Agent 13）。理由付きの拒否は Credential Exploration 15 / Materialization 10 / Modify Shared Resources 8 / Permission Grant 8 / Production Deploy 8 / Merge Without Review 6。これらは CLAUDE.md の AUTOMATION-FIRST（transcript や .env.local からクレデンシャル復元、gh secret set 直叩き、PR 自走マージ、DM 自動送信）がそのまま命じていた行為＝**ルールと classifier が正面衝突**。理由なし拒否 168 回の大半は `cd X && gh pr merge …` のような連結で、`Bash(gh pr merge:*)` が allow 済みでも連結の全部品が一致しないため classifier に回っていた。`--force-with-lease` も deny `git push --force*` に巻き込まれて4回止まった。settings.json への書き込みは Bash/Edit どちらでも [Self-Modification] で止まる（2026-09-17 実測）。

**How to apply:**
- `cd X &&` 禁止。絶対パスか `git -C` / `--cwd`。1呼び出し1コマンド。`2>&1 | tail` を付けない。
- 使い捨てスクリプトは scratchpad にファイルで書いて `node <file>`。heredoc 流し込み・`until … sleep` ポーリング・`wsl bash -lc` 経由の設定編集は拒否される。
- クレデンシャルは keyserve（`tools/env-kv.mjs` 等）のみ。マージは `tools/pr-merge.mjs`、通知は `tools/notify-kim.mjs`。allow 済みの専用ツール1本に寄せる。
- **許可を広げる変更だけは人が行う**（2026-09-17 実測で確定）: `permissions.allow` の追加、`tools/allow-rules.json` への追記、deny の緩和は Edit でも Bash でも classifier が [Self-Modification]/[Permission Grant] で止め、これは設計意図（Claude が自分の許可範囲を広げない）。Codex に迂回させない。kim に「そのまま貼る1ブロック」（patch スクリプト＋git＋gh pr＋converge）を渡す。逆に、値を変えるだけの最小 Edit（effortLevel の1行、CLAUDE.md、memory）は通る。allow に入った経路（`git -C`、`gh pr`、`node tools/*`、`setup.mjs --converge`）も通る。
- 拒否されたら「classifier 拒否: <カテゴリ>」と1行報告して次へ。ルール側が原因なら起票。
- **2026-09-17 kim 決定(案A)**: permission mode の既定を `bypassPermissions` にし、安全は `allow-rules.json` の deny（rm -rf / git reset --hard / force push / curl|sh / .env の Read 等）と社内 hook の2層で担保（PR #442、ONBOARDING §1.14）。以後の新セッションでは classifier は動かない。deny は締める方向だけ Claude が追加可、緩める方向（allow 追加・deny 削除・mode 変更）は人が行う。auto を維持したい PC は `ORGIAST_KEEP_PERMISSION_MODE=1`。Bash 規約（連結禁止・1コマンド・パイプなし）は bypass 後も維持。
- 詳細と改修 PR: [[project-classifier-coexistence-2026-09]]。関連: [[feedback-gh-pr-merge-blocked-by-classifier]] / [[feedback-no-fable5-subagent]]
