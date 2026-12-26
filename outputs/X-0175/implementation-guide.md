# X-0175 AEO監査 実装ガイド

> 対象サイト: orgiast.jp（WordPress）, rebooth.co.jp（WordPress）
> 作業者: kim（WordPress管理画面 + FTPS操作が必要なため）

## 実施手順

### Step 1: robots.txt 更新（両サイト）— 5分

**orgiast.jp**: FTPSでサーバーに接続し、`/wp/robots.txt`（またはドキュメントルート）を直接編集。`AEO-AUDIT-REPORT.md` の修正案をコピーして上書き保存。

**rebooth.co.jp**: WordPress管理画面 → SEO（All in One SEO）→ ツール → robots.txt エディタ、または FTPS で直接編集。

### Step 2: Organization JSON-LD 注入 — 30分

**rebooth.co.jp**: WordPress管理画面 → 外観 → テーマファイルエディタ → functions.php に以下を追記:

```php
// X-0175: Organization JSON-LD（全ページ）
add_action('wp_head', function() {
    ?>
<script type="application/ld+json">
<?php echo file_get_contents(get_template_directory() . '/json-ld/organization.json'); ?>
</script>
    <?php
});
```

1. `/wp-content/themes/{現在のテーマ}/json-ld/` ディレクトリを作成
2. `organization-jsonld-rebooth.json` を `organization.json` としてアップロード
3. functions.php に上記コードを追記

**orgiast.jp**: 同様の手順。`organization-jsonld-orgiast.json` を使用。

### Step 3: FAQPage JSON-LD 注入（実績ページ）— 30分

rebooth.co.jp の実績一覧ページ（/works/）用:

```php
// X-0138: FAQPage JSON-LD（実績一覧ページ）
add_action('wp_head', function() {
    if (is_post_type_archive('works') || is_page('works')) {
        ?>
<script type="application/ld+json">
<?php echo file_get_contents(get_template_directory() . '/json-ld/faqpage-works.json'); ?>
</script>
        <?php
    }
});
```

`faqpage-jsonld-works.json` を `faqpage-works.json` としてアップロード。

### Step 4: 冒頭直接回答の追加 — 15分/ページ

各ページのWordPressエディタで、本文先頭に `front-loaded-answers.md` の該当文案を「見出しなし」で追加。

**rebooth.co.jp /works/**: 
- アーカイブページの説明文を追加する方法:
  - All in One SEO → 外観設定 → アーカイブの設定 → 投稿タイプ: works → 先頭の説明文
  - またはテーマの `archive-works.php` を編集

**orgiast.jp /event/**:
- カテゴリアーカイブの説明を設定

### Step 5: 個別実績ページのArticle JSON-LD — 各案件のテンプレート修正

個別の実績/works投稿にArticle JSON-LDを動的に生成するには、singleテンプレートに以下を追加:

```php
// X-0138: Article JSON-LD（個別実績ページ）
add_action('wp_head', function() {
    if (is_singular('works') || is_singular('event')) {
        $post = get_post();
        $title = get_the_title();
        $excerpt = get_the_excerpt();
        $date = get_the_date('c');
        $thumbnail = get_the_post_thumbnail_url();
        ?>
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Article",
  "headline": "<?php echo esc_js($title); ?>",
  "description": "<?php echo esc_js(wp_trim_words($excerpt, 30)); ?>",
  "image": "<?php echo $thumbnail ? esc_url($thumbnail) : ''; ?>",
  "datePublished": "<?php echo $date; ?>",
  "author": {
    "@type": "Organization",
    "name": "株式会社オージャスト",
    "@id": "https://orgiast.jp/#organization"
  },
  "publisher": {
    "@id": "https://orgiast.jp/#organization"
  }
}
</script>
        <?php
    }
});
```

## 検証手順

各手順の後、以下で反映を確認:

```bash
# robots.txt
curl -s https://rebooth.co.jp/robots.txt | grep -E "User-agent|Disallow|Allow"
curl -s https://www.orgiast.jp/robots.txt | grep -E "User-agent|Disallow|Allow"

# JSON-LD
curl -s https://rebooth.co.jp/ | grep -o '<script type="application/ld+json">.*</script>'
curl -s https://www.orgiast.jp/ | grep -o '<script type="application/ld+json">.*</script>'

# Google Rich Results Test
# https://search.google.com/test/rich-results
```

## 外部掲載（kim承認後）

1. **キャククル無料枠申請**: 文面キット（group-aeo フォルダ）を送信
2. **PR TIMES配信**: 既存アカウント（code 000055979）で配信
3. **AEO言及トラッキング**: 月次ルーチン継続中（毎月1日）
