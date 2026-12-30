# X-0128 アノテーション付きページ監査プロンプト

SEOFOMO の [Annotated Pages for SEO & AI Search](https://examples.seofomo.co/)（24ページ種別・281要素）を基準に、任意のサイトを監査するための再利用プロンプト。

## 日本語版（1サイト監査）

```
あなたはテクニカルSEOとAI検索（LLMO/GEO）の監査担当です。
対象サイト: <URL>
参考基準: https://examples.seofomo.co/ の24ページ種別・281要素

次の手順で監査してください。
1. 対象サイトの主要ページを5〜10個選び、生HTML（JavaScript実行前）を取得する。
2. 各ページについて次を機械的に確認し、表にする。
   - application/ld+json の有無と @type 一覧
   - h1 の数と内容
   - title / meta description / canonical / og:image の形式
   - 公開日・更新日・著者（表示と schema の両方）
   - 価格・条件・最終更新日（料金ページがある場合）
   - FAQ の有無と FAQPage schema
   - 画像の alt（空の件数）
   - llms.txt と robots.txt の有無・AIクローラ許可
   - ファセット/カテゴリURLの固有h1・説明・ItemList
3. 24ページ種別のうち、そのサイトに該当する種別を「直接該当/部分該当/非該当」に分類する。
4. 不足要素を P0（土台）/P1（引用されやすさ）/P2（AIエージェント・継続）に分け、
   要素ごとに「なぜ重要か（SEO/AI検索/AIエージェント別）／実装方法／検証コマンド」を書く。
5. 価格・実績などの数値は、本文と schema の一致を確認できるものだけ書く。
   確認できない数値は「未確認」と明記する。
6. 最後に、そのまま実行できる検証コマンド（curl/grep）を付ける。

出力: Markdown。推測で断定せず、実測したURL・日時・件数を添える。
```

## 英語版（汎用）

```
Audit <URL> against the 24 page templates and 281 annotated elements in
https://examples.seofomo.co/. Fetch raw HTML for 5-10 key pages and report:
JSON-LD types, h1 structure, title/description/canonical/og:image, published &
updated dates, author bylines, price/terms/last-updated, FAQ schema, image alt
coverage, llms.txt, robots.txt AI-crawler access, and facet-page uniqueness.
Classify each template as directly applicable / partially applicable / N/A, then
give prioritized fixes (P0/P1/P2) with rationale per channel (SEO, AI search, AI
agents), implementation steps, and copy-paste verification commands. Only state
numbers you verified; mark the rest as unverified.
```

## 使い方

- 監査結果は `docs/ai-news-x0128-seo-annotated-pages-audit.md` と同じ構成で残す。
- 実装後は同ドキュメントの「検証コマンド」を再実行し、差分を追記する。
