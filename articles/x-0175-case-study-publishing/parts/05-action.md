# 今すぐ始める事例掲載3ステップ

## アクション：今日から始められる具体的手順

### Step 1：既存事例の棚卸し（1日）

既存の制作事例をリストアップし、以下の情報を整理する：

- 案件名・企業名（了承確認）
- 施工日・会場・規模
- 写真（施工中・完成・全景・詳細）
- 顧客の声（了承取得）
- 具体的な成果（集客数・成約率など）
- 使用した素材・工法の特徴

### Step 2：AI向け情報の追加（3日）

各事例ページに以下を追加する：

- **ALTテキスト**: 日付・場所・企業・規模を含む具体的なALTを全画像に設定
- **冒頭2-4文の直接回答**: 「202X年X月、XX会場で施工したOO社のブース。ターゲット来場者数をXX%向上」
- **JSON-LD**: FAQPageスキーマ（「このブースの施工期間は？」「使用した素材は？」などのQ&A）
- **顧客の声**: blockquote要素でマークアップした引用コメント

### Step 3：構造化データの実装（1日）

WordPressのfunctions.phpに以下のJSON-LDを追加するコードを実装：

```
// 事例ページ用Articleスキーマ自動生成
function add_case_study_schema() {
  if (is_single() && has_category('works')) {
    echo '<script type="application/ld+json">{
      "@context": "https://schema.org",
      "@type": "Article",
      "headline": "' . get_the_title() . '",
      "datePublished": "' . get_the_date('c') . '",
      "description": "' . get_the_excerpt() . '",
      "image": "' . get_the_post_thumbnail_url() . '"
    }</script>';
  }
}
add_action('wp_head', 'add_case_study_schema');
```

### 継続的な改善サイクル

- **月次**: 新規案件が完了したら1週間以内に事例ページを公開
- **四半期**: AI検索での引用状況を確認し、引用されていない事例はALT・直接回答を改善
- **半年**: 事例ページの構造化データを最新のAI検索要件にアップデート
- **都度**: 顧客から了承を得られたタイミングで声を追加

### 効果測定指標

- AI検索での自社サイト引用回数（ChatGPT Search / Perplexity で確認）
- 事例ページからの問い合わせ数
- 事例ページの検索順位（該当キーワード）
- サイト全体のオーガニックトラフィック