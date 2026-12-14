## 変更内容

Arize AI が公開したプロンプトキャッシュベンチマーク記事の実測データを抽出した AI ニュース文書を作成。

### docs/ai-news-x0002-prompt-cache-benchmark-arize.md（新規）
- DeepSeek V4 Pro / GLM 5.3 Prime / GPT-6.1 Sol / Claude Opus 5.5 の4モデル比較
- キャッシュ再利用率: 77.7%（GPT）〜93.6%（DeepSeek）／コスト: $1.17（DeepSeek）〜$14.63（Opus）
- 「高キャッシュ再利用率 ≠ 低コスト」の実証データ（出力トークン量と単価が支配的）
- 会話長別のキャッシュ再利用率推移表
- オージャストへの示唆・X-0037との関係整理

### docs/ai-news-x0037-prompt-cache-cheap-routing.md（更新）
- 参考文献に Arize benchmark への参照リンクを追加

## 検証
- `tools/ai-news-triage.test.mjs` 通過済み
- 新規ファイルのみ、既存テストに影響なし

🤖 Generated with [Claude Code](https://claude.com/claude-code)