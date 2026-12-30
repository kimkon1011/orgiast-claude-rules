# X-0213: LLMO向け自社サイト改修の4点

> AIニュース提案 — 2026-12-23

## 概要

LLMO（LLM最適化）の観点から、自社サイトをAI検索エンジン（ChatGPT/Gemini/Perplexity/Claude）に認識されやすくするための4つの改修ポイントを提案する。投稿実例をもとに、H1最適化・H2分割・構造化データ・AIクローラー許可の4点を、株式会社オージャストの自社サイトに適用する実践ガイドとしてまとめる。

### なぜ今LLMO向けサイト改修が必要か

AI検索エンジンはウェブサイトを以下のように評価する:

1. **ページタイトルと見出し構造** — ページ全体の主題をH1→H2→H3の階層で理解する
2. **情報の構造化** — 所在地・営業時間などの基本情報は構造化データ（JSON-LD）が最も確実に伝わる
3. **アクセス可能性** — AIクローラー（GPTBot/Gemini/Claude等）がアクセスできなければ、そもそも評価対象にならない
4. **具体的なキーワード** — 「地域＋業種」の組み合わせがAIの回答に引用されやすい

以下、4つの改修ポイントを詳細に解説する。

---

## 1. 最上位H1を「地域名＋業種」形式へ最適化

### 問題

多くの企業サイトのトップページH1は:
- 「株式会社○○のホームページへようこそ」
- 「○○のサービスサイト」
- ブランド名だけ

これらはAI検索エンジンにとって「このサイトが何を・どこで提供しているか」が一瞬で判断できない。

### 解決: 「地域名＋業種」のH1

AI検索エンジンが「東京 展示会ブース制作 おすすめ」と聞かれたとき、以下のH1を持つサイトを優先的に引用する:

```
良い例:
  H1: 東京の展示会ブース制作なら株式会社オージャスト | 全国7拠点対応

悪い例:
  H1: 株式会社オージャスト
```

**理由**: AI検索エンジンは検索クエリとページのH1を意味的にマッチングする。「東京」「展示会ブース制作」という語がH1に含まれていることで、該当クエリへの関連性が高いと判断される。

### 実装のコツ

- **H1は1ページに1つだけ** — 複数H1はAIの理解を混乱させる
- **冒頭に地域名を置く** — 「東京の展示会ブース制作」のように地域＋サービスを先頭に
- **文字数は30〜40文字** — 短すぎると具体性が不足、長すぎると重要キーワードが分散
- **ブランド名は末尾** — 「なら株式会社オージャスト」のように、冒頭のキーワードを補強する位置に

### ページ別H1設計例

| ページ | H1 |
|--------|-----|
| トップ | 東京の展示会ブース制作なら株式会社オージャスト |
| サービス | 展示会ブースのデザイン・制作・施工・撤去まで一貫対応 |
| 会社概要 | 株式会社オージャスト — 東京・墨田区の展示会ブース制作会社 |
| 実績 | 展示会ブース制作実績200件以上 | 大手企業の事例紹介 |
| お問い合わせ | 展示会ブース制作の無料相談・お見積り |

---

## 2. 事業内容ページにサービス単位で9つのH2を設計・分割

### 問題

事業内容（サービス）ページが「サービスのご案内」のような1枚ページで、すべてのサービスがダラダラと並んでいる場合、AI検索エンジンは「この会社の具体的なサービスは何か」を正確に抽出できない。

### 解決: 9つのH2でサービスを分割

AI検索エンジンが見出しを構造化して読むことを前提に、サービスを1つずつH2で区切る。9つという数字には以下の根拠がある:

- **Googleの調査**: 見出し数が9〜12のページは検索上位に表示されやすい
- **AIの読み取り単位**: 1つのH2セクションはAIのコンテキストウィンドウ内で1つの「情報ブロック」として扱われる
- **網羅性**: 主要サービスを9つに分類すれば、ほぼ全ての業種でカバーできる

