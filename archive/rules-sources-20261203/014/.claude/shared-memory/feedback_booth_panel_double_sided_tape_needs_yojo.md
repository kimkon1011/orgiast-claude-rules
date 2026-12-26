---
count: 2
name: feedback_booth_panel_double_sided_tape_needs_yojo
description: 展示台パネルに両面テープを貼る施工は必ず養生を先に下に貼る。施工手順書の固定ルールに常時組み込む
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 991df46c-7070-41d9-92d2-ab18c12f2e27
  modified: 2026-09-22T06:02:03.545Z
---

ブース制作アプリの**施工手順書を作るときは毎回**、展示台パネルに両面テープで貼り付ける施工が出てきたら「**パネル面にまず養生(養生テープ)を貼り、その上に両面テープを貼る**」を必ず組み込む。パネルへの直貼りは禁止。撤去は両面テープごと養生を剥がす。

**Why:** 両面テープをパネルに直貼りすると撤去時に表面が剥離・糊残りし、展示台パネルが再使用できなくなる(自社保有機材の損耗＝原価)。LLM のプロンプト頼みでは抜けるので、コードで強制する ([[project_booth_construction_plan_fixed_content]] の機構)。

**How to apply:** 2026-09-22 実装済み。`src/Phase2_ConstructionPlan.js` の `_CP_FIXED_RULE_PANEL_TAPE_YOJO`(絶対ルール No.4、`_CP_FIXED_RULES` に登録) + 全体プロンプト・設営/撤去プロンプトに各1行。今後「手順書に○○を必ず入れて」型の依頼が来たら同じ型で足す。

関連: [[project_booth_construction_plan_fixed_content]] [[project_booth_production_app]] [[feedback_booth_gap_fill_white_flameproof_cloth]]
