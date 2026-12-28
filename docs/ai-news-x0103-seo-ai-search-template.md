# AIニュース提案 [X-0103]: SEO・AI検索ページ最適化テンプレート — クリックで要素別最適化を確認・実装

> **出典:** AIニュース提案 X-0103（本TODOの原文）  
> **補完:** X-0169（インタラクティブテンプレート概念編）・X-0153（テンプレート比較・5フェーズ計画）・X-0145（AI検索二系統アプローチ）・X-0138（AEO監査）  
> **観測日:** 2026-12-17  

---

## 概要

ページ上のリソース要素（ファセットリンク、価格表、著者バイライン、CTA、画像alt、JSON-LDなど）をクリックすると、その要素に適用されているSEO最適化の内容、AI検索での扱われ方、AIエージェントへの影響を確認できるテンプレートを提供する。

X-0169が概念と設計を詳述するのに対し、本提案は**即実行可能なテンプレートHTML**と**株式会社オージャストでの適用手順**に焦点を当てる。

### テンプレートの対象要素と最適化マトリクス

| 要素 | クリック表示情報 | SEO効果 | AI Search効果 | AI Agent効果 |
|------|-----------------|---------|--------------|-------------|
| ファセットリンク | リンク構造・nofollow有無・カテゴリ階層 | ✅ クロール深度制御 | ✅ サイト構造理解 | ✅ ナビゲーションパス抽出 |
| 価格表 | PriceSpecification JSON-LD有無・金額の機械可読性 | ✅ リッチスニペット | ✅ 正確な価格引用 | ✅ 価格比較データとして抽出 |
| 著者バイライン | Author/Person schema・sameAs有無・専門性シグナル | ✅ E-E-A-T強化 | ✅ 権威性判定 | ✅ エンティティ認識 |
| CTA/リンク | アンカーテキスト・内部リンク構造・遷移先関連性 | ✅ リンク評価分散 | ✅ 関連ページ推薦 | ✅ タスク完了経路 |
| 画像alt | alt属性の有無・説明の具体性・画像SEOスコア | ✅ 画像検索 | ✅ 視覚コンテキスト理解 | ✅ マルチモーダル解析 |
| FAQ/HowTo | FAQPage/HowTo JSON-LD有無・必須項目充足率 | ✅ リッチスニペット | ✅ 直接回答抽出 | ✅ 構造化ナレッジ |
| 制作説明 | 手順のマークアップ・箇条書き・数値の機械可読性 | ✅ ディープコンテンツ評価 | ✅ 手順の引用 | ✅ ワークフロー参照 |

---

## テンプレートHTML（実装例）

以下は、ページ上にインスペクションレイヤーを重ねるHTMLテンプレートの全文。静的HTML＋インラインJavaScriptで動作し、外部依存ゼロ。