### 株式会社オージャストの9つのH2設計例

```
H1: 展示会ブースのデザイン・制作・施工・撤去まで一貫対応

H2: 展示会ブースの企画・コンセプト設計
H2: 展示会ブースのデザイン・3Dプレビュー
H2: 展示会ブースの制作・施工
H2: 展示会ブースの撤去・保管・リユース
H2: サステナブル展示会「Reブース」
H2: イベント企画・運営（社内イベント・キックオフ）
H2: カスタム照明設計・演出
H2: 全国7拠点の展示会施工対応
H2: 短期間納品・緊急対応
```

### 各H2セクションに含めるべき要素

1. **サービス名**（H2に含める）
2. **サービスの説明**（100〜200文字）
3. **具体的な提供内容**（箇条書き）
4. **料金目安**（あれば）
5. **実績や事例へのリンク**
6. **CTA（問い合わせボタン）**

### 実装の注意点

- **H2は意味のある単位で分割** — 単なる文字数稼ぎの分割は逆効果
- **各H2セクションは独立して読める内容に** — AIがH2だけを引用することもある
- **H3/H4も適切に使う** — H2の下に詳細をH3で展開する階層構造が理想的
- **同一ページにまとめる** — 別ページに分割するとクローラーの負荷が増える

---

## 3. 所在地・営業時間・提供サービスを構造化データで実装

### 問題

多くの企業サイトは会社基本情報をHTMLのテキストで書いているだけ。AI検索エンジンはテキストから意味を抽出する必要があり、誤解や抜けが発生する。

### 解決: JSON-LD構造化データ

構造化データ（Schema.orgのJSON-LD形式）を使うことで、AI検索エンジンに以下の情報を確実に伝えられる:

```json
{
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  "name": "株式会社オージャスト",
  "description": "展示会ブース制作・施工、イベント企画運営",
  "url": "https://orgiast.jp",
  "telephone": "0120-487-121",
  "email": "info@orgiast.jp",
  "foundingDate": "2006-04",
  "numberOfEmployees": "30",
  "areaServed": ["東京", "大阪", "名古屋", "福岡", "仙台", "札幌", "広島"],
  "address": [
    {
      "@type": "PostalAddress",
      "name": "東京本社",
      "streetAddress": "墨田区横網2-10-3 1F",
      "addressLocality": "東京都",
      "postalCode": "130-0015",
      "addressCountry": "JP"
    },
    {
      "@type": "PostalAddress",
      "name": "大阪本社",
      "streetAddress": "大阪市東成区深江北2-15-24 東邦ビル212",
      "addressLocality": "大阪府",
      "postalCode": "537-0001",
      "addressCountry": "JP"
    }
  ],
  "openingHoursSpecification": [
    {
      "@type": "OpeningHoursSpecification",
      "dayOfWeek": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
      "opens": "09:00",
      "closes": "18:00"
    }
  ],
  "sameAs": [
    "https://twitter.com/origiast",
    "https://www.facebook.com/origiast"
  ],
  "hasOfferCatalog": {
    "@type": "OfferCatalog",
    "name": "展示会ブース制作サービス",
    "itemListElement": [
      {"@type": "Offer", "itemOffered": {"@type": "Service", "name": "展示会ブースデザイン"}},
      {"@type": "Offer", "itemOffered": {"@type": "Service", "name": "展示会ブース制作"}},
      {"@type": "Offer", "itemOffered": {"@type": "Service", "name": "展示会ブース施工"}},
      {"@type": "Offer", "itemOffered": {"@type": "Service", "name": "展示会ブース撤去"}},
      {"@type": "Offer", "itemOffered": {"@type": "Service", "name": "イベント企画運営"}},
      {"@type": "Offer", "itemOffered": {"@type": "Service", "name": "サステナブルブース Reブース"}},
      {"@type": "Offer", "itemOffered": {"@type": "Service", "name": "展示会用照明設計"}}
    ]
  }
}
```

