# AIニュース提案 X-0052: Google Search Console 生成AIパフォーマンスレポートでページ別クリックを計測する

## 問題

AIによる概要（AI Overviews）やAIモードからのクリックを把握したいが、Search Console の通常のパフォーマンスレポートではAI経由のクリックと通常検索のクリックが混在しており、**AIが自社サイトのどのページを引用し、ユーザーがどこをクリックしているか**を分離して見ることができない。

## 解決策: 生成AIパフォーマンスレポートの活用

2026年12月1日、Google は Search Console の**生成AIパフォーマンスレポートにクリック数とCTRを追加**するアップデートを発表した。これにより、AI Overviews と AI モード経由でのクリック数を**ページ別に計測**できるようになった。

### レポートの開き方

1. Search Console を開く
2. 左メニューの「検索パフォーマンス」横の `∨` をクリック
3. **「生成AI」** を選択
4. 指標を「合計クリック数」に切り替え
5. **「ページ」タブ** でURLごとのクリック数・表示回数・CTRを確認

### 通常レポートとの比較・エクスポート

| 方法 | 手順 | 特徴 |
|------|------|------|
| **比較ビュー** | 検索パフォーマンス → 検索タイプ「比較」→「Web vs. 生成AI」 | Search Console 画面上で直接比較可能。エクスポートも可 |
| **CSVエクスポート手動結合** | 両レポートをCSV出力し、URLをキーにVLOOKUP結合 | 柔軟な分析が可能。月別の推移も追跡できる |

エクスポートデータでは「~」や「-」が「0」として出力される点に注意。

### 確認できる指標（2026年12月アップデート後）

| 指標 | 内容 |
|------|------|
| クリック数 | AI Overviews / AIモードのリンクがクリックされた回数 |
| 表示回数（インプレッション） | 自社リンクがAI回答に表示された回数 |
| CTR | クリック数 ÷ 表示回数 |
| クエリグループ | どのような話題で自社が引用されたか（個別クエリは非公開） |
| インプレッションシェア | その話題のAI回答全体における自社の表示割合（順次提供） |

### ディメンション

- **ページ**（URL単位）
- **国**
- **日付**
- **デバイス**
- **検索タイプ**: ウェブ（テキストベース）/ ウェブ（マルチモーダル）

### 注意点

- **AI Overviews と AI モードは合算**され、分離不可
- **ChatGPT / Gemini アプリ / Perplexity など Google 検索以外のAIは対象外**
- 通常のパフォーマンスレポートのクリック数にはAI経由のクリックも含まれているため、**二重計上に注意**
- 個別の検索語はプライバシーのため非公開（クエリグループで代替）
- ページ単位の合計とプロパティ全体の合計は一致しない場合がある

## オージャストでの適用

### 現状の課題

オージャストサイトのブース事例ページがAI Overviews でどの程度引用されているかを把握できていない。事例ページは画像主体になりがちで、AIが引用しやすいテキスト情報が不足している。

### 実践手順

1. **現状測定**: 生成AIパフォーマンスレポートで過去28日間のAIクリック数をページ別にCSV出力
2. **通常レポートと比較**: 同じ期間の通常検索パフォーマンスレポートと突き合わせ、AIシェア（AIクリック ÷ 全クリック）をページごとに算出
3. **改善対象の特定**: AI表示回数が多いがクリックが少ないページ、または表示回数が伸びているページを優先
4. **コンテンツ補強**: AIに引用されやすいよう、以下の要素を追加
   - 冒頭50〜100文字で「このページは何か」を直接回答
   - 数値入りの実績（制作実績○社、施工面積○㎡など）
   - FAQセクション（FAQPageスキーマ付き）
   - ブース種類・費用・制作期間の早見表
   - 構造化データ（Organization / Service / Event / FAQPage）
5. **再測定**: 1ヶ月後に同じ手順で測定し、改善前後のAIクリック数を比較

### AI引用を増やすためのコンテンツ補強ポイント

| 施策 | 効果 | 優先度 |
|------|------|--------|
| 冒頭に核心情報（誰・何・いくら・期間）をテキストで記載 | AIが冒頭50〜100文字を引用しやすい | ★★★ |
| FAQセクションの追加（質問＋回答ペア） | FAQPageスキーマで引用率約41%（HowToの約22%を上回る） | ★★★ |
| 数値実績の明示（施工面積・制作実績社数） | E-E-A-T強化、引用の信頼性 | ★★ |
| Eventスキーマの実装（ブース出展情報） | AIがイベント情報として認識 | ★★ |
| 3ヶ月以上の未更新ページをリライト | 情報鮮度が引用率に影響 | ★★ |
| 画像内テキストを全てテキスト化 | AIは画像内テキストを読めない | ★★ |
| 定義文の統一と言い換えの排除 | エンティティの一貫性で引用率向上 | ★ |

### 測定サイクル（推奨）

- **週次**: 生成AIパフォーマンスレポートで表示回数の変化を確認
- **月次**: クリック数を含むCSVをエクスポートし、前月比を記録
- **四半期**: コンテンツ補強の効果を総合評価し、次の改善策を決定

## 出典

- Google Search Central Blog: [Deeper insights into your Search generative AI and property group performance](https://developers.google.com/search/blog/2026/12/search-generative-ai-insights)（2026年12月1日）
- Google 公式ブログ: [生成AIパフォーマンスレポート初回リリース](https://developers.google.com/search/blog/2026/06/gen-ai-performance-reports)（2026年6月）
- Search Console ヘルプ: [生成 AI パフォーマンス レポート](https://support.google.com/webmasters/answer/16984139?hl=ja)
- Search Engine Land: [Google Search Console adds AI click data, query groups, impression share & more](https://searchengineland.com/google-search-console-adds-ai-click-data-query-groups-impression-share-more-503204)
- LLMO Navi: [展示会ページがAI Overviewsに引用されるための6要件](https://www.llmo-navi.com/articles/llmo-study/exhibition-page-ai-overview-optimization)
- LLMOランド: [FAQPageスキーマの実装｜AIに引用されるFAQの作り方](https://llmo-land.com/articles/llmo-strategy/faq-schema)
- LLMOランド: [イベントページがAIに拾われる書き方](https://llmo-land.com/articles/llmo-strategy/event-page-ai-citation)
- 4qualia: [AIに引用される事例ページの作り方](https://service.4qualia.co.jp/column/case-study-content-eeat-aio/)
- ZESTAメディア: [LLMOに効く構造化データ実装ガイド](https://zesta-ai.jp/media/llmo-structured-data)
- AISAKUマガジン: [生成AIに正しく引用されるサイトの作り方](https://aisaku.ai/llmo-guideline)