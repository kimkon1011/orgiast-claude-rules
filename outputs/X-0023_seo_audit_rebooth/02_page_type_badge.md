# 02 ページ種別の名札と見出し構造

## 現状

### トップページ（https://rebooth.co.jp/）

| 要素 | 現状 | 問題 |
|------|------|------|
| h1 | `<h1 class="l-header__brand"><a href="..."><svg>...</svg></a></h1>` | SVGロゴをh1でラップしている。テキストが無いため、SEO上のh1としては意味が弱い |
| 視覚的な大見出し | 「デザイン性と再利用性を両立する 再利用可能な展示会ブース」 | このテキストはh1タグの中になく、単なる表示テキスト |
| meta robots | `max-image-preview:large` | `index, follow` が明示されていない（デフォルトで効くが明示が望ましい） |

### サブページ

| ページ | h1 | 問題 |
|--------|----|------|
| 実績一覧 | 「実績」 | ✅ 適切 |
| コラム一覧 | — | 要確認 |
| 会社情報 | — | 要確認 |
| お知らせ | — | 要確認 |

## 推奨修正

### トップページのh1改善

**現状の問題点**:
- ブランドロゴをh1にしているため、検索エンジンは「このページの主題」をテキストで認識しにくい
- 視覚的なメインヘッディング（「デザイン性と再利用性を両立する 再利用可能な展示会ブース」）がh1ではない

**修正案1: h1をメッセージに変更し、ロゴはdivまたはspanに**

```html
<!-- 変更前 -->
<h1 class="l-header__brand"><a href="/"><svg>...</svg></a></h1>

<!-- 変更後 -->
<div class="l-header__brand" role="banner"><a href="/"><svg>...</svg></a></div>
<!-- ページ内のどこかに -->
<h1>デザイン性と再利用性を両立する、再利用可能な展示会ブース</h1>
```

**修正案2: h1はロゴのままとし、視覚的大見出しにrole="heading"を付与（次善策）**

```html
<h1 class="l-header__brand"><a href="/"><svg aria-label="Reブース｜再利用できる展示会ブース">...</svg></a></h1>
<p class="p-hero__title" role="heading" aria-level="1">デザイン性と再利用性を両立する 再利用可能な展示会ブース</p>
```

### サブページのh1

現在は各サブページにh1が設定されている（例: 実績ページは「実績」）。これは適切なので維持。

### meta robots の明示

現状の `max-image-preview:large` に加えて `index, follow` を明示する:

```html
<meta name="robots" content="index, follow, max-image-preview:large" />
```

AIOSEOの設定 → 「検索結果表示」 → 「ロボットメタ」で `index` `follow` にチェックを入れる。

## TO CONFIRM

- [ ] トップページのh1をどうするか（修正案1 or 2）
- [ ] 各サブページの見出し構造を実際に確認する（WordPress管理画面から）
- [ ] meta robotsの明示設定をAIOSEOで有効にするか