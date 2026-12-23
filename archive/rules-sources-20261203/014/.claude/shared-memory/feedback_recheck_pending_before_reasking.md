---
name: feedback-recheck-pending-before-reasking
description: hook が一度だけ注入した確認事項（日帰り出張確認など）は、再掲前に必ず台帳/pending を読み直す。別セッションで回答済みでも古い一覧を出し続け、kim に「回答したのに回収されていない」と誤解させた（2026-11-02〜04）
metadata:
  node_type: memory
  type: feedback
  originSessionId: c50f9c8a-78e0-4f29-b93e-6d03d943ce3f
  modified: 2026-11-04T03:55:30.282Z
---

hook が additionalContext で一度だけ渡した「kim に聞く事項」（例: 🚗 日帰り出張の確認）を、後のターンで再掲・再質問する前に、**毎回その台帳を読み直す**。日帰り出張なら `~/.claude/daytrip-detect/pending.json` の items に番号が残っているときだけ聞き、無ければ「回答済みとして記録されています」と1行だけ伝える。再掲は最大1回。

**Why:** 2026-11-02、aujust 対応セッションで一覧を受け取った後、kim は別セッションで回答した（ledger 2026-11-02T14:33:41Z に 11/10・11/25 を declined、source=session）。hook は正しくそれ以降の注入を止めたのに、私は最初の注入文を写し続けて【最終まとめ】で4回以上「回答して」と求めた。kim は「回答したのに回収できていない」と受け取り、調査を依頼した。指示文の「最後にもう一度だけ」にも違反していた。

**How to apply:**
- 「前のターンの hook 注入」は現在の状態ではない。再掲する前に一次ソース（pending.json / ledger.jsonl / kim-inbox --list）を読む。
- `daytrip-detect.mjs --answer` の回答形式は厳格（「はい 1」「いいえ 2」。自然文は不正）。kim が自然文で答えたら、Claude がこの形に直して実行する。
- 恒久策: hook の指示文に「再掲前に pending.json を確認」を入れる修正は、指示ファイル `~/.claude/codex-task-daytrip-hook-recheck.md` として用意済み（next-session.md 残TODO に 11/05 以降で登録）。Codex の無人枠上限で 2026-11-04 には未実施。

関連: [[feedback-always-close-with-next-and-autopilot]] [[feedback-handoff-regret-root-cause-every-time]]
