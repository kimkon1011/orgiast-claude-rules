---
name: project_ai_ops_target_model
description: 全アカウントの Claude Code を「userはタスク表を見てチャットで指示するだけ」の形にする構想。設計と kim の決定3件は ~/.claude/design-ai-ops.md に確定済み
metadata: 
  node_type: memory
  type: project
  originSessionId: 8d536c0d-1feb-406a-8453-53cf102972c4
  modified: 2026-09-02T14:41:31.747Z
---

kim のスライド（Google Slides `17_qJrQe1nNZncrJXepV8VwhZ_IcwadU7YRQ0qRI-p00`）が示す目標像を
全アカウント（kim@orgiast.jp / seisaku-team@orgiast.jp）に展開する取り組み。2026-09-02 開始。

**目標像**: user の操作は「共通のタスク管理表を見る」「チャットで指示する」の2つだけ。
AI が Discord/メール/LINE から顧客連絡を拾い、業務アプリ（＝AIの道具）を叩いて実行し、表とチャットに報告する。
試行錯誤はマニュアル・テンプレ・アプリに溜まり、全アカウントで双方向に共有される。

**設計と根拠は3ファイルに確定済み**（scratchpad ではなく恒久パス）:
- `~/.claude/design-ai-ops.md` — 設計書（到達度 R1〜R7 / 中核ギャップ G0〜G3 / Phase 1〜3 / 展開 / リスク / 決定）
- `~/.claude/design-ai-ops-current-state.md` — 実物調査した現状（A〜K章、推測ゼロ）
- `~/.claude/design-ai-ops-target.md` — スライド原文からの目標像抽出（要件 R1〜R7）

**中核ギャップは4つ**（他は既に動いている。無人実行 auto-session は 2026-09-02 に 38/38 完走、
業務アプリは既に Claude が叩ける口を持つ = スライドの「つかうのは Claude code」は達成済み）:
- **G0 健全性の真値が無い** — 最優先。表を作っても静かに死ぬなら「表が真実」にならない
- **G1 共通タスク管理表が無い** — 実質の台帳は各PCローカルの `next-session.md` だけ
- **G2 流入→起票→実行の配線が Booth フォーム1本だけ** — メールは自動受信の仕組みすら無い
- **G3 ノウハウの上りがゼロ** — `knowledge-merged.json` の processed が空＝統合実績0件

**kim の決定（2026-09-02・3件すべて確定。蒸し返さない）**:
1. タスク管理表は**専用スプレッドシート新規**（既存 fleet シートへのタブ追加は不採用）。
   「オージャスト タスク管理表」`1eEL1d0lPyfkQkJvQb89UUwkiIynxzJ2ZSl9xk0acAAM`（Drive `作業ファイル_機密`、設定 `~/.claude/task-sheet.env`）。
   代償の「見る場所が2つ」は、タスク表先頭の健全性1行サマリで緩和する（必須要件）。
2. 顧客への送信は**「✅=そのまま送信 / 返信で自由文の修正指示（回数無制限・音声入力前提）/ ❌=破棄」の3択ループ**。
   kim の前提は「**ほとんどのケースは修正が入る**」なので、**修正が主・そのまま送信が例外**として設計する。
   ✅ 1回だけの承認設計にしてはいけない。一括承認・自動承認・承認スキップは作らない。
3. `scope: org` を付けた汎用知見と文面テンプレだけを夜間に自動で共通ハブへ送る（顧客名・案件名・個人メモは送らない）。

**Why:** kim は「AIでの業務推進を今後この形にしたい」と明示した。個別の自動化を足す話ではなく、
user の操作面を「表＋チャット」の2つに畳むことが目的。だから新しい人向けUIを増やす案は目的に逆行する。

**How to apply:**
- 着手前に `~/.claude/design-ai-ops.md` を読む。ギャップの順序（G0 → G1 → G2/G3）に意味がある。
- Phase 1 は `~/.claude/next-session.md` の残TODO 2〜7 に投入済み（2026-09-02 夜の auto-session から）。
- 展開は実動している GitHub `main` を正本として一本化する（「Drive が正本」は文書だけの建前）。
- 台数の母数を手動台帳（`fleet-pc-map.json`）で維持しない。既に実態から遅れている
  → [[feedback_health_signal_is_self_report_not_exit_code]] の K-4 と同根。
- 関連: [[feedback_minimize_user_work_absolute]] [[feedback_never_handoff_doable_work]]
