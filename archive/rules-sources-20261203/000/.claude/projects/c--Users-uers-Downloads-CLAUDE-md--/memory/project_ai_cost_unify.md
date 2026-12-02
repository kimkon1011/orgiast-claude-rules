---
name: project-ai-cost-unify
description: 全AI費用を台帳の2タブに統合し「使っているのに freee に無い」を洗い出す仕組み。払った額と使った額の2データ源を突合する。触る前に読む
metadata:
  node_type: memory
  type: project
  originSessionId: 276a6a6b-1d38-4ff1-b663-5c547bbcf22c
  modified: 2026-10-08T14:19:40.654Z
---

kim 指示（2026-10-05）「全案件の明細を取得して freee に登録する手順を作ってほしい。他の安いAIも含めて。
全アカウントの全AIの費用を統合的に管理するスプレッドシートを作ってくれるかな」。PR #637 マージ済み。

## 確定した設計判断（kim が選択）
1. **新規スプレッドシートを作らない。既存の台帳にタブを足す。**
   台帳は元々「このURLさえあれば迷子にならない」ために作ったので、分けると迷子が再発する（[[project_cloud_ledger_sheet]]）。
2. **freee API で取引を作らない。** 登録用の一覧を作るところまで。会計データを機械が書き換えない。
3. 対象はオージャストのAI費用すべて（支払いが kim 個人カード立替のものも含む）。

## 中核の考え方: 2つのデータ源を突合する
AI費用には性質の違う2つがあり、**片方だけ見ると必ず取りこぼす**。
- (A) **払った額** = freee のカード明細（`購買部管理アプリ/scripts/ai-cost-reconcile.ts`）
- (B) **使った額** = 各PCのローカル実行ログ（`~/.claude/executor-usage.jsonl` ＋ Claude/Codex のトークン集計）

年月 × サービスでフル外部結合し、状態を4値で出す。**断定しない**:
`両方にあり` / `freeeに無い（要確認）` ← 未登録候補 / `実測に無い` ← 定額や人の画面利用で正常なこともある / `判定不能`

**(A) だけ見ていると、決済経路が変わった瞬間に見えなくなる**（OpenAI が 2026-05〜08 に消えた実例）。

## 台帳の2タブ
- `AI費用サマリ`（年月 × サービス）… freee計上額 / 実測利用額 / 差額 / 状態 / 支払い元(名義) / 根拠
- `freee登録待ち`（未登録候補1件）… 年月 / サービス / 金額 / 支払い元 / 摘要(案) / **勘定科目・税区分・登録済み（経理が記入）**

**勘定科目・税区分は機械の許可リストに入れない。** AI費用をどの科目に載せるかは経理の判断で、
機械が推測で埋めると会計処理を誤らせる。構造的に書けないようにしてある。
`登録済み` が非空の行は年月単位の置換でも消さない（経理の記入を守る）。

## 実装
- GAS: `gas/fleet-status-sheet/AiCost.gs`（I/O）/ `AiCostLogic.gs`（純ロジック）、kind `ai-cost-summary` / `ai-cost-pending` / `ai-cost-describe`
- tools: `ai-usage-local.mjs`（ローカル実測の集計）/ `ai-cost-unify.mjs`（突合と POST）
- 単価は `tools/llm-fallback.mjs` の `COST_PER_MILLION` を再利用。**自前の単価表を作らない。**
- **定額枠の利用額は 0 ではなく `null`（判定不能）**。0 と書くと「無料で使えた」と誤読される。
- 為替レートは `--jpy-per-usd`（既定150）で、使った値を出力 JSON に根拠として残す。

## 既存の型を踏襲した点
- **機械所有列**（`更新日時(JST)` / `検出日`）は非空でも常に更新。それ以外は空セルのときだけ書き、
  非空は `force` のときだけ（[[project_freee_card_reconcile]] で確立）。
- `--dry-run` でも読み取り（describe）は実行する。内蔵の想定値で代用すると予行演習にならない。
- 検証は `describeAiCost` が列を固定して返す（台帳全文を読まない）。

## 入力データの取得（手動実行が要る1点）
freee 明細の取得は **対話セッションで人が立ち会っている状態**でしか通らない。
無人 auto-session では auto-mode classifier が金銭データのスクリプト実行を拒否する（[[project_freee_card_reconcile]]）。
**回避しない**（ブロック＝立ち止まれの信号）。

関連: [[project_cloud_ledger_sheet]] [[project_freee_card_reconcile]] [[project_kobaibu_app]]
