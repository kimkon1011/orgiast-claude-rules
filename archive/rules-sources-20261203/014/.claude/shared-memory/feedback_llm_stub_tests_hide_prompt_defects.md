---
name: feedback-llm-stub-tests-hide-prompt-defects
description: LLM呼び出しをスタブしたテストは全部通るのに本番が永久に空振りする。プロンプトとパーサの契約ズレは実LLMで1回通すまで検出できない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4ce2919e-4d53-47f6-9a1e-b3c19633d3a0
  modified: 2026-08-20T04:49:35.814Z
---

LLMを使うツールのテストは、再現性のためLLM応答をスタブする。**そのスタブは自分が書いた「理想の応答」なので、実際のモデルが返す形と食い違っていても全部緑になる。**

2026-08-20、LINEオープンチャット要約ツールで実際に踏んだ:

- 分類プロンプトは `keep` フィールドを要求していないのに、パーサは `keep` 未指定を `false` にフォールバックしていた
- Groq の実応答は `[{"i":0,"category":"cost","score":2}]` で `keep` を含まない
- → **採用条件 `c.keep && c.score > 1` が常に false**。全件破棄され、ダイジェストは毎晩「情報なし」になる
- テストは10件すべて green だった（スタブが `keep` を含んでいたため）
- さらに同一入力でも回によって「処理」「保留」が揺れた（コードフェンス・前置き・配列/オブジェクトの揺らぎ）

**Why**: スタブテストが検証しているのは「パーサが自分の想定形式を読めるか」であって、「モデルが実際にその形式を返すか」ではない。この2つは別の契約で、後者はプロンプト側の責任。テストを増やしても前者しか強くならない。

**How to apply**:
- LLMを使う機能は、**実LLMで1回通して出力を目視するまで完了と言わない**（§1.4 の verify に含める）。スタブテスト green は着手の条件であって完了の条件ではない。
- 実LLMで壊れていたら、まず**生の応答をそのまま出力させて見る**。推測でパーサを厚くしない。
- 設計として、**モデルに判断させるフィールドを減らす**。`keep` のような真偽値は返させず `score` から機械的に導出する。返す項目が少ないほど壊れない。
- **出力スキーマをプロンプトに明示**し、`response_format: {type:'json_object'}`（Groq/DeepSeekともOpenAI互換で対応）を使う。JSONモードはトップレベルがオブジェクト必須なので `{"items":[...]}` にする。
- パース失敗時は**1回だけ、より厳しい指示で再試行**してから諦める。
- 回帰防止には「**実モデルが返した実際の形**」をスタブに固定する（理想形でなく実測形）。

関連: [[feedback-test-under-real-runtime-conditions]] [[feedback-execute-verify-before-done]] [[project-line-openchat-ai-news]]

**関連**: [[feedback_eval_task_defect_split_prompt_vs_rubric]] — eval の大量不合格は設問の欠陥か採点基準の欠陥かを run ログで切り分ける
