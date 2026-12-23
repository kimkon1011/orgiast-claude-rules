---
name: project_booth_construction_plan_fixed_content
description: ブース制作アプリ(GAS)の施工手順書は kim の現場ルール/機材マニュアルを LLM 出力の後段で決定的に注入する。追加依頼は _CP_FIXED_RULES / _CP_FIXED_PROCEDURES に足す
metadata: 
  node_type: memory
  type: project
  originSessionId: 27095d30-9a6c-405d-a093-977a65b14eea
  modified: 2026-09-08T13:40:27.918Z
---

ブース制作アプリ(GAS、[[project_booth_production_app]]) の施工手順書生成 (`src/Phase2_ConstructionPlan.js`) は、LLM の JSON をそのまま使わず **固定コンテンツを後段で強制注入** する。kim から「手順書に○○を必ず入れて」型の依頼が来たらこの機構に足すだけでよい(プロンプト頼みにしない)。

- **絶対ルール** `_CP_FIXED_RULES`: 先頭に固定・LLM の同趣旨ルールは正規表現で重複除去・連番振り直し。現行 No.1 自己判断禁止 / No.2 スチレンボードはベルクロ禁止・テグス必須。
- **標準施工手順** `_CP_FIXED_PROCEDURES`: `{procedure, when}` の配列。`when: null` は毎回、関数なら `when(parsed)` が true の案件のみ。現行: チューブライト(毎回) / 昇降機(リフター)(本文に 昇降機|リフター|昇降棒|昇降台 がある時だけ)。Slides は 1 手順 1 スライド、Doc は設営章の末尾に見出しで出る。
- 併せてプロンプト(全体 + 設営部分)にも同趣旨の指示を 1 行足す(手順本文側にも触れさせるため)。
- 昇降機の出典: 昇降機 Manual Google Doc `1ZKlIXxy0Eqknl1W3NXxEBWOva5dZB_Zb9IYNWeZzjkI`(最大高さ 4m・耐荷重 85kg・丸→四角の昇降棒・固くなったら上げない)。kim が今後 Manual を増やしたら同じ型で追加する。
- テストは `test/constructionPlanFixedRules.test.mjs`(GAS API 非依存の純関数として export)。反映は `clasp push -f` → scratch に `clasp pull` して diff で read-back。
- 2026-09-07 実装時は Codex が利用上限で gemini-cli fallback になった。fallback の申告は信じず diff とテストで実測する([[feedback_fallback_executor_report_is_unverified]])。

**Why:** LLM に「必ず書け」と指示しても抜ける。現場事故(落下・昇降機が戻らない)に直結するルールはコードで保証する必要がある。
**How to apply:** 新ルール/新機材マニュアルの依頼 → Manual を Drive MCP で読む → 定数追加(条件付きなら `when`) → プロンプト 1 行 → テスト → clasp push → read-back。別アプリ [[project_construction_manual_app]](Next.js版)とは別物なので混同しない。
