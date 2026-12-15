---
count: 2
name: feedback-bulk-context-paste-is-amplified
description: context へ貼った一括データのコストは「生トークン×以降のリクエスト数」。実測で最大の発生源は Discord list_messages。置換で96.7%削減。測る側の誤りも2つ実在した
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 233bca88-9a7e-4ba3-9b5c-120a710477d1
  modified: 2026-08-27T05:36:59.320Z
---

2026-08-27 実測（管理者-PC・直近30日の transcript 全走査 / `tools/bulk-context-audit.mjs`）:

```
検出 103 件 / 生 294,255 tok / 増幅後 44,574,490 tok
最大: mcp__claude_ai_Discord__list_messages
      8回 / 生 56,667 tok / 増幅後 13,123,596 tok = 一括貼り全体の 29%
```

**「増幅後」= 生トークン × その payload より後に来るリクエスト数。** 一度 context に入った一括データは
以降の全リクエストで再送されるので、実コストは貼った瞬間の大きさではなく**貼った位置**で決まる。
セッション序盤に貼った 2,000 tok の表が、終盤に貼った 15,000 tok より高くつく（実測で 869回再送＝1.97M tok の例あり）。

**Why:** 当社のコストは 91% が入力（[[feedback_cost_is_input_context_not_output]]）。
「大きい出力を減らす」ではなく「大きい入力を居座らせない」が効く。cookbook の `code_execution` レバー（79%安）は
ここに直接刺さる（[[reference_anthropic_cost_cookbook_levers]]）。

## How to apply

- **まとめ読みは MCP の一覧系ツールを使わない。** Discord は `node tools/discord-digest.mjs --limit 100`
  （投稿者別件数・添付/リンク数・直近N件を1通200字上限で返し、全文は `--raw-out` でファイルへ）。
  同一100件で **23,209 tok → 774 tok（96.7%削減）** を実測。ONBOARDING §2.6 に明記済み。
  個別スレッドの精読・返信は従来どおり MCP を使う（少数を正確に読む用途では digest は不利）。
- **一般則: 一括データは「取得して context に貼る」でなく「スクリプトで集計してから少量だけ返す」。**
  全文が要るときのためにファイルへ落としておき、必要になった時だけ範囲指定で読む。
- 大量データを扱う前に `node tools/bulk-context-audit.mjs --days 30` を回して、
  自分が今どこで貼っているかを実測で確認する。**推測で「たぶんここ」と書かない。**

## 測る側が2回間違えた（監査ツール自身の欠陥）

指標を作るときに同じ罠を踏むので記録する（[[feedback_gate_what_you_measured]] の続き）。

1. **増幅の分母を assistant 行数にしていた。** 1リクエストが thinking / text / tool_use の**複数行**に分かれて
   保存されるため、約2.3倍の過大評価になっていた（実測 assistant 250行 = requestId 107個）。
   transcript でリクエストを数えるときは **`requestId` の変化**で数える。行数ではない。
2. **Read の出力は「行番号\<TAB\>本文」（cat -n 形式）なので、全 Read 結果が tsv と誤検出された。**
   初回の実測では上位10件中8件が `page.tsx` / `route.ts` / `MEMORY.md` 等のソース・文書で、
   「一括データ」の話が「ファイルを読んだ」の話にすり替わっていた。
   **判定の前に行番号プレフィックスを剥がす。** 誤検出のまま報告していたら、置換対象を完全に外していた。

**教訓**: 実測ツールを新規に作ったら、**最初の出力の上位を1件ずつ「本当にそれか」と疑う**。
上位が直感と違うときは発見ではなく検出器のバグであることが多い。

関連: [[project_cost_monitoring]] [[project_cost_work_loop]] [[feedback_never_trade_dev_quality_for_cost]]
[[feedback_executor_freetier_failover]]

## 索引の要約
- 増幅後44.6M tok、最大はDiscord list_messages→digestで96.7%削減。測定側2回ミス
