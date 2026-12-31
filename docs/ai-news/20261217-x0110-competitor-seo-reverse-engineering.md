# X-0110: 競合SEO逆エンジニアリングプロンプト — 展示会ブース制作サイト向け

> **観測日**: 2026-12-17

---

## 1. 概要

競合サイトのSEO戦略を逆エンジニアリングするプロンプトテンプレート集。キーワード・コンテンツ・トピカルオーソリティ・テクニカルSEO・バックリンク・プログラマティックSEO・SERP/AI検索・収益化・競争優位の10項目を分析し、50機会の優先テーブル、即時作成10ページ、最適化10ページ、追求バックリンク10、プログラマティック5、競争優位3、30/60/90日計画を出力する。

**出典**:
- Compassy「競合サイトを丸ごと解剖するプロンプトレシピ」: https://compassy.io/recipes/competitor-teardown/
- チャプロAI「SEO競合分析と新規視点発見プロンプト」: https://chapro.jp/prompt/55476
- 47 Claude AI SEO Prompts (2026): https://kulbhushanpareek.com/blog/47-claude-ai-seo-prompts-that-fix-every-seo-problem
- Mejba「Competitor Backlink & Content Gap Analyzer」: https://www.mejba.me/prompts/competitor-backlink-content-gap-analyzer
- Sanadigital「Advanced SEO Prompt」: https://sanadigital.agency/blog/advanced-seo-prompt-expert-analysis-for-competitive-edge/
- Compassy「イベント集客に使える情報を集めるプロンプト」: https://compassy.io/recipes/auto-20260730-1c368e/

---

## 2. プロンプトテンプレート集

### 2.1 競合サイト一括解剖プロンプト（Compassy式）

```
あなたはSEOアナリストです。以下の競合サイトのURLを分析し、10項目の観点から詳細レポートを作成してください。

【自社サイト】https://www.orgiast.jp
【競合サイトURL】{{競合URL1}}, {{競合URL2}}, {{競合URL3}}, {{競合URL4}}, {{競合URL5}}

以下の10項目を分析してください：

1. キーワード戦略: 各競合が狙っている主要キーワードとその意図
2. コンテンツ構成: トップページ・サービスページ・事例ページの情報設計
3. トピカルオーソリティ: カバーしているトピッククラスターとその網羅度
4. テクニカルSEO: サイト構造・内部リンク・スキーママークアップ
5. バックリンクプロファイル: 被リンク元ドメイン・アンカーテキスト分布
6. プログラマティックSEO: 動的ページ生成・フィルター機能の有無
7. SERP/AI検索: AI Overviews・ChatGPT引用の有無
8. 収益化戦略: 見積依頼導線・料金表示・問合せ誘導
9. 競争優位: 各社の独自の強み・差別化要素
10. ギャップ: 自社に足りない要素・競合にない自社の強み

出力形式：
- 各項目の分析（箇条書き）
- 50機会の優先テーブル（即効性×影響度マトリクス）
- 即時作成10ページのタイトル一覧
- 最適化10ページのURL＋改善ポイント
- 追求バックリンク10の候補
- プログラマティックSEO5機会
- 競争優位3つ
- 30/60/90日実行計画
```

### 2.2 競合コンテンツ戦略逆エンジニアリング（47 Prompts #37）

```
Analyze [competitor_url]'s content strategy and reverse-engineer it:

1. Content cluster mapping:
   - What pillar pages do they have?
   - What subtopics do they cover in each cluster?
   - What is their internal linking structure?

2. Content format analysis:
   - What formats perform best (blog posts, guides, case studies, videos)?
   - What is their publishing frequency?
   - What is their content depth (word count, media usage)?

3. Keyword targeting:
   - What keywords drive their organic traffic?
   - What is their keyword difficulty profile?
   - What featured snippets do they own?

4. Content gaps:
   - What topics are they NOT covering that they should?
   - What questions are unanswered in their content?
   - What content types are missing?

Output: Content strategy blueprint with replication recommendations.
```

### 2.3 バックリンク＆コンテンツギャップ分析（Mejba式）

