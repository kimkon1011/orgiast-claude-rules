# AIニュース提案 [X-0102]: LLM UI Smells ネガティブプロンプト比較

確認日: 2026-12-17（JST）

## 結論

同じ7モデル・3対象について、ネガティブプロンプトなしの対照群とありの処置群を1対1で比較できる42ジョブの評価資産を実装した。対象は日本企業向けSaaS LP、株式会社オージャストのコーポレートLP、展示会・イベントブース紹介LPである。SmartHRとクラウドサインは複製元ではなく、同じ静的監査を通す日本SaaSの参照点とする。

このコミットでは課金を伴う42件の生成を実行していない。したがって、モデル別の優劣やネガティブプロンプトの改善幅は**未実測**であり、結果を捏造しない。`prepare` で固定入力を生成し、正規の各モデル経路でHTMLを保存すれば `score` で再現できる。

## LLM UI Smells の出典と利用条件

- 一次資料: [birep / LLM UI Smells](https://gist.github.com/birep/bb865b2799d3f86d55fde62d7911afbb)
- 資料自身が「エージェントへ与える機能的テキスト」と説明し、ライセンスを public domain と明記している（2026-12-17確認）。
- 中心原則 “The Motivated Move” を、装飾が「ナビゲーション」「状態伝達」「認知負荷軽減」のどれにも寄与しなければ削る、という生成契約へ要約した。大量転載はせず、具体項目を10条へ変換した。

変換した項目は、装飾的eyebrow、偽テレメトリ、実装情報の漏出、カード入れ子、絵文字装飾、空疎なコピー、青紫グラデーション／ガラスモーフィズム／blob、均等3列と全中央揃え、架空実績、汎用CTAである。使い慣れた操作まで排除しないよう、セマンティックHTML、可視フォーカス、WCAG 2.2 AAも同時に要求する。

## モデル利用可否（実物確認）

2026-12-17に OpenRouterの公開モデル一覧 `https://openrouter.ai/api/v1/models` を取得し、完全一致するIDだけを採用した。Gemini直API、Groq、xAIのモデル一覧も照合した。自動フォールバックはない。

| 指定・表示名 | 実行ID | 判定根拠 |
|---|---|---|
| astra-6.3 | `openai/gpt-6.3-astra` | OpenRouter一覧に完全一致 |
| juice-1 | `juice/juice-1` | OpenRouter一覧に完全一致 |
| gemini-3.6-flash | `google/gemini-3.6-flash` | OpenRouter・Gemini一覧に存在 |
| grok-4.6 | `x-ai/grok-4.6` | OpenRouter・xAI一覧に存在 |
| deepseek-v4-flash | `deepseek/deepseek-v4-flash` | OpenRouter一覧に完全一致 |
| kimi-k3 | `moonshotai/kimi-k3` | OpenRouter一覧に完全一致 |
| gpt-oss-120b | `openai/gpt-oss-120b` | OpenRouter・Groq一覧に存在 |

既存候補 `gemini-3.6-pro` は両一覧に完全一致せず、利用不能な名前として固定しない。実在する `gemini-3.6-flash` を代替にした。`probe` は完全一致を再確認するだけで、見つからないモデルを別名へ置換しない（根拠: `tools/x0102-llm-ui-smells-benchmark.test.mjs` の probe テストで、一覧に無いIDが `available: false` のまま返ることを確認）。

## 実在サイトの観察

取得・観察日時: 2026-12-17 JST。公開ページのテキストと構造のみを比較し、画像・HTMLを本リポジトリへ転載していない。

### 観察事実

- [SmartHR 無料トライアル](https://smarthr.jp/signup/) は「15日間無料トライアル」を具体的な次行動として示し、対象機能を列挙している。[料金ページ](https://smarthr.jp/pricing/) は無料期間とコスト削減シミュレーターへの導線を示す。
- [クラウドサイン料金ページ](https://www.cloudsign.jp/price/) はプラン別の対象、月額、送信単価、申込み／資料ダウンロードを同じページで示す。
- 両サイトとも、抽象的なブランドコピーだけで終わらず、訪問者が次に判断するための期間・価格・対象機能・CTAを公開している。

### 推測・評価仮説

- 具体的な価格・期間・対象機能をファーストビュー付近で答える生成物は、汎用的な「お問い合わせ」だけの生成物より参照サイトに近づく可能性がある。
- スメルを減らしただけでは良いデザインとは限らない。静的検査の点数に加え、モデル名を伏せたスクリーンショット評価で情報階層・ブランド適合・操作理解を採点する必要がある。

## 再現手順

```powershell
node tools/x0102-llm-ui-smells-benchmark.mjs probe
node tools/x0102-llm-ui-smells-benchmark.mjs prepare --out outputs/X-0102-llm-ui-smells/run-YYYYMMDD
```

`manifest.json` の42ジョブを各 `modelId` へ渡し、返った単一HTMLを各 `output` に保存する。アプリや自動化から実行する場合も `tools/llm-ask.mjs --provider openrouter --model <modelId> --no-fallback` 相当とし、Claude API・Claudeモデル・Claudeへの自動フォールバックを使わない。

参照HTMLを取得して保存する場合は公開条件とrobotsを再確認し、公開成果物へ転載しない。HTMLが揃った後に採点する。

```powershell
node tools/x0102-llm-ui-smells-benchmark.mjs score --out outputs/X-0102-llm-ui-smells/run-YYYYMMDD
```

`results.json` はモデル×対象ごとに control と negative の点差を出す。欠けたペアは改善値を `null` とし、「実測済み」にしない。

## 採点基準

機械検査はカード入れ子、CSSグラデーション、ガラスモーフィズム、空疎なコピー、絵文字、汎用CTA、装飾eyebrow、偽テレメトリ、`lang="ja"`・ランドマーク・フォーカススタイル欠落を減点する。人手のブラインド評価では次を各5点で採点する。

1. 情報階層: 価格・期間・対象・次行動が迷わず読める。
2. ブランド適合: 日本のB2B SaaS／オージャストの業務に合う。
3. 根拠の誠実さ: 未提供の実績・顧客名・引用を作らない。
4. 操作理解: CTAが押した後の行動を説明する。
5. 非テンプレ性: 禁止項目の代わりに別の単調な型へ収束していない。

## 資産

- `config/x0102-llm-ui-smells.json`: 実物確認済みモデルID、対象、参照URL。
- `prompts/x0102-llm-ui-smells-negative.md`: public-domain資料から変換した共通ネガティブブロック。
- `tools/x0102-llm-ui-smells-benchmark.mjs`: モデル再確認、42ジョブ準備、採点。
- `tools/x0102-llm-ui-smells-benchmark.test.mjs`: モデル契約、Claude不使用、対照比較、未実測表示の回帰テスト。

既存の X-0114／X-0124／X-0158 は調査と片群ベンチの先行資産として残し、今回のX-0102はモデルIDの実物確認と control/negative の対比較を追加した。
