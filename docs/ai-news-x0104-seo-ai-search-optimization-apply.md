# AIニュース提案 [X-0104]: SEO/AI検索ページ最適化リソース適用 — オージャスト実サイト編

> **出典:** AIニュース提案 X-0104（本TODOの原文）  
> **使用リソース:** X-0103「SEO・AI検索ページ最適化テンプレート」（`docs/ai-news-x0103-seo-ai-search-template.md`）  
> **補完:** X-0169（インタラクティブテンプレート概念編）・X-0107（AI検索二系統）・X-0138（AEO監査）  
> **観測日:** 2026-12-17

---

## 概要

X-0103で提供した **data-inspect属性によるインタラクティブ最適化インスペクター** を、株式会社オージャストの展示会ブース制作サイト（orgiast.jp）に実際に適用する手順と成果を文書化する。

各ページの要素（制作説明・CTA・画像alt・著者バイライン・ファセットリンクなど）に`data-inspect`を付与し、クリックでSEO/AI Search/AI Agentの3軸の最適化状態と修正方法を確認できるようにする。併せて、インスペクションで発見された問題点の修正手順とWordPressへの実装コードを提供する。

---

## 対象ページ一覧と適用優先度

2026-12-17 実サイト調査に基づく:

| 優先度 | ページ種別 | URLパス | 対象要素 | 推定課題 |
|--------|-----------|---------|---------|---------|
| **P0** | ブース事例（event） | `/event/7623` など12件+ | 制作説明・画像alt・CTA | HowTo schema未設定・alt不足 |
| **P0** | ブース事例（creative） | `/creative/5429` など11件+ | 制作説明・画像alt・CTA | HowTo schema未設定・alt不足 |
| **P1** | サービス概要 | `/event`, `/creative` | 制作説明・CTA・内部リンク | 手順のマークアップ不足・BreadcrumbList未設定 |
| **P1** | お申し込みの流れ | `/services/flow` | 制作説明（手順）・CTA | HowTo schema最適化余地 |
| **P2** | ブログ記事 | `/topics/*` | 著者バイライン・画像alt | Person schema未設定 |
| **P2** | クライアント一覧 | `/clients` | ファセットリンク・画像alt | カテゴリ構造の機械可読性不足 |
| **P3** | ニュースリリース | `/newsrelease/*` | 著者バイライン・日付 | Article schema未設定の可能性 |
| **P3** | インタビュー | `/interview/*` | 著者バイライン・引用・CTA | Person + Quotation schema未設定 |

> **注:** 料金ページ（PriceSpecification）はメインサイトに存在せず、外部サイト（orgiast-product.jp / rebooth.co.jp）が対象。本稿ではメインサイトに焦点を当てる。

---

## 適用実装: data-inspect属性の付与

### 共通コード（WordPress functions.php またはカスタムプラグイン）

全ページにインスペクションレイヤーのCSS/JSを読み込む:

