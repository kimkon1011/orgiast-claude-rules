---
name: project-session-claim-collision-hook
description: 同じ1目的を複数セッションが拾う事故を検知する hook。目的は transcript の assistant 宣言行から取る（session-purpose の purpose は汚染されていて使えない）
metadata:
  type: project
---

2026-09-17 導入。`orgiast-claude-rules/tools/session-claim-collision.mjs`（テストは同ディレクトリの
`session-claim-collision.test.js`、5ケース）。SessionStart と UserPromptSubmit に登録済み。

**何をするか**: 直近8h に活動した他セッションの transcript から目的を抽出し、自分の目的と
Jaccard 類似度 >= 0.20 なら警告を出す（最大3件・fail-open・衝突なしなら完全に無音）。

**目的の出どころ**: `~/.claude/projects/<slug>/<sessionId>.jsonl` の
**`type === 'assistant'` の行**にある `**[本セッションの目的]**` の同一行残り（最後の宣言を採用）。

**使ってはいけないもの**: `~/.claude/session-purpose/<id>.json` の `purpose`。
これは最初の user prompt を掴む実装なので、`<task-notification>` などの
**バックグラウンドジョブ通知文やフックの定型文が入る**。2026-09-17 実測で
直近8hのアクティブ28件中に**類似度 1.00 のペアが多数**あり、閾値を何に置いても常時誤検知になる。
transcript 由来に変えるとノイズ床が **1.00 → 0.04** に下がった。閾値 0.20 はその5倍で安全側。

**実測の効き目**: 本番データでそのまま実行 → 無音。今日の事故（336d32bd と同じ目的）を
実 transcript で再現 → 類似度 1.00 で相手セッションを名指しして警告。

**残る穴**: 目的を宣言した最初のターンの中では鳴らない（次の UserPromptSubmit まで待つ）。
着手直後の重複を完全には塞げていない。

きっかけの事故: 別セッション 336d32bd が aujust「制作シート同期」に着手した20分後、
私が同じ next-session.md を読んで同じ目的を拾った。気付けたのは
`git worktree add -b` が `branch already exists` で偶然落ちたからだった。

[[feedback-claim-the-objective-before-working]] [[feedback-register-hooks-silently-skips-missing-script]]
