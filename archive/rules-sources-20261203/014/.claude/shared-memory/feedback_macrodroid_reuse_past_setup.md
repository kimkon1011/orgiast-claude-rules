---
name: feedback-macrodroid-reuse-past-setup
description: "MacroDroid の手順を書く前に過去セッション(328c5909)の実測を読む。Magic Text は手打ち禁止・{ }ボタン経由、既存LINEマクロは複製して流用、通知許可は保存時ダイアログで出る"
metadata:
  node_type: memory
  type: feedback
  originSessionId: ed6874f9-dc83-4d3a-8bc3-3119dcb78506
  modified: 2026-10-15T14:28:13.755Z
---

Galaxy の MacroDroid で通知転送を組む手順を出すときは、**一般知識で書かず過去の実測を先に読む**（`~/.claude/projects/C--Users-uers-Downloads/328c5909-*.jsonl` に LINE 転送の確立手順が残っている）。

確定済みの実測:
- Body の `{notification_title}` 等を**手打ちすると版差で空のまま送信される**。必ず入力欄の `{ }`（Magic Text）ボタン → Notification → Title / Text で挿入する。受け口 `/api/line-ingest` が `[not_`/`{not_` を unexpanded として捨てるのはこの事故の名残
- 既定の括弧は Curly `{value}`。角括弧 `[ ]` は誤り
- 通知へのアクセス許可は、マクロ保存時の確認ダイアログで Allow を押すのが最短（MacroDroid の Settings タブには無い）
- 既に LINE 転送マクロがあるなら、**複製してトリガーのアプリだけ差し替える**のが最少手数

**Why:** 2026-10-15 WeChat 転送の手順を一般知識で書き、手打ち Magic Text（`[notification_title]`）を渡して過去と同じ失敗を再生産しかけた。kim から「前に試行錯誤しなかった？」「ユーザーの手間より Claude の効率を優先してる」と指摘。
**How to apply:** 外部アプリの手作業手順を書く前に find-session / transcript Grep で同じアプリ名の過去手順を探し、実測を優先する。[[project-line-openchat-ai-news]] [[feedback_prove_necessity_before_asking_user]]