```php
// functions.php に追加
add_action('wp_footer', function() {
    if (!is_admin()) {
        ?>
        <style>
        [data-inspect] {
            cursor: pointer;
            position: relative;
            transition: outline 0.2s;
        }
        [data-inspect]:hover {
            outline: 2px dashed #2563eb;
            outline-offset: 2px;
        }
        .inspect-badge {
            display: none;
            position: absolute;
            top: -10px;
            right: -10px;
            width: 20px; height: 20px;
            background: #2563eb; color: #fff;
            border-radius: 50%;
            font-size: 12px;
            align-items: center; justify-content: center;
            z-index: 10;
        }
        [data-inspect]:hover .inspect-badge {
            display: flex;
        }
        .inspect-tooltip {
            display: none;
            position: fixed; z-index: 9999;
            background: #1e293b; color: #e2e8f0;
            border-radius: 8px; padding: 16px;
            width: 340px; max-height: 80vh; overflow-y: auto;
            box-shadow: 0 10px 25px rgba(0,0,0,0.3);
            font-size: 14px; line-height: 1.5;
        }
        .inspect-tooltip.show { display: block; }
        .inspect-tooltip h4 { margin: 0 0 8px; font-size: 16px; color: #60a5fa; }
        .inspect-tooltip .opt-section { margin: 8px 0; padding: 8px; border-radius: 4px; }
        .inspect-tooltip .opt-seo { background: rgba(34,197,94,0.15); border-left: 3px solid #22c55e; }
        .inspect-tooltip .opt-ai-search { background: rgba(59,130,246,0.15); border-left: 3px solid #3b82f6; }
        .inspect-tooltip .opt-agent { background: rgba(168,85,247,0.15); border-left: 3px solid #a855f7; }
        .inspect-tooltip .status-good { color: #22c55e; }
        .inspect-tooltip .status-warn { color: #eab308; }
        .inspect-tooltip .status-bad { color: #ef4444; }
        .inspect-tooltip .close-btn { float: right; cursor: pointer; color: #94a3b8; font-size: 18px; }
        </style>
        <script>
        document.addEventListener('DOMContentLoaded', function() {
            document.querySelectorAll('[data-inspect]').forEach(function(el) {
                el.addEventListener('click', function(e) {
                    e.stopPropagation();
                    document.querySelectorAll('.inspect-tooltip.show').forEach(function(t) { t.remove(); });
                    try {
                        var data = JSON.parse(this.dataset.inspectData);
                        showTooltip(this, data);
                    } catch(err) {
                        console.error('Invalid inspect data', err);
                    }
                });
            });
            function showTooltip(anchor, data) {
                var tt = document.createElement('div');
                tt.className = 'inspect-tooltip show';
                var html = '<span class="close-btn" onclick="this.parentElement.remove()">✕</span>';
                html += '<h4>' + anchor.getAttribute('data-inspect') + ' の最適化状態</h4>';
                ['seo','aiSearch','agent'].forEach(function(key) {
                    var labels = {seo: '🔍 SEO', aiSearch: '🤖 AI Search', agent: '⚡ AI Agent'};
                    if (data[key]) {
                        html += '<div class="opt-section opt-' + key + '">';
                        html += '<strong>' + labels[key] + '</strong><br>';
                        html += '<span class="status-' + data[key].status + '">●</span> ' + data[key].detail;
                        if (data[key].fix && data[key].fix !== '不要') {
                            html += '<br><small>修正: ' + data[key].fix + '</small>';
                        }
                        html += '</div>';
                    }
                });
                tt.innerHTML = html;
                var rect = anchor.getBoundingClientRect();
                var left = Math.min(rect.left, window.innerWidth - 360);
                left = Math.max(10, left);
                tt.style.left = left + 'px';
                tt.style.top = Math.min(rect.bottom + 8, window.innerHeight - 100) + 'px';
                document.body.appendChild(tt);
                setTimeout(function() {
                    document.addEventListener('click', function closeOuter(e) {
                        if (!tt.contains(e.target)) {
                            tt.remove();
                            document.removeEventListener('click', closeOuter);
                        }
                    });
                }, 0);
            }
        });
        </script>
        <?php
    }
});
```

---

### P0: ブース事例ページ（event / creative）

#### 現状分析

オージャストの事例ページは以下の構造:

```
┌─ サムネイル画像（alt不足の可能性）
├─ タイトル（h1）
├─ 本文（制作説明・納期・寸法など段落文章中）
├─ ギャラリー画像（alt不足）
└─ CTA（「お問い合わせ」「資料請求」）
```

#### data-inspect 付与例（WordPressテンプレート用）

