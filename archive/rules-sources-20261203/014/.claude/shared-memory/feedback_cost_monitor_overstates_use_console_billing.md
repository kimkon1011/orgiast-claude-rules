---
name: feedback-cost-monitor-overstates-use-console-billing
description: 自作コスト監視が実額の約100倍だった真因=Admin cost_reportのamountは「セント」建て。2026-08-17に3ツール修正済(MTD $4587→$45.88、console実額$51.51と一致)。$の桁を疑う時はまず単位を公式仕様で確認する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 17b59ff0-896c-40f9-8c33-e203558a90a3
  modified: 2026-08-16T16:25:42.927Z
---

**真因(2026-08-17 確定・修正済)**: Anthropic Admin `cost_report` の `amount` は **セント建て**。公式仕様原文:

> `amount`: Cost amount in **lowest currency units (e.g. cents)** as a decimal string. For example, `"123.45"` in `"USD"` represents **$1.23**.
> — https://platform.claude.com/docs/en/api/admin/cost_report/retrieve

`tools/cost-report.mjs` が `parseFloat(res.amount)` をドルとして合計していたため**ちょうど100倍**。2026-08 MTD 表示 $4587.77 → 実額 **$45.88**(console.anthropic.com 請求ページ $51.51 と一致、日次は $0.81〜$7.08 で「日$103」ではない)。**Dev API の実コストは月$50程度＝問題なし**。[[project-cost-monitoring]] [[feedback-verify-model-facts-against-official]]

もう一方の「ローカル利用コスト推定 $3,323」は別の誤り: Claude Code の transcript トークンを **API list 価格で換算した架空値**。Claude Code は claude.ai Team の**定額シート課金**で、この$は請求書に一切乗らない(Admin usage_report を api_key_id/account_id で分解して確認済み — org の課金対象はデプロイ済みアプリの API キー2本のみ)。

**修正内容(commit 54052a4 / main へ push 済・全PCは install-orgiast.ps1 経由で自動追従)**:
- `tools/cost-report.mjs`: `/100` でセント→USD。仕様原文をコード内コメントに引用。しきい値を実スケールへ(前日>$20⚠️/>$50🚨、MTD>$200⚠️/>$500🚨)。注記に「正本は console.anthropic.com」。
- `tools/claude-cost-reporter.mjs` / `tools/cost-work-loop.mjs`: 見出しを**出力トークン量**に変更。$は「list価格換算・実請求ではない」と明記した参考値へ降格。**架空$依存のアラートを全廃**($150/$300、`claudeUSD>=30`、ハードブロック昇格判定)→ 出力トークン量(直近7日 1M tok)と 委譲率/Opus比率 ベースに置換。安いAI実行者(`executor-usage.jsonl`)の$は本物の従量課金なので$のまま。

**How to apply**:
1. **$の桁がおかしいと感じたら、まずAPIの「単位」を公式仕様で確認する**。「粗値だから」「list価格だから」と原因を推測で片付けない(2026-08-16の誤診断がこれ)。cents建てAPIは珍しくない。
2. **Claude API実額の正本は console.anthropic.com → 請求**(当月使用$ / $22 credit購入履歴)。Claude Code シート分は claude.ai → 請求。監視ツールの$は正本と桁を突き合わせてから語る。
3. **コスト危機を語る前に必ず実額と突き合わせる**([[feedback-verify-model-facts-against-official]]の課金版)。誤監視で不安を煽ったのがこの件の実害。
4. コスト最適化(routing/caching/session分割/夜間バッチ)は"良い習慣"だが**緊急ではない**。実コストは Dev API 月$50 + 定額シート。
