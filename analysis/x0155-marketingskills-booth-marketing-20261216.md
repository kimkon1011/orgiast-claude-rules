# X-0155 試行レポート: マーケティングスキル（coreyhaines31/marketingskills）で展示会ブース事業の競合分析・30日$0プランを作る

- 実施日: 2026-12-16（夜間無人セッション）
- 対象: 株式会社オージャスト（https://www.orgiast.jp/ 、展示会ブース制作・社内イベント）
- 参照元提案: AIニュース提案 X-0155「AIエージェントにマーケティングスキル追加してSEO監査」
- 実測は 2026-12-16 00:46〜01:05 JST に curl / GitHub API で取得したものだけを「実測」と書き、それ以外は「推測」と明記する。

## 1. 試行の結論（3行）

1. `npx skills@1.11.0 add coreyhaines31/marketingskills -a claude-code` は成功し、55スキルがプロジェクトの `.claude/skills/` にコピーされた（グローバル `~/.claude` は汚していない）。
2. スキル群は「product-marketing（土台）→ seo-audit / competitor-profiling → marketing-plan」の順に読ませる設計で、指示文「Analyze my product, research my competitors, identify weaknesses in my positioning and create a 30-day marketing plan with a $0 budget.」はこの順序にそのまま対応する。
3. オージャストのサイトに適用した結果、**ホームだけが「展示会ブース制作」を名乗り、下層ページのタイトルが全て同一の汎用文言**という実測可能な弱点と、30日で実行できる $0 施策（タイトル書き換え・Schema拡充・比較記事3本・7拠点のGoogleビジネスプロフィール）が出た。実装は別途 Codex へ回す価値がある。

## 2. ツール試行の実測ログ

| 項目 | 実測結果 |
|---|---|
| CLI | `skills` v1.11.0（npm、repository: vercel-labs/skills） |
| インストール | `npx -y skills@1.11.0 add coreyhaines31/marketingskills -a claude-code` → 成功 |
| 配置先 | `C:\Users\user\.claude\auto-session\skills-trial\.claude\skills\<skill名>`（スクラッチディレクトリ） |
| スキル数 | 55（ab-testing / ai-seo / competitor-profiling / marketing-plan / seo-audit / schema / events / pricing ほか） |
| ライセンス | MIT（リポジトリ LICENSE） |
| セキュリティ監査 | 既定の skills.sh 監査を通過（`--bypass-audit` は未使用）。中身は SKILL.md + references の Markdown 指示書で、実行コードは含まれない |
| 注意 | CLI の agent 名は `claude` ではなく `claude-code`。`claude` を渡すと `[SKILLS_INVALID_AGENTS]` で失敗する |
| 注意 | `add --help` にはスコープ指定が無く、プロジェクト判定は cwd 依存。リポジトリ直下で実行するとそのリポジトリに `.claude/skills` が生えるため、試すときは専用ディレクトリで実行する |

GitHub API で確認したリポジトリ構成: ルートに `skills/`（55ディレクトリ）、`tools/`、`evals/`、`docs/`、`partners.json`。README では「product-marketing が全スキルの土台で、他のスキルは最初にこれを読む」と明記されている。

### 提案の指示文との対応

| 指示文の要素 | 対応スキル |
|---|---|
| Analyze my product | product-marketing（`.agents/product-marketing.md` を作る） |
| research my competitors | competitor-profiling（競合を日付つきプロファイル化） |
| identify weaknesses in my positioning | product-marketing + competitors（比較ページ観点） |
| 30-day marketing plan with a $0 budget | marketing-plan（本来は12か月版だが、$0予算なら AARRR の Acquisition/Referral に絞る） |

## 3. 実測したサイトの現状（オージャスト）

### 3-1. ホームページ

- `<title>`: `展示会ブース制作・社内イベント企画の株式会社オージャスト｜全国7拠点`（キーワード・拠点数ともに明快）
- `<meta description>`: 約190字。デザイン・施工・撤去の一括対応、全国7拠点、再利用型「Reブース」で2回目以降2〜3割削減、廃棄とCO2削減、社内イベントまで。訴求要素は揃っている。
- JSON-LD: `Organization` / `WebSite` / `FAQPage`（Question 3件）/ `Person` / `Brand` / `ContactPoint` / `PostalAddress` を検出（3ブロック）。
- `<h1>`: 1個。
- robots.txt: `/wp/wp-admin/` のみ Disallow、sitemap 参照あり。
- sitemap: All in One SEO Pack 2.11 が動的生成。`sitemap_addl / post / page / event / creative / interview / newsrelease` ほか8本以上のインデックス。

### 3-2. 下層ページのタイトル（実測）