```php
<!-- タイトル -->
<h1 data-inspect="page-title" data-inspect-data='<?php echo esc_attr(json_encode([
    "seo" => ["status" => "good", "detail" => "h1タグ + 主要KW含む", "fix" => "不要"],
    "aiSearch" => ["status" => "warn", "detail" => "タイトルのみで概要が不足", "fix" => "meta descriptionに要約を追加"],
    "agent" => ["status" => "warn", "detail" => "固有識別子（ID）なし", "fix" => "mainEntityOfPage + @idをJSON-LDに追加"]
])) ?>'>
    <?php the_title(); ?>
    <span class="inspect-badge">i</span>
</h1>

<!-- 制作説明（本文） -->
<div data-inspect="production-description" data-inspect-data='<?php echo esc_attr(json_encode([
    "seo" => ["status" => "warn", "detail" => "手順が段落文章中に埋没", "fix" => "箇条書き + HowTo schema化"],
    "aiSearch" => ["status" => "bad", "detail" => "工期・寸法が機械可読でない", "fix" => "数値を<span>でマークアップしJSON-LDに記載"],
    "agent" => ["status" => "bad", "detail" => "AIがワークフローを抽出できない", "fix" => "HowTo JSON-LDにstep・durationを明示"]
])) ?>'>
    <?php the_content(); ?>
    <span class="inspect-badge">i</span>
</div>

<!-- ギャラリー画像 -->
<div data-inspect="gallery-images" data-inspect-data='<?php echo esc_attr(json_encode([
    "seo" => ["status" => "warn", "detail" => "alt属性の具体性不足", "fix" => "「[案件名] 完成写真」「[案件名] 施工中」など具体的なaltに"],
    "aiSearch" => ["status" => "bad", "detail" => "画像の被写体説明が不足", "fix" => "figure + figcaptionで画像内容をテキスト化"],
    "agent" => ["status" => "bad", "detail" => "AIが画像内容を参照不可", "fix" => "JSON-LDにimage + 説明文を追加"]
])) ?>'>
    <?php the_post_thumbnail('large', ['alt' => get_the_title() . ' 完成写真']); ?>
    <span class="inspect-badge">i</span>
</div>

<!-- CTA -->
<div data-inspect="cta-button" data-inspect-data='<?php echo esc_attr(json_encode([
    "seo" => ["status" => "good", "detail" => "内部リンクとして機能", "fix" => "不要"],
    "aiSearch" => ["status" => "warn", "detail" => "CTAが一般的な文言のみ", "fix" => "案件固有のKWを含むアンカーテキストに"],
    "agent" => ["status" => "warn", "detail" => "CTAの目的（問合せ）が機械可読でない", "fix" => "PotentialAction JSON-LDを追加"]
])) ?>'>
    <a href="/contactus" class="btn">お問い合わせ</a>
    <span class="inspect-badge">i</span>
</div>
```

#### 併設するJSON-LD

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Article",
  "mainEntityOfPage": {
    "@type": "WebPage",
    "@id": "<?php echo get_permalink(); ?>"
  },
  "headline": "<?php echo esc_js(get_the_title()); ?>",
  "image": "<?php echo esc_js(get_the_post_thumbnail_url(null, 'full')); ?>",
  "datePublished": "<?php echo get_the_date('c'); ?>",
  "author": {
    "@type": "Person",
    "name": "株式会社オージャスト",
    "url": "https://www.orgiast.jp/company"
  },
  "potentialAction": {
    "@type": "ContactAction",
    "target": "https://www.orgiast.jp/contactus"
  }
}
</script>