```html
<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>SEO/AI検索最適化インスペクター</title>
<style>
/* ===== インスペクションレイヤースタイル ===== */
.inspect-layer {
  position: relative;
}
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
  width: 20px;
  height: 20px;
  background: #2563eb;
  color: #fff;
  border-radius: 50%;
  font-size: 12px;
  align-items: center;
  justify-content: center;
  z-index: 10;
}
[data-inspect]:hover .inspect-badge {
  display: flex;
}
.inspect-tooltip {
  display: none;
  position: absolute;
  z-index: 100;
  background: #1e293b;
  color: #e2e8f0;
  border-radius: 8px;
  padding: 16px;
  width: 320px;
  box-shadow: 0 10px 25px rgba(0,0,0,0.3);
  font-size: 14px;
  line-height: 1.5;
}
.inspect-tooltip.show {
  display: block;
}
.inspect-tooltip h4 {
  margin: 0 0 8px;
  font-size: 16px;
  color: #60a5fa;
}
.inspect-tooltip .opt-section {
  margin: 8px 0;
  padding: 8px;
  border-radius: 4px;
}
.inspect-tooltip .opt-seo { background: rgba(34,197,94,0.15); border-left: 3px solid #22c55e; }
.inspect-tooltip .opt-ai-search { background: rgba(59,130,246,0.15); border-left: 3px solid #3b82f6; }
.inspect-tooltip .opt-agent { background: rgba(168,85,247,0.15); border-left: 3px solid #a855f7; }
.inspect-tooltip .status-good { color: #22c55e; }
.inspect-tooltip .status-warn { color: #eab308; }
.inspect-tooltip .status-bad { color: #ef4444; }
.inspect-tooltip .close-btn {
  float: right;
  cursor: pointer;
  color: #94a3b8;
  font-size: 18px;
}
</style>
</head>
<body>

<!-- ===== テンプレートコンテンツ例（価格表＋制作説明） ===== -->
<div class="inspect-layer">

<h1 data-inspect="title" data-inspect-data='{
  "seo": {"status":"good","detail":"文字数42文字・主要KW含む","fix":"不要"},
  "aiSearch": {"status":"good","detail":"H1として認識・要約の起点","fix":"不要"},
  "agent": {"status":"warn","detail":"タイトルが一般名詞のみで固有性不足","fix":"ブランド名＋固有サービス名を追加"}
}'>
  展示会ブース制作料金
  <span class="inspect-badge">i</span>
</h1>

<div class="price-table" data-inspect="price-table" data-inspect-data='{
  "seo": {"status":"bad","detail":"PriceSpecification JSON-LD未設定","fix":"schema.org/PriceSpecificationをJSON-LDに追加"},
  "aiSearch": {"status":"warn","detail":"価格がプレーンテキストのみ・機械可読でない","fix":"表を<table>にしPriceSpecificationを併置"},
  "agent": {"status":"bad","detail":"AIエージェントが正確な価格を抽出できない","fix":"JSON-LDに価格範囲・通貨・単位を明示"}
}'>
  <span class="inspect-badge">i</span>
  <h2>料金プラン</h2>
  <table>
    <tr><th>プラン</th><th>基本料金</th></tr>
    <tr><td>基本ブース</td><td>¥500,000〜</td></tr>
    <tr><td>プレミアム</td><td>¥1,200,000〜</td></tr>
  </table>
</div>

<div class="production-detail" data-inspect="production" data-inspect-data='{
  "seo": {"status":"good","detail":"手順が箇条書き・数値入りで明確","fix":"HowTo schema追加でさらに強化"},
  "aiSearch": {"status":"warn","detail":"手順が段落文章中に埋没","fix":"箇条書き＋HowTo JSON-LD化"},
  "agent": {"status":"bad","detail":"ワークフローステップが機械可読でない","fix":"各ステップにstep数・所要時間をJSON-LDで明示"}
}'>
  <span class="inspect-badge">i</span>
  <h2>制作の流れ</h2>
  <ol>
    <li>ヒアリング（約1時間）</li>
    <li>デザイン提案（3営業日）</li>
    <li>制作・施工（2週間〜）</li>
  </ol>
</div>

<div class="author-bio" data-inspect="author" data-inspect-data='{
  "seo": {"status":"bad","detail":"Author schema未設定・sameAsなし","fix":"Person schema + sameAs（LinkedIn等）をJSON-LDに追加"},
  "aiSearch": {"status":"warn","detail":"著者情報が署名行のみ","fix":"著者プロフィール＋実績への内部リンクを設置"},
  "agent": {"status":"bad","detail":"AIエージェントが著者の権威性を評価できない","fix":"sameAsで外部権威サイトと紐付け"}
}'>
  <span class="inspect-badge">i</span>
  <p>文：山田太郎（ブースディレクター）</p>
</div>

</div>

<script>
document.querySelectorAll('[data-inspect]').forEach(el => {
  el.addEventListener('click', function(e) {
    e.stopPropagation();
    // 既存ツールチップを削除
    document.querySelectorAll('.inspect-tooltip.show').forEach(t => t.remove());
    try {
      const data = JSON.parse(this.dataset.inspectData);
      showTooltip(this, data);
    } catch(err) {
      console.error('Invalid inspect data', err);
    }
  });
});

function showTooltip(anchor, data) {
  const tt = document.createElement('div');
  tt.className = 'inspect-tooltip show';
  tt.innerHTML = `
    <span class="close-btn" onclick="this.parentElement.remove()">✕</span>
    <h4>${anchor.getAttribute('data-inspect')} の最適化状態</h4>
    <div class="opt-section opt-seo">
      <strong>🔍 SEO</strong><br>
      <span class="status-${data.seo.status}">●</span> ${data.seo.detail}
      ${data.seo.fix !== '不要' ? `<br><small>修正: ${data.seo.fix}</small>` : ''}
    </div>
    <div class="opt-section opt-ai-search">
      <strong>🤖 AI Search</strong><br>
      <span class="status-${data.aiSearch.status}">●</span> ${data.aiSearch.detail}
      ${data.aiSearch.fix !== '不要' ? `<br><small>修正: ${data.aiSearch.fix}</small>` : ''}
    </div>
    <div class="opt-section opt-agent">
      <strong>⚡ AI Agent</strong><br>
      <span class="status-${data.agent.status}">●</span> ${data.agent.detail}
      ${data.agent.fix !== '不要' ? `<br><small>修正: ${data.agent.fix}</small>` : ''}
    </div>
  `;
  // 位置調整
  const rect = anchor.getBoundingClientRect();
  tt.style.left = Math.min(rect.left, window.innerWidth - 340) + 'px';
  tt.style.top = (rect.bottom + 8) + 'px';
  document.body.appendChild(tt);
  // ツールチップ外クリックで閉じる
  setTimeout(() => {
    document.addEventListener('click', function closeOuter(e) {
      if (!tt.contains(e.target)) {
        tt.remove();
        document.removeEventListener('click', closeOuter);
      }
    });
  }, 0);
}
</script>
</body>
</html>
```

### テンプレートの使い方

1. `data-inspect`属性を持つHTML要素をページに配置する
2. `data-inspect-data`にJSON形式でSEO/AI Search/AI Agentの最適化状態を記述する
3. `data-inspect-data`のJSONは3つのフィールド（`seo`・`aiSearch`・`agent`）を持つ各オブジェクトに`status`（good/warn/bad）・`detail`（説明）・`fix`（修正方法。不要なら"不要"）を含める
4. ユーザーが要素をクリックすると、ツールチップが表示され各軸の最適化状態と修正方法が確認できる

