# X-0074 フォロー: 見出し id 属性追加 + プレーンテキスト版提供 実装仕様書

> 対象: https://www.orgiast.jp（WordPress）
> 作成: 2026-12-17 自動セッション
> 元データ: `auto-session/runs/2026-12-13-4.summary.md` #8・#9
> 実装本体: `docs/x0074-anchor-plain/x0074-anchor-plain.php`（WordPress 用ドロップインプラグイン）

## 背景（2026-12-13 の AI 掲載チェック結果）

| # | 項目 | 結果 |
|---|---|---|
| 8 | 各ページのプレーンテキスト版 | 🔴 未実装（平文版ページなし） |
| 9 | 見出しごと個別リンク | 🔴 未実装（`#pagetop` のみ。h2/h3 に id なし） |

AI 検索・AI クローラー（ChatGPT / Claude / Perplexity）は、HTML をそのまま読めるものの、
- 見出しに id が無いと**ページ内の特定セクションを引用・直リンクできない**
- 画像主体ページは本文テキストが乏しく、**引用できる文脈が取れない**

この 2 点を WordPress 側のコード追加だけで解消する。テーマファイルの改修は不要。

## 成果物

`docs/x0074-anchor-plain/x0074-anchor-plain.php` — 1 ファイルで完結する WordPress プラグイン。

### 1. 見出し id の自動付与（#9 対応）

- `the_content` フィルターで h2 / h3 を走査し、id が無い見出しにだけ id を付与（既存 id は尊重）
- スラッグ規則:
  - 主要見出しは英語スラッグに固定（`会社概要` → `company-overview`、`よくある質問` → `faq` など。対応表はプラグイン内 `$slug_map`）
  - 未登録の見出しは日本語のままスラッグ化（HTML5 の id は日本語可。例: `展示会ブース制作の流れ`）
  - 同一ページ内の重複は `-2`, `-3` を付与
- 各見出しの末尾に `#` のアンカーリンクを追加（`aria-label` 付き）。クリック／コピーで個別 URL を取得できる
- `scroll-margin-top: 90px` で固定ヘッダーに隠れないようにする
- 目次ショートコード `[x0074_toc]` を追加。任意の固定ページ・投稿に貼ると h2/h3 から目次を自動生成する

### 2. プレーンテキスト版の配信（#8 対応）

同じプラグインが 2 つの URL 形式で平文版を返す。

| 形式 | 例 | 用途 |
|---|---|---|
| クエリ | `https://www.orgiast.jp/event/7317/?format=text` | どのページでも即利用可 |
| パス | `https://www.orgiast.jp/event/7317/plain/` | AI 向けに案内しやすい固定 URL |

出力仕様:
- `Content-Type: text/plain; charset=UTF-8`
- 先頭にタイトル・URL・更新日・概要、その後に本文をプレーンテキスト化
- 見出しは `##` / `###`、リストは `-`、表は `セル | セル`、画像は `[画像: alt]`、リンクは `テキスト (URL)`
- `X-Robots-Tag: noindex, follow` を付与（Google には重複ページとして無視させる。AI クローラーは本文を読める）
- 各 HTML ページの `<head>` に `<link rel="alternate" type="text/plain" href="...?format=text">` を出力し、AI クローラーが平文版を発見できるようにする

## 設置手順（kim 操作・5 分）

WordPress 管理画面または FTP / ファイルマネージャーで、どちらか一方を実施する。

### 方法 A: mu-plugin として置く（推奨・自動有効化）

1. `wp-content/mu-plugins/` ディレクトリを作成（無ければ）
2. `x0074-anchor-plain.php` をアップロード
3. 完了（管理画面での有効化操作は不要）

### 方法 B: Code Snippets プラグイン

1. 「Code Snippets」→「Add New」
2. ファイル冒頭の `<?php` とプラグインヘッダーコメントを除いた**クラス定義以降**を貼り付け
3. 「Run snippet everywhere」を選んで保存・有効化

### 方法 C: 子テーマの functions.php

`functions.php` の末尾に `require_once get_stylesheet_directory() . '/inc/x0074-anchor-plain.php';` を追加し、同ファイルを `inc/` に置く。

## 検証手順（設置後に実物で確認する）

```bash
# 1. 見出し id が付いているか（HTML 版）
curl -s https://www.orgiast.jp/company/ | grep -o '<h[23][^>]*id="[^"]*"' | head

# 2. 平文版の Content-Type と noindex
curl -sI 'https://www.orgiast.jp/company/?format=text' | grep -i 'content-type\|x-robots-tag'

# 3. 平文版の本文（見出しが ## になっているか）
curl -s 'https://www.orgiast.jp/event/7317/?format=text' | head -30

# 4. /plain/ パスでも同じ内容が返るか
curl -s 'https://www.orgiast.jp/event/7317/plain/' | head -5

# 5. link rel=alternate が出力されているか
curl -s https://www.orgiast.jp/company/ | grep -o '<link rel="alternate"[^>]*text/plain[^>]*>'
```

合格条件:
- h2/h3 に id が付き、`#アンカー` で該当見出しへ飛べる
- `?format=text` が `text/plain` で返り、`X-Robots-Tag: noindex` が付く
- 平文版に見出し・本文・実績数値がテキストで含まれる
- HTML 版の表示・レイアウトが従来どおり（アンカー `#` は控えめな半透明表示）

## 対象ページの優先順

1. `/event/7317`（メディアネットワーク様 展示会ブース実績）— 画像主体で最もテキスト不足
2. `/event/`（実績一覧）と主要な `/event/N`
3. `/company/`・`/services/flow`（価格例・流れの平文化と id 付与）
4. `/clients`・`/contactus`
5. 全固定ページ（プラグイン設置により自動で対象になる）

## 注意事項

- 平文版は `noindex` のため検索結果の重複ページにはならない。canonical は HTML 版のまま変更しない
- `robots.txt` で GPTBot / ClaudeBot / PerplexityBot / Google-Extended をブロックしていないこと（現状は未確認。設置時に `curl https://www.orgiast.jp/robots.txt` で確認する）
- Re:ブース LP（rebooth.co.jp / vercel）は別サイトのため本プラグインの対象外。noindex の扱いは別途判断
- WordPress のキャッシュプラグインを使っている場合、設置後にキャッシュをクリアする

## 未実施（このセッションでは実施できないこと）

- 本番 WordPress へのファイル設置（管理画面・FTP の資格情報が必要）→ kim 操作
- 設置後の実機検証（上記 curl）→ 設置直後に実施し、結果を next-session に記録する
- 施工事例本文への数値追加・alt 改善は別仕様書 `docs/wordpress-x0074-plaintext-implementation.md` を参照

## 関連

- `auto-session/runs/2026-12-13-4.summary.md`（X-0074 チェック #8・#9）
- `docs/wordpress-x0074-plaintext-implementation.md`（施工事例の平文化・alt 改善、#20）
- `ai-visibility/x0095-aeo-audit-report.md`（AEO 監査）