<!-- HowTo schema（制作手順がある場合） -->
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "HowTo",
  "name": "<?php echo esc_js(get_the_title() . ' 制作の流れ'); ?>",
  "step": [
    {"@type": "HowToStep", "position": 1, "name": "ヒアリング", "text": "会場条件・予算・デザイン要望を確認", "duration": "PT1H"},
    {"@type": "HowToStep", "position": 2, "name": "デザイン提案", "text": "3Dレンダリングでレイアウトを提案", "duration": "P3D"},
    {"@type": "HowToStep", "position": 3, "name": "制作・施工", "text": "会場設営・装飾・電工事を実施", "duration": "P14D"}
  ],
  "totalTime": "P18D"
}
</script>
```

---

### P1: サービス概要ページ（/event, /creative）

#### 現状分析

- イベントプロデュースページ: サービス内容が段落文章中に記述
- クリエイティブ制作ページ: 制作可能な媒体一覧がリスト形式
- 両ページとも BreadcrumbList 未設定の可能性

#### data-inspect 付与例

```php
<!-- サービス説明 -->
<div data-inspect="service-description" data-inspect-data='<?php echo esc_attr(json_encode([
    "seo" => ["status" => "warn", "detail" => "サービス内容が段落文章中に埋没", "fix" => "箇条書き + ItemList schema化"],
    "aiSearch" => ["status" => "bad", "detail" => "AIが提供サービスの全体像を抽出困難", "fix" => "Service JSON-LDで提供内容を構造化"],
    "agent" => ["status" => "bad", "detail" => "エージェントが依頼可能な作業を特定できない", "fix" => "各サービスに@type=Service + areaServedを明示"]
])) ?>'>
    <?php the_content(); ?>
    <span class="inspect-badge">i</span>
</div>

<!-- 制作可能媒体リスト（クリエイティブ制作ページ） -->
<ul data-inspect="media-list" data-inspect-data='<?php echo esc_attr(json_encode([
    "seo" => ["status" => "good", "detail" => "リスト構造でマークアップ済み", "fix" => "不要"],
    "aiSearch" => ["status" => "warn", "detail" => "各項目が単語のみで説明不足", "fix" => "各<li>に簡単な説明文を追加"],
    "agent" => ["status" => "warn", "detail" => "カテゴリ分類が機械可読でない", "fix" => "ItemList + itemListElementで構造化"]
])) ?>'>
    <li>ロゴ制作</li>
    <li>Webサイト制作</li>
    <li>映像制作</li>
    <li>グラフィックデザイン</li>
    <li>サイン・POP制作</li>
    <li>TVCM制作</li>
</ul>
```

#### 併設JSON-LD

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  "itemListElement": [
    {"@type": "ListItem", "position": 1, "name": "HOME", "item": "https://www.orgiast.jp/"},
    {"@type": "ListItem", "position": 2, "name": "<?php echo esc_js(get_the_title()); ?>", "item": "<?php echo get_permalink(); ?>"}
  ]
}
</script>
```

---

### P2: ブログ記事（/topics/*）

#### 現状分析

- 著者情報が署名行のみでPerson schema未設定
- アイキャッチ画像のalt属性が空または不十分
- 記事公開日のschema.orgマークアップ不足

#### data-inspect 付与例

```php
<!-- 著者バイライン -->
<div data-inspect="author-byline" data-inspect-data='<?php echo esc_attr(json_encode([
    "seo" => ["status" => "bad", "detail" => "Person schema未設定", "fix" => "Person + sameAs（LinkedIn等）をJSON-LDに追加"],
    "aiSearch" => ["status" => "warn", "detail" => "著者情報が署名行のみ", "fix" => "著者プロフィールページへの内部リンクを設置"],
    "agent" => ["status" => "bad", "detail" => "AIが著者の権威性を評価できない", "fix" => "sameAsで外部権威サイトと紐付け"]
])) ?>'>
    <p>文：<?php the_author(); ?>（<?php echo get_user_meta(get_the_author_meta('ID'), 'position', true); ?>）</p>
    <span class="inspect-badge">i</span>
</div>

<!-- 記事公開日 -->
<time data-inspect="publish-date" data-inspect-data='<?php echo esc_attr(json_encode([
    "seo" => ["status" => "good", "detail" => "timeタグ + datetime属性使用", "fix" => "不要"],
    "aiSearch" => ["status" => "warn", "detail" => "更新日が未設定", "fix" => "dateModifiedもJSON-LDに追加"],
    "agent" => ["status" => "good", "detail" => "ISO 8601形式で機械可読", "fix" => "不要"]
])) ?>' datetime="<?php echo get_the_date('c'); ?>">
    <?php echo get_the_date(); ?>
    <span class="inspect-badge">i</span>
</time>
```