| URL | title |
|---|---|
| /creative | クリエイティブ制作 \| 社内イベント・クリエイティブ制作のオージャスト |
| /event | イベントプロデュース \| 社内イベント・クリエイティブ制作のオージャスト |
| /services/flow | お申し込みの流れ \| 社内イベント・クリエイティブ制作のオージャスト |
| /company | 会社概要 \| 社内イベント・クリエイティブ制作のオージャスト |
| /clients | 社内イベント・クリエイティブ制作のオージャスト（ページ名なし） |
| /contactus | お問い合わせ \| 社内イベント・クリエイティブ制作のオージャスト |

→ **下層ページは「展示会ブース」も「Reブース」も「全国7拠点」も名乗っていない。** ホームとの語彙の断絶が実測できた。

### 3-3. ドメイン構成（実測リンク）

- 本体: www.orgiast.jp
- 別ドメイン: rebooth.co.jp（再利用型ブース）、event-shop.jp（イベント資材EC）、orgiast-product.jp/sdgs/（SDGsページ）
- 外部: Facebook / Instagram（@orgiast_exe）/ LINE

## 4. 競合の実測（2026-12-16）

| 競合 | URL | 実測結果 |
|---|---|---|
| 株式会社丹青社 | https://www.tanseisha.co.jp/ | 200、title「株式会社丹青社」 |
| 株式会社ムラヤマ | https://www.murayama.co.jp/ | 200、title「株式会社ムラヤマ」 |
| 株式会社乃村工藝社 | https://www.nomurakougei.co.jp/ | 200。description は「商業施設、ホテル、オフィス、博物館・美術館、ショールームなどの展示、博覧会・イベントなどプロモーションまで…」 |
| スペース株式会社 | https://www.space-tokyo.co.jp/ | 403（取得できず。**未確認**） |

大手3社はいずれも「空間づくり全般」を名乗り、展示会ブース単独ではない。オージャストの「Reブース（再利用・2〜3割削減・CO2削減）」は、大手の総合空間提案に対して**費用と環境の2軸で差別化できる具体的な商品**であり、ここが最大の武器になる（推測ではなく、ホームの description と競合 description の比較から言える）。

## 5. ポジショニングの弱点（実測＋推測を区別）

1. **[実測] 下層ページのタイトルが全て同じ**。検索結果で「クリエイティブ制作」と「イベントプロデュース」の区別が付かず、ブース関連のロングテール（例:「展示会ブース 制作 費用」「ブース 再利用」）を拾えていない。
2. **[実測] Schema に Service / Product / Offer が無い**。Organization と FAQ 3問のみ。ブース制作というサービスの提供地域・価格帯・提供内容を機械可読で出していない。
3. **[実測] FAQ が3問だけ**。AEO（AI検索）で引用される余地が小さい。
4. **[実測] 主要資産が別ドメインに分散**（rebooth.co.jp / event-shop.jp）。リンク関係の設計次第で評価が割れる。→ 内部リンクの実装状況は今回未確認。
5. **[推測] メッセージの二重ターゲット**。ホームは「展示会ブース（B2B・出展社）」と「社内イベント（総務・人事）」を同居させており、検索意図も購買者も異なる。1ページで両方を狙うとどちらのキーワードでも弱くなる。
6. **[実測] AIOSEO 2.11**（2019年頃の版）。セキュリティ・構造化データの観点で更新余地。プラグイン更新は $0 でできるが、本番適用は人の承認が要る。

## 6. 30日マーケティングプラン（予算 $0）

前提: 追加広告費ゼロ。使えるのは既存サイト・既存SNS・既存の事例・7拠点のGoogleビジネスプロフィール・AI（Claude Code/Codex）の作業時間。

### Week 1 — 計測と土台（AI主導、人は確認のみ）

- Search Console / GA4 の現状値（表示回数・クリック・問い合わせ）をエクスポートして基準値を固定する。
- 狙うキーワードを20語に絞る（例: 展示会ブース 制作 / ブース デザイン 相場 / ブース 再利用 / 小間 装飾 東京 / 社内イベント 企画 会社）。
- `.agents/product-marketing.md` をスキルの型どおり作成（ICP・ポジショニング・競合・顧客の言葉・ブランドボイス）。下書きは本レポート付録。
- 全ページの title / description / H1 / Schema の棚卸し表を作る（本レポート §3 が初版）。

### Week 2 — オンページ修正（$0、効果が出やすい順）

