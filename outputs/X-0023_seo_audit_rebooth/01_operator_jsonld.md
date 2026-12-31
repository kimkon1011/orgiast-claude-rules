# 01 運営者JSON-LD構造化データ

## 現状

**JSON-LD構造化データが全ページに存在しない。**

- トップページ・実績ページ・コラムページ・会社情報ページのいずれにも `<script type="application/ld+json">` が見つからない。
- All in One SEO 4.9.9 がインストールされているが、構造化データの出力設定が有効になっていない可能性が高い。

## 影響

- Googleのリッチリザルト（組織情報・パンくずリスト）に表示されない
- AI検索（SearchGPT・AI Overviews）でのコンテキスト理解が弱い
- ナレッジパネルとの連携ができない

## 推奨対応

### A案: AIOSEOの構造化データ設定を有効にする（簡単・推奨）

All in One SEO → 外観 → スキーママークアップ で以下を有効にする:
- Organization（組織）
- WebSite（Webサイト）
- BreadcrumbList（パンくずリスト）
- 記事ページで Article / NewsArticle

### B案: 子テーマの functions.php に直接追加（カスタム）

以下のJSON-LDを全ページの `<head>` 内に出力するコードを追加する。

```php
// functions.php に追加
function rebooth_add_schema_org() {
    // Organization
    $org = [
        '@context' => 'https://schema.org',
        '@type' => 'Organization',
        'name' => '株式会社オージャスト',
        'alternateName' => 'Reブース',
        'url' => 'https://rebooth.co.jp/',
        'logo' => 'https://rebooth.co.jp/wp-content/uploads/2026/05/logo-dark.svg',
        'description' => 'デザイン性と再利用性を両立する再利用可能な展示会ブース',
        'address' => [
            '@type' => 'PostalAddress',
            'addressLocality' => '大阪市',
            'addressRegion' => '大阪府',
            'addressCountry' => 'JP'
        ],
        'contactPoint' => [
            '@type' => 'ContactPoint',
            'telephone' => '+81-6-XXXX-XXXX',  // TO CONFIRM: 正しい電話番号
            'contactType' => 'customer service',
            'availableLanguage' => ['Japanese']
        ],
        'sameAs' => [
            // TO CONFIRM: 公式SNSアカウントがあれば追加
        ]
    ];
    echo '<script type="application/ld+json">' . json_encode($org, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . '</script>' . "\n";

    // WebSite（サイト全体の検索アクション）
    $website = [
        '@context' => 'https://schema.org',
        '@type' => 'WebSite',
        'name' => 'Reブース｜再利用できる展示会ブース',
        'url' => 'https://rebooth.co.jp/',
        'potentialAction' => [
            '@type' => 'SearchAction',
            'target' => [
                '@type' => 'EntryPoint',
                'urlTemplate' => 'https://rebooth.co.jp/?s={search_term_string}'
            ],
            'query-input' => 'required name=search_term_string'
        ]
    ];
    echo '<script type="application/ld+json">' . json_encode($website, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . '</script>' . "\n";
}
add_action('wp_head', 'rebooth_add_schema_org', 1);

// パンくずリスト（トップページ以外）
function rebooth_breadcrumb_ld() {
    if (is_front_page()) return;
    $items = [
        ['@type' => 'ListItem', 'position' => 1, 'name' => 'ホーム', 'item' => 'https://rebooth.co.jp/']
    ];
    if (is_singular('works')) {
        $items[] = ['@type' => 'ListItem', 'position' => 2, 'name' => '実績', 'item' => 'https://rebooth.co.jp/works-top/'];
        $items[] = ['@type' => 'ListItem', 'position' => 3, 'name' => get_the_title(), 'item' => get_permalink()];
    } elseif (is_singular('post')) {
        $items[] = ['@type' => 'ListItem', 'position' => 2, 'name' => 'コラム', 'item' => 'https://rebooth.co.jp/column/'];
        $items[] = ['@type' => 'ListItem', 'position' => 3, 'name' => get_the_title(), 'item' => get_permalink()];
    } else {
        $items[] = ['@type' => 'ListItem', 'position' => 2, 'name' => get_the_title(), 'item' => get_permalink()];
    }
    $bc = [
        '@context' => 'https://schema.org',
        '@type' => 'BreadcrumbList',
        'itemListElement' => $items
    ];
    echo '<script type="application/ld+json">' . json_encode($bc, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . '</script>' . "\n";
}
add_action('wp_head', 'rebooth_breadcrumb_ld', 2);
```

## TO CONFIRM

- [ ] 会社の正式所在地（郵便番号含む）
- [ ] 代表電話番号
- [ ] 公式SNSアカウント（X/Twitter, Facebook, Instagram, YouTube など）
- [ ] ロゴ画像のURLが正しいか（`logo-dark.svg` で問題ないか）