---

## 株式会社オージャストで試す手順

### Step 1: 対象ページの選定

展示会ブース制作サイト（orgiast.jp / rebooth.co.jp）の以下ページを対象とする:

| 優先度 | ページ種別 | 具体例 | 理由 |
|--------|-----------|--------|------|
| P0 | ブース事例ページ | /booth/case-* | AI検索での引用率が最も高い |
| P0 | 料金ページ | /pricing | PriceSpecification未設定が想定される |
| P1 | イベント告知ページ | /event/* | ファセット（開催地・日程）が機械可読でない |
| P1 | サービス概要 | /service/* | 制作説明要素のマークアップ不足 |
| P2 | ブログ記事 | /blog/* | 著者バイラインのスキーマ未設定 |

### Step 2: 要素別チェックリスト

各ページで以下の要素に`data-inspect`を適用し、最適化状態を記録:

**価格表（ブース事例・料金ページ）**
- [ ] PriceSpecification JSON-LDが設定されているか → 未設定なら追加
- [ ] 価格がプレーンテキストのみでなく`<table>`構造化されているか → table化
- [ ] 通貨単位（JPY）・税区分が明示されているか → JSON-LDに記載

**制作説明（サービス概要・事例ページ）**
- [ ] 手順が段落文章でなく箇条書きで書かれているか → 箇条書き化
- [ ] HowTo schemaが設定されているか → 未設定なら追加
- [ ] 各ステップに所要時間・材料が明示されているか → step数＋duration追加

**著者バイライン（ブログ記事）**
- [ ] Person schemaが設定されているか → 追加
- [ ] sameAsで外部プロフィールと紐付いているか → LinkedIn等を追加
- [ ] 著者プロフィールページへの内部リンクがあるか → リンク設置

**ファセットリンク（イベント告知）**
- [ ] カテゴリが階層構造（親→子）でマークアップされているか → BreadcrumbList追加
- [ ] フィルターリンクに関連ページへの内部リンクが張られているか → リンク強化

### Step 3: JSON-LDテンプレート（コピペ用）

各要素タイプ別のJSON-LDスニペット:

```json
<!-- 価格: schema.org/PriceSpecification -->
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Offer",
  "name": "基本ブース制作",
  "price": "500000",
  "priceCurrency": "JPY",
  "priceValidUntil": "2027-12-31"
}
</script>

<!-- 制作手順: schema.org/HowTo -->
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "HowTo",
  "name": "展示会ブース制作の流れ",
  "step": [
    {"@type": "HowToStep", "position": 1, "name": "ヒアリング", "text": "要望・予算・会場を確認", "duration": "PT1H"},
    {"@type": "HowToStep", "position": 2, "name": "デザイン提案", "text": "3案のレイアウトを提案", "duration": "P3D"}
  ]
}
</script>

<!-- 著者: schema.org/Person + sameAs -->
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Person",
  "name": "山田太郎",
  "jobTitle": "ブースディレクター",
  "sameAs": [
    "https://www.linkedin.com/in/taro-yamada/",
    "https://twitter.com/taro_booth"
  ]
}
</script>
```

### Step 4: インスペクションの検証

テンプレートを適用後、以下を確認:

1. **HTMLの妥当性**: 各`data-inspect-data`のJSONがパースエラーなく読み込めるか → ブラウザコンソールで確認
2. **ツールチップの表示**: 各要素クリックで正しい情報が表示されるか → 全要素をクリックテスト
3. **AI検索シミュレーション**: `curl`で各ページのテキスト抽出結果を確認し、JSON-LDが正しく埋め込まれているか検証:
   ```bash
   curl -s https://www.orgiast.jp/pricing | grep -oP 'application/ld\+json">\K.*?(?=</script>)'
   ```
4. **GSC/AI Overviewsデータで効果測定**: 適用1ヶ月後、AI Overviewsのインプレッションシェア変化を確認

---

## 関連AIニュース提案

| # | タイトル | リンク | 関係 |
|---|---------|--------|------|
| X-0169 | インタラクティブページテンプレート活用 | `docs/ai-news-x0169-interactive-page-template.md` | 概念編（本提案の補完） |
| X-0153 | テンプレート比較と5フェーズ計画 | `docs/ai-news-x0153-seo-ai-search-page-optimization-interactive-resource.md` | 全体計画 |
| X-0145 | AI検索二系統アプローチ | `docs/ai-news-x0145-seo-two-system-approach.md` | SEO基盤 |
| X-0138 | AEO監査プロンプト | `docs/ai-news-x0138-aeo-audit-prompt.md` | 監査手法 |
| X-0103(旧) | AIクエリグループで穴を洗い出す | `research/ai-news-x0103-ai-query-group-gap-analysis.md` | 旧トピック |

---

## 変更履歴

| 日付 | 変更 |
|------|------|
| 2026-12-17 | 初版作成 — SEO/AI検索最適化テンプレートHTML＋オージャスト適用手順 |