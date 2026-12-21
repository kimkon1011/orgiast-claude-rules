---
name: reference-anthropic-cost-cookbook-levers
description: Anthropic公式 cost_optimization cookbook の各削減レバーと実測削減率。notebookに実行結果が保存済みなので再実走は不要($0で読める)。自社設定とのギャップ付き
metadata: 
  node_type: memory
  type: reference
  originSessionId: a3c84aa0-74ff-4c29-9060-7e3dcbb1798d
  modified: 2026-08-27T05:37:28.724Z
---

出典: `anthropics/anthropic-cookbook` の `cost_optimization/cost_optimization.ipynb`（77セル）。
**notebook には Anthropic 側の実行結果が保存済みなので、数値を得るだけなら実走は不要**。
`curl -sL -o x.ipynb https://raw.githubusercontent.com/anthropics/anthropic-cookbook/main/cost_optimization/cost_optimization.ipynb`
で落として `outputs[].text` を読めば $0 で全部取れる（実走は公式表記で通し約$40）。
2026-08-26 に実走を試みたが、得られるのは合成保険データ上の再現確認だけで自社データの示唆はゼロと判断し中止した。

## 実測された削減率（Anthropic 実行値）

| レバー | 実測 | 自社への当てはまり |
|---|---|---|
| 参照マニュアルをツール裏に隠す | 13,462 → 2,517 tok（-10,945） | ✅ 相当。常時ロードの資産を必要時取得へ寄せる考え方は `orgiast-onboarding.md` の索引化で実施済み |
| system からツール要約を削る | -392 tok | 小 |
| `tool_search_tool_regex` でツール遅延開示 | -429 tok | Claude Code のツール集合は harness 側が決めるので直接は効かない |
| 画像を縮小してから送る | 4,088 → 928 tok | 画像を送る経路（ブース案件資料など）に該当 |
| 大きな CSV を context に貼らず code_execution で問い合わせ | **79% 安い**（$0.68 → $0.14） | ✅ 効く。シート全体を貼る運用が残っていれば置換対象 |
| context editing（tool use clearing） | 12% 安い（$1.79 → $1.57） | 長寿命セッション向け。効果は限定的 |
| server-side compaction | 同系統 | 同上 |
| client 側 rolling prune | 同系統 | 同上 |
| **subagent へ切り出す** | **$1.79 → $0.3978（約78%安い）** | ✅ **最大**。委譲の効果はここで裏付けられている |
| 出力を型で縛る（open-ended → shaped） | **63% 安い**（out 4,096 → 61 tok） | 出力は総額の8.9%なので上限は限定的 |
| `stop_sequences` で暴走を止める | 56% 安い（out 2,890 → 13 tok） | 同上 |
| Batch API | **50% 安い**（$0.7379 → $0.3653） | ✅ 実装済（`batch-enqueue`/`batch-run`）。使用実績を増やすのが課題 |

## effort ラダー（10件evalを2試行・cell 57）

| 構成 | pass | $/task | $/10k tasks |
|---|---|---|---|
| opus · high | 10/10, 10/10 | $0.1498 / $0.1512 | ~$1,500 |
| opus · medium | 10/10, 10/10 | $0.1367 / $0.1370 | ~$1,370 |
| opus · low | 10/10, 10/10 | $0.1206 / $0.1205 | ~$1,205 |
| **sonnet · medium** | **10/10, 10/10** | **$0.0500 / $0.0494** | **~$500** |
| sonnet · low | 9/10, 8/10 | $0.0484 / $0.0519 | ~$500（品質が崩れ始める） |
| haiku | 7/10, 4/10 | $0.0189〜0.0200 | ~$190（このevalでは不合格） |

**読み方**: 同じ 10/10 を保ったまま `opus·high` → `sonnet·medium` で **単価が約1/3**。
品質が落ち始めるのは `sonnet·low` から。**effort を下げるより先にモデルを1段下げる方が効く**
（opus 内で high→low を振っても 20% しか下がらないが、opus→sonnet は 65% 下がる）。
[[feedback_model_routing_v2_empirical]] の「生成は Sonnet 既定」を数値で裏付けている。

⚠️ **この 65% を開発タスクへそのまま持ち込まないこと（[[feedback_never_trade_dev_quality_for_cost]]）。**
上の 10/10 は **保険金査定という単一ドメインの10件eval** での話であり、
「設計・横断調査・複数仮説の切り分け」を含む開発タスクで同じ結論になる保証はどこにもない。
当社の既定（監督=Opus・実装=Codex）は組織ルールで決まっており、**このcookbookの数字は変更根拠にならない**。
モデルを下げるなら、必ず**自社の `eval-harness.mjs` でそのカテゴリの成功率を実測してから**にする。

## 注意（自社の実情と混同しないこと）

このcookbookはAPI従量課金の**単発タスク**を前提にしている。当社の Claude Code の実測では
**コストの91%が入力（毎リクエスト再送される文脈）**で出力は8.9%（[[feedback_cost_is_input_context_not_output]]）。
したがって「出力を型で縛る」「stop_sequences」の63%/56%は、当社の総額では**1割の中の話**にしかならない。
効く順は依然として ①高額モデルを選ばせない ②長寿命セッションを切る ③常駐文脈を圧縮する。
cookbook のうち当社に効くのは **subagent 委譲(78%)・code_execution でのデータ問い合わせ(79%)・Batch(50%)・モデル1段下げ(65%)** の4つ。

## 適用状況（2026-08-27 時点）

| レバー | 状態 |
|---|---|
| subagent 委譲 78% | ✅ 既存（§1.18 の委譲ルート）。委譲率は目標未達で改善中 |
| **code_execution でのデータ問い合わせ 79%** | ✅ **適用済（PR #80）**。実測で最大の発生源＝Discord `list_messages` を `tools/discord-digest.mjs` へ置換し **96.7%削減**（23,209→774 tok）。→ [[feedback_bulk_context_paste_is_amplified]] |
| **Batch 50%** | ✅ **適用済（PR #80）**。`batch-enqueue.mjs --prompt-file` を足して監査結果12,509字を実投入し `results-2026-08-27.jsonl` まで確認。`cost-work-loop` の「未活用」警告は消えた |
| モデル1段下げ 65% | ❌ **開発経路へは適用しない**（上記の警告どおり。根拠が単一ドメイン10件eval） |

⚠️ **cookbook の予測より実績が良かった（79%予測 → 96.7%実測）のは、digest が本文以外のメタデータも落とすため。**
ただしこれは「まとめ読み」限定の数字で、個別スレッドを正確に読む用途では digest は不利。用途を分けること。

関連: [[project_cost_monitoring]] [[project_cost_work_loop]] [[feedback_api_cost_optimization]] [[feedback_cost_effectiveness_first]]
[[feedback_bulk_context_paste_is_amplified]]

## 索引の要約
- **結果保存済み＝実走不要($0)**。subagent委譲78%/code_execution79%/Batch50%/1段下げ65%
