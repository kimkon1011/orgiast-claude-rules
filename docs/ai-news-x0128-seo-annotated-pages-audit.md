# AIニュース提案 [X-0128]: SEO/AI検索向け「アノテーション付きページ」で自社サイトを点検・最適化

> **要約**: Aleyda Solis（SEOFOMO）の [Annotated Pages for SEO & AI Search](https://examples.seofomo.co/) は、EC・SaaS・出版社の **24ページ種別・281要素** をピン留めし、要素ごとに「なぜ重要か／実装方法／SEOとAI検索の違い／AIエージェントへの影響／検証方法／公式出典」を示すインタラクティブ資料。本提案ではこの24テンプレートを **rebooth.co.jp（展示会ブース制作サイト）** に写像し、2026-12-17 に生HTMLを実測して要素の有無を監査した。結果、**構造化データは /booth-cost/ の FAQPage 1件のみ**、トップを含む7ページで JSON-LD ゼロ、llms.txt 404、記事に公開日・著者なし、トップの h1 がロゴ、という実態を確認。AI検索で引用されるために効く順（P0→P2）に修正策と検証コマンドをまとめた。

- 対象サイト: https://rebooth.co.jp/ （株式会社オージャスト／Reブース）
- 監査日時: 2026-12-17 00:57〜01:00 JST（生HTMLを curl 取得して解析）
- 関連: [X-0128 ブラウザ操作CLI比較](ai-news-x0128-browser-cli-skill.md)（番号は同じだが別提案）, [X-0129 マーケティングスキル分析](ai-news-x0129-marketing-plan-rebooth.md), [X-0142 AI検索可視性評価](../ai-visibility/x-0142-ai-search-visibility-evaluation.md)

---

## 1. リソース概要: 24ページ × 281要素

| サイト種別 | ページ種別（要素数） | 小計 |
|---|---|---|
| Eコマース | トップ(14) / カテゴリ(14) / ファセット(11) / ブランド(9) / 商品(29) / 買い方ガイド(11) / 配送・返品(9) / チェックアウト(10) | 8ページ・107要素 |
| SaaS | トップ(13) / 機能(12) / ソリューション(11) / 対象者(11) / 連携(9) / 料金(12) / 比較(12) / 事例(9) / ヘルプ記事(9) | 9ページ・98要素 |
| 出版社 | トップ(9) / トピックハブ(10) / 記事(15) / ニュース(10) / ハウツー(10) / レビューまとめ(12) / 著者(10) | 7ページ・76要素 |

各ピン（注釈）をクリックすると次が分かる（原文の構成）:

1. 要素の位置と内容
2. チャネル別の効き方（SEO / AI検索 / AIエージェント、片方だけに効く場合は理由）
3. なぜ重要か
4. 実装方法
5. 検証・監査チェック（SEOFOMOチェックリスト対応）
6. 公式出典（Google Search Central, Bing, OpenAI, Perplexity, W3C, FTC/EU/UK CMA 等）
7. 根拠バッジ（Google要件 / Googleガイダンス / Web標準 / 法令 / 実務 / 混在）

AIエージェント向けの注釈は「発見・引用されること」と「エージェントがタスクを完了できること」を分け、DOM・視覚・アクセシビリティ経由の解釈、フォーム・ボタン・決済の操作可否、**仕様・在庫・条件・価格・配送の正確性（古い商業データは候補から外れる）**、Google の agent-friendly design や Universal Commerce Protocol、Bing の仕様・在庫・条件の重視を扱う。

> 注: 2026-12時点で本家は6サイト種別・49ページ・574要素に拡張済み。本提案は提案文の「24ページ・281要素」時点の構成で適用する（追加分は同じ観点で読み替え可能）。

---

## 2. rebooth.co.jp への写像（24 → 自社ページ）

Reブースは「受注制作サービス」なので、ECの決済系（チェックアウト・配送・返品）は **問い合わせ・見積・納品** に読み替える。24種別のうち **16種別が直接該当、8種別が部分該当**。

| # | テンプレート | 該当 | rebooth の対応ページ | 状態（実測） |
|---|---|---|---|---|
| 1 | EC トップ | 直接 | `/` | h1がロゴのみ・JSON-LDなし |
| 2 | EC カテゴリ | 直接 | `/works-top/`, `/industry_type/*/` | 一覧はあるが schema/h1 不足 |
| 3 | EC ファセット | 直接 | `/industry_type/it/` 他（業種別） | ファセットURLはあるが固有h1・説明・ItemListなし |
| 4 | EC ブランド | 部分 | `/why-choose-us/*`（Reブースというブランド） | 価値訴求ページはあるが Brand/Service schema なし |
| 5 | EC 商品 | 直接 | `/booth-cost/`（サービス仕様・価格）, `/works/<id>/`（実例） | 価格は公開済。事例ページは schema/日付なし |
| 6 | 買い方ガイド | 直接 | `/first-exhibition-guide/`, `/column/` | 記事に Article schema なし |
| 7 | 配送・返品 | 直接 | 納品・保管・全国対応の説明（`/why-choose-us/reuse/` 等） | 条件がページ横断で散在 |
| 8 | チェックアウト | 部分 | `/contact/`（問い合わせフォーム） | フォームはあるが AI agent 向け明示なし |
| 9 | SaaS トップ | 直接 | `/` | 同上 |
| 10 | 機能 | 直接 | `/why-choose-us/reuse/`, `/design-quality/`, `/reduces-costs/` | 各機能ページはあるが Service schema なし |
| 11 | ソリューション | 直接 | 業種別 `/industry_type/*/` | 同上 |
| 12 | 対象者 | 直接 | `/first-exhibition-guide/`（初出展者） | 対象者別の明示が弱い |
| 13 | 連携 | 部分 | 施工・保管・物流の全国ワンストップ | 連携先の列挙・schema なし |
| 14 | 料金 | 直接 | `/booth-cost/` | **FAQPage あり**。ただしトップから未リンク |
| 15 | 比較 | 直接 | 「木工ブース／システムブース／Reブース」比較 | 比較専用ページなし（コラム内に記述） |
| 16 | 事例 | 直接 | `/works/<id>/`, `/reviews/` | 課題→解決→結果の型・Review schema なし |
| 17 | ヘルプ記事 | 直接 | `/column/` | 同上 |
| 18 | 出版社 トップ | 部分 | `/column/` | 一覧のみ |
| 19 | トピックハブ | 直接 | `/column/` カテゴリ, `/industry_type/*/` | ハブの固有説明なし |
| 20 | 記事 | 直接 | `/exhibition/<id>/` | 公開日・更新日・著者・Article schema なし |
| 21 | ニュース | 直接 | `/news/<id>/` | 同上 |
| 22 | ハウツー | 直接 | `/first-exhibition-guide/`, コラム | HowTo schema なし |
| 23 | レビューまとめ | 直接 | `/reviews/`, `/reviews/<id>/` | Review/AggregateRating なし |
| 24 | 著者 | 直接 | 会社情報 `/company/` を著者エンティティ化 | Person/Organization の sameAs なし |

---

## 3. 実測監査（2026-12-17）

### 方法
`curl -sL -A "Mozilla/5.0"` で生HTMLを取得し、`application/ld+json` スクリプト・`@type`・h1・meta・画像alt・サイトマップを機械的に数えた。JavaScript実行後のDOMではなく **クローラが最初に受け取るHTML** を見ている（AI検索クローラの多くはこの段階で読む）。

### 結果サマリ

| ページ | JSON-LD | 主な所見 |
|---|---|---|
| `/` | **0** | h1 は `l-header__brand`（ロゴ）のみ。FAQ なし。`/booth-cost/` への内部リンク 0。og:image が SVG |
| `/booth-cost/` | 1（FAQPage） | 価格公開（例: 1小間 815,350円〜、2回目 633,650円）。ただし Service/Offer schema なし |
| `/works-top/` | **0** | 一覧ページ。h1 あり |
| `/works/1538/` | **0** | 事例。`datePublished`・制作時期・Review なし |
| `/reviews/` | **0** | 顧客インタビュー。Review/AggregateRating なし |
| `/company/` | **0** | 法人名・設立・所在地・電話は本文あり。sameAs なし |
| `/exhibition/1740/` | **0** | 記事。公開日・更新日・著者・Article schema なし |
| `/industry_type/it/` | **0** | ファセット。h1 が空 |
| `/column/` | **0** | 記事一覧 |
| `/llms.txt` | **404** | AIクローラ向け要約ファイルなし |
| `/robots.txt` | 200 | `User-agent: *` で全面許可（AIクローラ拒否なし＝良い）。サイトマップ宣言あり |

補足:
- 画像: トップの `<img>` 37件すべてに alt 属性はあるが、**12件が空 alt**。
- サイトマップは `page / post / works / reviews / news / client / category / industry_type` に分割され、**ファセット（業種）と投稿アーカイブの器は既にある**。足りないのは各ページの意味付け。
- WordPress + All in One SEO 4.9.9。AIOSEO のスキーマ機能が実質オフ（`/booth-cost/` の FAQ だけ手動/別経路で出力）とみられる。

---

## 4. 優先度付き最適化

「AI検索で引用される」に効く順。P0は1〜2日、P1は1週間、P2は月次で回せる。

### P0（AI検索・通常検索の土台。未実装だと他が効かない）

**P0-1 全ページに Organization / WebSite / WebPage / BreadcrumbList**
- なぜ: AI検索は「どの会社の、どのページか」をエンティティで解決する。Organization がないと引用時の帰属が曖昧になる。パンくずは AI がページ階層を理解する手掛かり。
- 実装: AIOSEO の Schema 設定で Organization（ロゴは **PNG/JPEG の実URL**、`sameAs` に公式SNS・Googleビジネスプロフィール）と WebSite を有効化。パンくずはテーマの `breadcrumb` を JSON-LD でも出力。
- 検証: 各URLで `grep -c 'application/ld+json'` ≥1、`@type` に Organization/WebSite/BreadcrumbList。

**P0-2 トップの h1 を内容見出しに**
- なぜ: h1 がロゴでは「このページの主題」を機械が取れない。AI検索は見出し構造で回答候補を切り出す。
- 実装: ロゴは `div`/`span` にし、キャッチコピー「再利用できる展示会ブース『Reブース』」を h1 に。装飾上ロゴを h1 にしたい場合は `aria-hidden` の画像＋ visually-hidden の h1 テキスト。
- 検証: `grep -o '<h1[^>]*>'` が本文見出しを1つだけ返す。

**P0-3 サービスと価格の Service / Offer schema（`/booth-cost/`）**
- なぜ: 価格表はAI検索が最も引用しやすい要素（本家の price page 12要素）。ただし**税区分・条件・改定日**がないと引用されても誤用される。
- 実装: `Service`（name, provider=Organization, areaServed=日本, serviceType=展示会ブース制作・保管）+ `Offer`（price=815350, priceCurrency=JPY, priceSpecification で税別/税込, availability, validFrom）。**価格は本文と一字一句一致**させる。
- 検証: Rich Results Test でエラー0、本文の円表記と schema の price を突合。

**P0-4 記事・事例・ニュースに Article / CreativeWork + 日付 + 著者**
- なぜ: AI検索は鮮度と帰属を見る。`datePublished`/`dateModified` がない記事は引用候補から落ちやすい。著者は E-E-A-T の最小単位。
- 実装: `Article`（headline, datePublished, dateModified, author=Organization か Person, publisher=Organization, image）。事例は `CreativeWork` + `about` + `datePublished`。表示側にも「公開日／更新日」を出す（schema だけの日付はNG）。
- 検証: `@type: Article` が `/exhibition/*`, `/news/*` に、`datePublished` が ISO8601 で出力される。

**P0-5 `/llms.txt` を設置**
- なぜ: AIクローラに「このサイトは何か・主要ページはどれか」を短く渡せる。robots.txt は許可済みなので、次は要約の番。
- 実装: ルートに `llms.txt`（会社概要1段落、主要URL: `/`, `/booth-cost/`, `/works-top/`, `/why-choose-us/*`, `/first-exhibition-guide/`, `/contact/`、更新日）。HTMLを返さないプレーンテキスト。
- 検証: `curl -s -o /dev/null -w '%{http_code}' https://rebooth.co.jp/llms.txt` が 200、`content-type: text/plain`。

**P0-6 トップから `/booth-cost/` と `/works-top/` へ導線**
- 実測: トップHTML内に `booth-cost` の文字列が **0**。価格ページが孤立しており、クロールもユーザー動線も弱い。
- 実装: ヘッダーnavまたはトップ本文に「費用の目安」「実績」を追加。アンカーテキストは「料金」ではなく「展示会ブースの費用目安（1〜2小間）」のように内容を書く。

### P1（引用されやすさを上げる）

**P1-1 業種ファセットページの固有化（`/industry_type/*/`）**
- 本家 facet page の要点: フィルタ組合せが検索意図を持つときだけ独立URLにする。既に4業種（IT、教育・公的、半導体・機械、医療）の器がある。
- やる事: 各ページに固有 h1（現在 `/industry_type/it/` は h1 空）、200字以上の業種別課題・事例3件への内部リンク、`CollectionPage` + `ItemList`。空のファセットは `noindex`。
- 検証: h1 が1つ、ItemList の要素数=掲載事例数、sitemap と noindex が矛盾しない。

**P1-2 比較ページを独立させる**
- 「木工ブース／システムブース／Reブース」の比較はコラム内にあるが、比較専用URLがない。AI検索の比較クエリ（「展示会ブース 再利用 比較」）は独立ページを引用しやすい。表形式＋各列の条件（初期費用・2回目以降・保管・デザイン自由度・納期）＋更新日。
- 検証: `<table>` が1つ以上、比較対象3社以上の固有名、`dateModified`。

**P1-3 事例ページを「課題→打ち手→結果」の型に**
- 本家 case study 9要素。現状は作品写真＋概要。各事例に: 出展者名（許諾範囲）、業種、小間数、課題、Reブースでの打ち手、結果（再利用回数・費用差・CO2削減など数値）、制作時期。
- 数値は既存の訴求（10回利用でCO2最大64%削減）と矛盾しない範囲で。**断定できない数値は書かない**。
- 検証: 各事例に `datePublished` と結果数値が1つ以上。

**P1-4 レビュー/インタビューの構造化**
- `/reviews/` に Review/AggregateRating を付ける場合は、**実際に表示されている評価だけ**を対象にする。Google は自社サイト上の自社サービスへのレビューをリッチリザルト目的で使うことを認めていないため、**リッチリザルト狙いではなく AI 引用用の文脈**として `Review`（author, reviewBody, itemReviewed）を付けるか、無評価なら `Quotation`/本文のみにする。
- 検証: 表示にない点数を schema に入れない（ポリシー違反）。

**P1-5 著者・会社エンティティ**
- `/company/` に `Organization`（法人名・所在地・設立・電話・`sameAs`: 公式SNS、GBP、Wantedly等）。コラムの著者は個人名で出すなら `/author/<slug>/` を作り `Person`（jobTitle, knowsAbout, sameAs）。組織名義なら `author: Organization` で統一。
- 検証: Organization の `sameAs` が2件以上、記事の author と表示著者が一致。

### P2（AIエージェント時代の準備・継続改善）

- **問い合わせフォームの操作可能性**: 各 input に `<label for>`、エラー文言はテキストで、送信ボタンは `<button type="submit">`。AIエージェントは DOM/アクセシビリティ情報で操作可否を判断する。
- **商業データの鮮度**: 価格・納期・対応エリア・保管条件を1か所（`/booth-cost/`）に集約し「最終更新日」を表示。古い価格はエージェントの候補から外れる。
- **画像 alt の空12件を是正**: 装飾画像は空のままでよいが、作品写真・図解は「何の写真か」を書く。
- **og:image を PNG/JPEG に**: 現在 SVG ロゴ。SNS/AI のカード表示で描画されないことがある。1200×630 の実画像に。
- **月次チェック**: 下の検証コマンドを cron/手動で回し、JSON-LD 数と h1 数を前月比で監視。

---

## 5. 検証コマンド（そのまま実行可能）

```bash
# 1) 構造化データの有無（ページごと）
for p in "" booth-cost/ works-top/ company/ column/ reviews/ exhibition/1740/ industry_type/it/; do
  printf "%-24s " "/$p"
  curl -sL -A "Mozilla/5.0" "https://rebooth.co.jp/$p" \
   | grep -c 'application/ld+json'
done

# 2) @type の一覧
curl -sL https://rebooth.co.jp/booth-cost/ \
 | grep -oE '"@type"[[:space:]]*:[[:space:]]*"[^"]+"' | sort -u

# 3) h1 の数と中身
curl -sL https://rebooth.co.jp/ | grep -oE '<h1[^>]*>.{0,60}'

# 4) llms.txt
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' https://rebooth.co.jp/llms.txt

# 5) robots.txt が AI クローラを拒否していないか
curl -s https://rebooth.co.jp/robots.txt

# 6) 価格表記と schema の一致（手動）
#    本文の「815,350円」と JSON-LD の "price":815350 を突合
```

外部ツール: Google Rich Results Test（構造化データの妥当性）、Bing Webmaster Tools の URL Inspection、Schema Markup Validator（schema.org）。AI検索側は ChatGPT / Perplexity / Google AI Overviews で「展示会ブース 再利用 費用」「展示会ブース 作り直し 削減」などを実際に検索し、引用元に rebooth.co.jp が出るかを月次で記録する。

---

## 6. 281要素のうち、次に着手する12要素（対応表）

| 要素（本家のページ種別） | rebooth での実装 | 優先 |
|---|---|---|
| Organization schema（全ページ） | AIOSEOで有効化＋sameAs | P0 |
| パンくず（全ページ） | BreadcrumbList + 表示 | P0 |
| h1（トップ） | 内容見出しに変更 | P0 |
| 価格表・税・条件（料金） | Service/Offer + 最終更新日 | P0 |
| FAQ（料金） | 既存 FAQPage を維持し、トップから導線 | P0 |
| 公開日・更新日（記事） | 表示＋datePublished/dateModified | P0 |
| 著者バイライン（記事） | Organization 著者＋会社ページ | P0 |
| llms.txt（サイト全体） | ルートに設置 | P0 |
| ファセットの固有h1・説明（カテゴリ） | 業種ページ4件 | P1 |
| 比較表（比較） | 独立の比較ページ | P1 |
| 事例の型（事例） | 課題→打ち手→結果＋数値 | P1 |
| フォームのラベル・操作可能性（チェックアウト） | contact フォーム点検 | P2 |

---

## 7. 出典

- SEOFOMO, *Annotated Pages for SEO & AI Search* — https://examples.seofomo.co/ （24ページ・281要素、2026-12時点で49ページ・574要素に拡張）
- 各要素の根拠: Google Search Central（構造化データ、レビュー政策、E-E-A-T）、Bing Webmaster Guidelines、schema.org、W3C（アクセシビリティ）、FTC/EU/UK CMA（価格表示）
- rebooth.co.jp の実測: 2026-12-17 00:57〜01:00 JST に本ドキュメント作成セッションで取得した生HTML（`/tmp/reb.html` 等、保存はしていない）

## 8. 再現手順

1. 上記「検証コマンド」を実行し、現状値を記録（本ドキュメントの表が基準値）。
2. P0-1〜P0-6 を AIOSEO / テーマ / `llms.txt` で実装。
3. Rich Results Test とコマンド1〜6で再測定。差分をこの表に追記。
4. P1 を1ページ種別ずつ実装し、検索クエリでの引用有無を月次確認。
5. 本家が49ページ・574要素に増えているため、追加のサイト種別（マーケットプレイス・会計事務所・ベーカリー）は「該当する要素だけ」抽出して適用する。