```
Analyze [competitor_count] competitors in [niche].

Competitors: [competitor1_url], [competitor2_url], [competitor3_url]

For each competitor:
1. Top 20 performing pages (organic traffic estimate)
2. Keywords they rank for that we don't (grouped by topic cluster)
3. Content format breakdown (tutorials, comparisons, listicles, case studies)
4. Backlink profile comparison:
   - Domain authority
   - Top 20 referring domains
   - Anchor text distribution
   - Link velocity (last 6 months)
5. 50 link opportunities (guest posts, directories, mentions)
6. Featured snippet ownership analysis

Output: Prioritized action plan with quick wins (<1 month), medium (1-3 months), long-term (3-6 months).
```

### 2.4 イベント集客特化プロンプト（Compassy式）

```
あなたは展示会・イベント業界のSEO専門家です。
以下のキーワードについて、イベント集客の観点から分析してください。

キーワード: 展示会ブース 制作, イベントブース デザイン, 展示会出展 準備, ブース施工 会社

分析項目:
1. 各キーワードの検索ボリュームとトレンド
2. 上位10位のSERP分析（ページタイプ・ドメイン権威・コンテンツ形式）
3. 上位ページの見出し構成パターン（共通H2・独自H2・不足論点）
4. AI Overviewsの表示有無と引用元
5. 狙い目のロングテールキーワード候補
6. 即時作成すべきコンテンツ案（タイトル・構成案付き）
```

### 2.5 AI引用分析プロンプト（X-0105連携）

```
あなたはAEO（AI Engine Optimization）アナリストです。

業界: 展示会ブース制作・イベント企画
自社サイト: https://www.orgiast.jp
競合サイト: フジヤ(https://fujiya.co.jp), 博展(https://hakutent.co.jp), スーパーペンギン(https://superpenguin.co.jp)

以下の観点からAI引用状況を分析してください:

1. ChatGPT/Gemini/AI Overviewsが「展示会ブース制作 おすすめ」と答えた時に引用する企業とその理由
2. 各競合のどのページが引用されているか（公式サイト・比較メディア・プレスリリース）
3. 自社が引用されていない原因の推定
4. AI引用を獲得するための優先アクション10項目
5. 各アクションの実装難易度と期待効果（即効性×影響度マトリクス）
```

---

## 3. オージャスト適用の優先順位

| 優先度 | プロンプト | 目的 | 期待効果 |
|:-----:|-----------|------|---------|
| ★★★ | 2.1 競合一括解剖 | 自社と競合5社の全体比較 | SEO戦略全体の方向性 |
| ★★★ | 2.4 イベント集客特化 | 展示会キーワードのSERP分析 | コンテンツ制作の優先順位 |
| ★★ | 2.5 AI引用分析 | AI引用ギャップの定量把握 | AEO施策の根拠データ |
| ★★ | 2.2 コンテンツ戦略逆工学 | 競合のコンテンツ設計を詳細解析 | コンテンツクラスター設計 |
| ★ | 2.3 バックリンク分析 | 被リンク機会の発掘 | 外部シグナル強化 |

---

## 4. 30/60/90日計画

### 30日（即時実行）
1. 競合5社の選定（フジヤ・博展・スーパーペンギン・ボックス・ワン・ストラーツ）
2. プロンプト2.1を実行し全体像を把握
3. プロンプト2.4で展示会キーワードのSERPを分析
4. 即時作成10ページのリスト作成

### 60日（コンテンツ制作）
1. プロンプト2.2で各競合のコンテンツ戦略を詳細分析
2. 不足しているトピッククラスターを特定
3. 10ページのコンテンツ作成開始
4. 既存ページ10ページの最適化

### 90日（外部対策）
1. プロンプト2.3でバックリンク機会を分析
2. 比較メディアへの掲載依頼
3. PR TIMES記事の拡充
4. 効果測定（GSC + AI引用実測）

---

## 参考リンク
- [Compassy 競合解剖プロンプト](https://compassy.io/recipes/competitor-teardown/)
- [チャプロAI SEO競合分析プロンプト](https://chapro.jp/prompt/55476)
- [47 Claude AI SEO Prompts (2026)](https://kulbhushanpareek.com/blog/47-claude-ai-seo-prompts-that-fix-every-seo-problem)
- [Mejba Competitor Backlink Analyzer](https://www.mejba.me/prompts/competitor-backlink-content-gap-analyzer)
- [Sanadigital Advanced SEO Prompt](https://sanadigital.agency/blog/advanced-seo-prompt-expert-analysis-for-competitive-edge/)
- [X-0105 AI引用ソース調査](20261217-x0105-ai-citation-brand-share.md)
- [X-0111 AIワークフロー構築8ステップ](20261217-x0111-ai-workflow-8steps.md)