### 構造化データを入れるべき場所

| 場所 | 推奨スキーマ | 必須項目 |
|------|-------------|---------|
| トップページ | `LocalBusiness` + `OfferCatalog` | 会社名・所在地・電話番号・サービス一覧 |
| 会社概要 | `LocalBusiness` + `Organization` | 設立年・従業員数・事業内容 |
| サービスページ | `Service` + `OfferCatalog` | サービス名・説明・料金・対象地域 |
| お問い合わせ | `ContactPoint` | 電話・メール・営業時間 |
| ブログ・記事 | `Article` / `BlogPosting` | 見出し・公開日・著者 |

### 構造化データのテスト方法

1. **Google リッチリザルトテスト**: https://search.google.com/test/rich-results
2. **Schema.org Validator**: https://validator.schema.org/
3. **Google Search Console**: 「拡張機能」レポートで構造化データのエラーを確認

---

## 4. サーバーでAIクローラー遮断がないか精査

### 問題

AI検索エンジンのクローラー（GPTBot、Google-Extended、Claude-Web等）が `robots.txt` やサーバー設定で誤ってブロックされているケースが多い。

### 確認すべきポイント

#### 4.1 robots.txt の確認

`https://自社サイト.com/robots.txt` にアクセスして確認:

```
# 良い例: AIクローラーを許可
User-agent: GPTBot
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: Claude-Web
Allow: /

User-agent: *
Allow: /
Disallow: /admin/
Disallow: /wp-admin/
```

```
# 悪い例: AIクローラーをブロック（特にGPTBot）
User-agent: GPTBot
Disallow: /

User-agent: *
Allow: /
```

**注意**: `Disallow: /` はクローラー全体をブロックする。特定のAIクローラーのみブロックする設定になっていないか確認する。

#### 4.2 AIクローラーのUser-Agent一覧

| クローラー名 | User-Agent | 提供元 |
|-------------|-----------|--------|
| GPTBot | `GPTBot` | OpenAI |
| Google-Extended | `Google-Extended` | Google |
| Claude-Web | `Claude-Web` | Anthropic |
| CCBot | `CCBot` | Common Crawl |
| PerplexityBot | `PerplexityBot` | Perplexity |
| FacebookBot | `FacebookBot` | Meta |

#### 4.3 .htaccess / nginx 設定の確認

Apache `.htaccess` や nginx 設定でIPブロックやUser-Agent拒否が行われていないか確認する。

```apache
# 確認すべき: AIクローラーを誤ってブロックしていないか
RewriteCond %{HTTP_USER_AGENT} (GPTBot|Claude-Web) [NC]
RewriteRule .* - [F,L]  # ← これがあるとブロックされている
```

#### 4.4 Cloudflare / WAF 設定の確認

CloudflareやAWS WAFを使っている場合、ボット対策ルールでAIクローラーが誤検知されていないか確認する:
- Cloudflare: 「Security → Bots」でボットスコアを確認
- スコアが低い（=ボット判定）場合、AIクローラーがブロックされている可能性
- 「Allow Known Bots」設定を有効にする

#### 4.5 実際にAIに聞いて確認する

最も簡単な確認方法:

```
ChatGPT / Gemini / Perplexity で以下を質問:

「株式会社オージャストの事業内容を教えてください」
「https://orgiast.jp にはどんなサービスがありますか」
```

AIが「申し訳ありません、その情報にはアクセスできません」と答えた場合、クローラーがブロックされている可能性が高い。

---

## 実践: 株式会社オージャスト向けチェックリスト

### Phase 1: 現状調査（30分）

- [ ] 現在のトップページH1を確認
- [ ] 現在の事業内容ページの見出し構造を確認（H2の数と内容）
- [ ] 構造化データの有無をGoogleリッチリザルトテストで確認
- [ ] robots.txt でAIクローラーの許可/拒否を確認
- [ ] .htaccess / nginx設定でブロックがないか確認
- [ ] Cloudflareのボット設定を確認