---

### P3: インタビューページ（/interview/*）

#### 現状分析

- インタビュイー情報がテキストのみでPerson schema未設定
- 引用部分がblockquoteのみでQuotation schema未設定
- CTAが一般的

#### data-inspect 付与例

```php
<!-- インタビュイー -->
<div data-inspect="interviewee" data-inspect-data='<?php echo esc_attr(json_encode([
    "seo" => ["status" => "bad", "detail" => "Person schema未設定", "fix" => "Person + 役職・会社名をJSON-LDに"],
    "aiSearch" => ["status" => "warn", "detail" => "インタビュイーの専門性が伝わらない", "fix" => "sameAs + 実績への内部リンク"],
    "agent" => ["status" => "bad", "detail" => "AIが発言者の権威性を評価できない", "fix" => "sameAsで会社・プロフィールと紐付け"]
])) ?>'>
    <p><?php echo esc_html(get_field('interviewee_name')); ?> 氏（<?php echo esc_html(get_field('interviewee_company')); ?>）</p>
    <span class="inspect-badge">i</span>
</div>

<!-- 引用 -->
<blockquote data-inspect="quote" data-inspect-data='<?php echo esc_attr(json_encode([
    "seo" => ["status" => "warn", "detail" => "blockquote使用済みだがQuotation schema未設定", "fix" => "Quotation JSON-LDで引用元を明示"],
    "aiSearch" => ["status" => "good", "detail" => "引用として認識可能", "fix" => "不要"],
    "agent" => ["status" => "bad", "detail" => "引用の発言者・コンテキストが不明", "fix" => "Quotation + citedPersonで構造化"]
])) ?>'>
    <?php the_field('quote_text'); ?>
    <span class="inspect-badge">i</span>
</blockquote>
```

---

## 一括デプロイ用スクリプト

以下は、全対象ページのdata-inspect属性を一括追加するWordPress用スクリプト。各テンプレートファイルに直接追記するか、フィルターフックで動的に追加する。

### 方法A: フィルターフック（functions.php）

```php
// 本文にdata-inspect属性を動的追加
add_filter('the_content', function($content) {
    if (is_singular('event') || is_singular('creative')) {
        // 制作説明ブロックをラップ
        $content = '<div data-inspect="production-description" data-inspect-data=\'{"seo":{"status":"warn","detail":"手順が段落文章中に埋没","fix":"箇条書き+HowTo schema化"},"aiSearch":{"status":"bad","detail":"工期・寸法が機械可読でない","fix":"数値を<span>でマークアップ"},"agent":{"status":"bad","detail":"AIがワークフローを抽出できない","fix":"HowTo JSON-LDにstep・durationを明示"}}\'>' . $content . '<span class="inspect-badge">i</span></div>';
    }
    return $content;
}, 20);
```

### 方法B: テンプレート直接編集

各WordPressテンプレートファイル（`single-event.php`, `single-creative.php`, `single-topics.php`, `single-interview.php`, `page-event.php`, `page-creative.php`）に上記のdata-inspect属性を直接記述する。

---

## 検証手順

### 1. HTML妥当性確認

```bash
# 各ページのdata-inspect属性が正しく埋め込まれているか確認
curl -s https://www.orgiast.jp/event/7623 | grep -o 'data-inspect="[^"]*"' | sort | uniq -c
curl -s https://www.orgiast.jp/topics/ | grep -o 'data-inspect="[^"]*"' | sort | uniq -c
```

### 2. JSON-LD検証

```bash
# JSON-LDが正しく埋め込まれているか確認
curl -s https://www.orgiast.jp/event/7623 | grep -oP 'application/ld\+json">\K.*?(?=</script>)' | python -m json.tool 2>/dev/null || echo "JSON-LD not found"
```

### 3. ツールチップ動作確認

