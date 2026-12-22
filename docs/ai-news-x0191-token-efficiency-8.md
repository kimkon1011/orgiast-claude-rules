# AIニュース提案 [X-0191] トークン効率8テクニックの検証

観測日: 2026-12-21

## 結論

X-0191 は既存の `docs/ai-news-x0138-token-efficiency-8.md` では完了していなかった。既存稿は番号が異なるだけでなく、原文の Context clearing と Tool search を Semantic cache と Structured Outputs に置き換え、100件比較も未実施だった。本稿では8項目を原文どおりに戻し、100件を同じトークン条件で再計算した。

100件（簡単60件・複雑40件）の再現計算では、全件を高性能モデルの標準処理にした基準 `$6.160000` に対し、固定prefixキャッシュ・モデルルーティング・Batchを合わせた費用は `$0.766225` だった。削減率は `87.56%`、費用差は `8.04倍`。これはAPIを呼ばない費用再計算であり、品質95%をオージャストの実データで実証した結果ではない。

## 原文主張を一次情報へ分解

| 手法 | 確認できた範囲 | 誤読防止 |
|---|---|---|
| Prompt caching | OpenAIは同一prefixを再利用し、対応モデルではcached inputが通常入力より安い | 「入力の10%」は全モデル共通ではない。モデル別料金を見る |
| Batch processing | OpenAI Batchは標準API比50%引き、完了枠24時間 | 即時応答には使わない |
| Model routing | RouteLLMはMT-Benchで最大85%削減・GPT-4性能95%維持を報告 | オージャストの100件で同じ品質になる保証ではない |
| Effort + output cap | reasoning effortと最大出力を下げれば出力課金を抑えられる | 難しい仕事まで一律にlowへ落とさない |
| Context clearing | Anthropicは100ターンのweb search評価でtoken consumption 84%減を報告 | 特定評価の数字であり一般保証ではない |
| Tool search | Anthropicの58ツール例は定義約55K tokens。遅延ロード後の総コンテキスト例は約8.7K | 55K→8.7Kは84.18%減。50+ toolsの77K→8.7Kとは母数が違う |
| Distillation | 大型モデルの出力を小型モデル学習へ使う考え方 | 「75%安・精度損失2%未満」は一次情報を特定できず、採用値にしない |
| 100件で検証 | 自社の実リクエストで品質・費用を比較する運用案 | 今回は外部送信・課金禁止のため、100件の費用再計算のみ |

## オージャストへの適用

固定部は展示会規定・ブランドガイド・過去事例、可変部は顧客要件・日付・今回の質問とする。簡単なコピーは安価モデル、複雑なデザイン説明は高性能モデルへ振り分け、翌日でよい複数案だけBatchへ送る。アプリやスクリプトにClaude APIやClaudeへの自動フォールバックは追加しない。

導入判定は次の順序に固定する。

1. 100件を `simple` / `complex` に事前分類する。
2. 固定prefix、可変suffix、出力上限を記録する。
3. 同じ100件で基準費用と最適化後費用を再計算する。
4. 実API比較を行う場合だけ、事前に費用承認を取り、品質基準を「必須要件漏れ0件・人手採点95%以上」として別途測る。

## 再現方法

```powershell
node --test tools/x0191-token-efficiency-cost.test.mjs
node tools/x0191-token-efficiency-cost.mjs --output .stall-sweeper/x0191-token-efficiency-cost.json
```

料金は2026-12-21に確認したOpenAI公式の短文Standard/Batch料金（Astra: input $8/output $40/cached $0.40、Luna: input $0.10/output $0.50/cached $0.01、各100万token）を使う。価格は変わり得るため、実運用前に公式料金を再確認する。

## 出典

- OpenAI Prompt caching: https://developers.openai.com/api/docs/guides/prompt-caching
- OpenAI Batch API: https://developers.openai.com/api/docs/guides/batch
- OpenAI API pricing: https://developers.openai.com/api/docs/pricing
- RouteLLM: https://github.com/lm-sys/RouteLLM
- RouteLLM paper: https://arxiv.org/abs/2406.18665
- Anthropic context management: https://claude.com/resources/articles/context-management
- Anthropic advanced tool use: https://www.anthropic.com/research/advanced-tool-use

## 正本参照記録

- RULES-MASTER commit: `c4c2e6e3dff70382ea9cb1c6bec6b0fd4a84ecb6`
- 参照日時: 2026-12-21 JST
- 関係章: 指定された出どころ、LLM・検索の実装、数字の出典、ベンダー・モデルの数値主張、完了検証