### Phase 2: H1最適化（15分）

- [ ] トップページH1を「東京の展示会ブース制作なら株式会社オージャスト | 全国7拠点対応」に変更
- [ ] サービスページH1を「展示会ブースのデザイン・制作・施工・撤去まで一貫対応」に変更
- [ ] 会社概要ページH1を「株式会社オージャスト — 東京・墨田区の展示会ブース制作会社」に変更
- [ ] 全ページのH1が1つだけであることを確認

### Phase 3: H2設計（30分）

- [ ] 事業内容ページを9つのH2に分割
- [ ] 各H2セクションに100〜200文字の説明文を配置
- [ ] 各H2セクションにCTA（問い合わせリンク）を設置
- [ ] H2→H3の階層構造が適切か確認

### Phase 4: 構造化データ実装（30分）

- [ ] トップページにLocalBusiness JSON-LDを追加
- [ ] 会社概要ページにOrganization JSON-LDを追加
- [ ] サービスページにOfferCatalog JSON-LDを追加
- [ ] お問い合わせページにContactPoint JSON-LDを追加
- [ ] Googleリッチリザルトテストでエラーがないか確認

### Phase 5: AIクローラー確認（15分）

- [ ] robots.txt で全AIクローラーが許可されていることを確認
- [ ] .htaccess / nginxにブロック設定がないことを確認
- [ ] Cloudflareのボット設定を確認（既知のボットを許可）
- [ ] 実際にChatGPT/Gemini/Perplexityで自社サイトの内容を質問して確認

---

## 期待効果

| 指標 | 目標 | 測定方法 |
|------|------|---------|
| AI検索での引用回数 | +50〜100% | ChatGPT/Gemini/Perplexityで定期的に確認 |
| オーガニック検索流入 | +20〜30% | Google Search Console |
| 構造化データ表示 | リッチリザルトの表示 | Google リッチリザルトテスト + Search Console |
| ローカル検索順位 | TOP3入り | 地域＋業種で検索して確認 |
| AIクローラーアクセス | 全クローラー許可 | robots.txt + 実機確認 |

---

## 技術的補足

### JSON-LDの設置方法

構造化データは `<head>` タグ内か `</body>` 直前の `<script type="application/ld+json">` タグ内に設置する:

```html
<head>
  <!-- 他のメタタグ -->
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "name": "株式会社オージャスト",
    ...
  }
  </script>
</head>
```

### WordPressの場合

- **All in One SEO (AIOSEO)**: 「Schema」タブからLocalBusinessを選択して入力
- **Yoast SEO**: 「Search Appearance → Schema」からOrganization/LocalBusinessを選択
- **Rank Math**: 「Schema (Structured Data)」からLocalBusinessを選択

### カスタムHTMLサイトの場合

- 各ページのHTMLに直接JSON-LDスクリプトを埋め込む
- Google Tag Manager経由で挿入する方法もある（CMSがない場合）
- テンプレートエンジンを使っている場合、共通ヘッダー/フッターに設置

---

## 関連提案

- [X-0218](20261223-x0218-gbp-description.md): LLMでGoogleビジネスプロフィール説明を750文字埋めてローカルSEO強化
- [X-0215](20261223-x0215-llmo-unique-experience.md): LLMOで独自体験を書き商品へ誘導
- [X-0191](ai-news-x0191-semrush-llmo.md): Semrush LLMO 8施策
- [X-0099](20261217-x0099-geo-ai-search-8steps.md): GEO/AI検索でサイト言及を増やす8ステップ
- [X-0214](20261223-x0214-gsc-long-query-context.md): GSC長文クエリで文脈全体コンテンツ作成
- [X-0143](20261222-x0143-grok-website-instructions.md): Grok Botへの10項目ウェブサイト指示 — イベントページSEOとAI最適化