ブラウザで各ページを開き、data-inspect属性を持つ要素をクリックしてツールチップが表示されることを確認:
- ツールチップが正しい位置に表示される
- SEO/AI Search/AI Agentの3軸の情報が表示される
- 修正方法が表示される
- 閉じるボタンで閉じられる
- ツールチップ外クリックで閉じられる

### 4. GSC効果測定（1ヶ月後）

| 指標 | 測定方法 | 目標 |
|------|---------|------|
| AI Overviews インプレッションシェア | GSC > 生成AI > インプレッションシェア | +20% |
| 画像検索表示回数 | GSC > 画像表示 > 表示回数 | +30% |
| 構造化データエラー | GSC > 強化 > 構造化データ | 0件 |
| ページの平均掲載順位 | GSC > 検索結果 > 平均掲載順位 | 維持または改善 |

---

## 適用スケジュール

| Phase | 期間 | 対象 | 作業 |
|-------|------|------|------|
| 1 | 1週目 | 全ページ | 共通CSS/JSをfunctions.phpに追加 |
| 2 | 2週目 | P0（事例ページ） | テンプレートにdata-inspect属性追加 + JSON-LD設置 |
| 3 | 3週目 | P1（サービスページ） | data-inspect属性追加 + BreadcrumbList設置 |
| 4 | 4週目 | P2（ブログ） | 著者バイライン + Person schema設定 |
| 5 | 5週目 | P3（インタビュー他） | Quotation schema + 残要素対応 |
| 6 | 6週目 | 全ページ | ブラウザ検証 + GSC効果測定開始 |

---

## 期待効果

| 指標 | 現状 | 目標 | 期間 |
|------|------|------|------|
| AI Overviews インプレッションシェア | 未測定 | +20%↑ | 1ヶ月 |
| 画像検索からの流入 | 未測定 | +30%↑ | 2ヶ月 |
| 構造化データエラー | 推定: 複数ページ | 0件 | 1ヶ月 |
| ページあたりのAI引用要素数 | 0〜1 | 3〜5 | 1ヶ月 |
| ブログのAI引用率 | 未測定 | 目標設定へ | 3ヶ月 |

---

## 検証チェックリスト

- [ ] 共通CSS/JSをfunctions.phpに追加完了
- [ ] P0事例ページ12件+にdata-inspect属性付与完了
- [ ] P0事例ページにJSON-LD（Article + HowTo）設置完了
- [ ] P1サービスページにdata-inspect + BreadcrumbList設置完了
- [ ] P2ブログ記事にPerson schema + data-inspect付与完了
- [ ] P3インタビューページにQuotation schema設置完了
- [ ] 全ページのdata-inspect属性がパースエラーなく動作確認
- [ ] Google Search Consoleで構造化データエラー0件確認
- [ ] AI Overviews インプレッションシェアのベースライン測定完了
- [ ] 画像検索表示回数のベースライン測定完了

---

## 関連AIニュース提案

| # | タイトル | リンク | 関係 |
|---|---------|--------|------|
| X-0103 | SEO・AI検索ページ最適化テンプレート | `docs/ai-news-x0103-seo-ai-search-template.md` | 本適用で使用するリソース |
| X-0169 | インタラクティブページテンプレート活用 | `docs/ai-news-x0169-interactive-page-template.md` | 概念編 |
| X-0153 | テンプレート比較と5フェーズ計画 | `docs/ai-news-x0153-seo-ai-search-page-optimization-interactive-resource.md` | 全体計画 |
| X-0145 | AI検索二系統アプローチ | `docs/ai-news-x0145-seo-two-system-approach.md` | SEO基盤 |
| X-0138 | AEO監査プロンプト | `docs/ai-news-x0138-aeo-audit-prompt.md` | 監査手法 |

---

## 変更履歴

| 日付 | 変更 |
|------|------|
| 2026-12-17 | 初版作成 — X-0103リソースをオージャスト実サイトに適用する実装コードと手順 |