1. 下層6ページの title を「サービス語 + 地域/拠点 + ブランド」に書き換え（例: `展示会ブース制作｜デザイン・施工・撤去まで一括｜全国7拠点のオージャスト`）。
2. /clients にページ名を付与（現状タイトルにページ名が無い）。
3. FAQ を3問→10問に拡張（費用相場、最小面積、工期、Reブースの条件、全国対応、撤去、など）。既存 FAQPage Schema を更新。
4. `Service`（提供内容・エリア）と `BreadcrumbList` の JSON-LD を追加。
5. rebooth.co.jp と本体の相互リンクを1本ずつ整備。

### Week 3 — コンテンツ3本（AI下書き、人は事実確認のみ）

1. 「展示会ブース制作の費用相場（小間タイプ別）」
2. 「使い捨てブースとReブースの総コスト比較（2回目以降で2〜3割削減の根拠）」
3. 「ブース制作会社の選び方7つのチェック項目」

各記事に事例写真と実績数値を入れ、末尾に問い合わせ導線。事例は既存の /creative 案件から3件を再構成（新規撮影は不要）。

### Week 4 — AEO・外部露出（$0）

- ChatGPT / Perplexity / Google AI Overviews に「展示会ブース制作 おすすめ」「ブース 再利用」等を投げ、自社が出るか・引用元はどこかを記録（施策前後の比較）。
- 7拠点の Google ビジネスプロフィールを整備（営業時間・写真・サービス・投稿）。本社以外は拠点の実在確認が前提。
- 展示会主催者・業界団体のパートナー/協力会社一覧への掲載申請（無料のもの）。
- Instagram / LINE の既存投稿を記事へ再利用（撮り直し不要）。

### KPI（30日後）

| 指標 | 測り方 |
|---|---|
| GSC 表示回数・クリック | 施策前後4週比較 |
| 主要20語の掲載順位 | GSC で週次 |
| 問い合わせ数 | フォーム/LINE の実数 |
| AI回答での自社言及数 | 週次で同じ質問セットを実行して記録 |
| 下層ページの CTR | title 書き換え前後 |

### 役割分担

- **AI（Claude Code / Codex）**: タイトル・meta・Schema・記事下書き・棚卸し表・計測。
- **人（金さん/担当）**: 実績数値と写真の事実確認、本番サイトへの反映承認、社外への掲載申請の最終OK。
- 外部送信・公開はすべて人の承認後（本セッションでは未実施）。

## 7. スキル自体の評価（導入するか）

- **有用**: seo-audit と competitor-profiling のチェック観点は具体的で、今回の「タイトル重複」「Schema不足」「FAQ3問」のような指摘に直結した。marketing-plan の AARRR 分解も $0 予算の制約下で施策を絞るのに使える。
- **注意**: 55スキルを一括導入するとコンテキストを圧迫する。オージャストで使うのは product-marketing / seo-audit / ai-seo / competitor-profiling / marketing-plan / schema / content-strategy の7つ程度に絞るのが良い。
- **導入方法の推奨**: グローバル（`~/.claude`）ではなく、マーケティング作業用のプロジェクトディレクトリに `-a claude-code` で入れる。今回の試行は `C:\Users\user\.claude\auto-session\skills-trial` に入れて終了（本番環境は未変更）。
- **未検証**: Firecrawl / DataForSEO / Ahrefs 等の MCP は未接続のため、スキルが想定する検索ボリューム・被リンクデータは取れていない。今回の分析は公開ページの実測のみ。

## 付録: `.agents/product-marketing.md` 下書き（スキル形式）

```markdown
# オージャスト プロダクトマーケティング文脈（v0.1 / 2026-12-16 下書き）

## プロダクト
展示会ブースのデザイン・施工・撤去の一括制作。再利用型ブース「Reブース」。
社内イベント（総会・キックオフ・表彰式）の企画運営。全国7拠点。

## ICP
- 出展社のマーケティング/販促担当（年間2回以上出展、予算数百万円規模）
- 総務・人事（社内イベント、100〜500名規模）
- 代理店・主催者経由の紹介案件

## ポジショニング
「捨てないブース」。大手の総合空間提案に対し、費用（2回目以降2〜3割削減）と環境（廃棄・CO2削減）で差別化。

## 競合
丹青社 / ムラヤマ / 乃村工藝社（大手・空間全般）、地域の小間装飾会社（価格勝負）。
※ SEO・価格データは未取得（MCP未接続）。

## 顧客の言葉（未収集・要ヒアリング）
## ブランドボイス（未確定・要確認）
```

## 再現手順

```bash
mkdir -p /path/to/scratch && cd /path/to/scratch
npx -y skills@1.11.0 add coreyhaines31/marketingskills -a claude-code
# 以降、Claude Code で product-marketing → seo-audit → competitor-profiling → marketing-plan の順に使う
```
