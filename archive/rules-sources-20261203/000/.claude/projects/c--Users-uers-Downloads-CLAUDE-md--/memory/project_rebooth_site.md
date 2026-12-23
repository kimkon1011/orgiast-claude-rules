---
name: project-rebooth-site
description: 株式会社Reブース 公式LP (rebooth-site.vercel.app)。Next.js 16 + Tailwind 4、Vercel直接デプロイ
metadata: 
  node_type: memory
  type: project
  originSessionId: e15415c2-f1d3-440f-9619-1cfa49a2a957
  modified: 2026-09-29T16:13:26.023Z
---

# Re:ブース 公式LP

## 本番URL

- **https://rebooth-site.vercel.app**

## 購入導線（2026-07-06 接続）

本番販売ページ = **https://orgiast-product.jp/sdgs/** (WordPress、価格表 `#cost` / 問い合わせフォーム `#contact` / 事例 `category/case`)。LP の役割 = 大手サステナ担当への Scope 3 訴求 → 販売ページへ送客:
- ヒーローCTA「Scope 3 削減効果を試算」→ `/sdgs/#contact`
- ヒーロー副CTA + ナビ「価格表」+ 数字セクション中間CTA → `/sdgs/#cost`
- CTAセクション: フォーム / 価格表 / `tel:0120487121` / 事例 / mailto の5導線

## LP 全面リニューアル (2026-08-20)

booth-lab.jp/lp/campaign4 (展示会装飾ラボ / サムライソード) の CVR 構造を移植して
`app/page.tsx` を全面書き直し。**訴求主軸を Scope3 専門から「出展担当者のコスト・手間」へ転換**し、
Scope3/ISO 14067 は後半 `#co2` に圧縮して残す2層構成。仕様書は repo 内 `SPEC-LP-REBUILD.md`
（旧版は `page.tsx.bak-20260820`）。

セクションid順: top / issues / market / reasons / services / price / offer-1 / cases / co2 /
areas / flow / offer-2 / faq / company

移植した booth-lab のエッセンス:
- モバイル画面下部の**固定CTAバー**（電話 + 無料相談）+ sticky ヘッダー
- 悩み4カード(ISSUE 01-04) → 「全部なくせます」帯
- ワンストップ業務領域を**6カテゴリ×5-9項目の網羅リストで量で殴る**（中間マージンなし訴求）
- 中間オファーブロックを**2回繰り返す**（`OfferBlock`。診断で出すもの4点 + 「こんな方も」チップ5個）
- 対応エリア/主な施工会場の列挙、4ステップの流れ、FAQアコーディオン、パッケージ価格表

**最大の武器 = 初回 vs 2回目以降の2列価格表**（`#price`、実データ・税別運搬費別）:
1小間A ¥815,350→¥633,650 / 1小間B ¥723,350→¥541,650 / 2小間A ¥1,388,970→¥995,670 /
2小間B ¥1,223,370→¥830,070 / 3小間A ¥1,695,590→¥1,207,960 / 3小間B ¥1,474,760→¥987,160 /
4小間A ¥1,886,920→¥1,339,520 / 4小間B ¥1,629,320→¥1,081,920（削減率 -22.3%〜-33.6%）

**意図的に作らなかったもの（捏造回避）**: お客様の声・メディア掲載実績・DL資料PDF。
booth-lab の「850社/2000件」等の他社実績は転記禁止。資料DL枠は「無料プラン診断30分」に置換。

その他の実データ: 年間75〜100件サポート / 77,000社・73.9%が木工廃棄(弊社調べ) /
第11回SDGsビジネスホープ賞 / ガルバリウム鋼板990×2700×22mm 約22kg / 展示台兼搬送ケース
900×793×450mm 約28kg / 0120-487-121 / オージャスト7拠点。
**ブランド表記は「Reブース」（コロンなし）で全置換済み。**

検証: `npm run build` + Playwright 375/768/1280 で横スクロール0・アンカー21件全解決・
JSエラーなし・必須/禁止テキスト検査を本番URLでも PASS。

## 廃棄ゼロマーク + /mark ページ (2026-09-07)

Reブース施工ブースに掲げる「Reブース 廃棄ゼロマーク」を制作し、説明ページ **https://rebooth-site.vercel.app/mark** を追加。
- 正式文言(一字一句固定): `このブースは廃棄ゼロを目指した使いまわしできる素材で作っています`。ブランド表記は `Reブース`(コロンなし)
- 資産: `public/mark/` に badge / horizontal / mono / white / symbol の SVG、`public/mark/png/` に 512/1024/2048 + white-bg + `og-mark.png`。QR は `/mark` へ
- **シンボル・月桂樹・ロゴタイプは公式 `認証ロゴ.pdf` (Drive 認証ロゴ フォルダ 1-DrH3g3mTeboSpTWn8TrHjsbj25zl20u) から PyMuPDF `page.get_svg_image()` で抽出した実ベクター**を流用(手描き再現は形が崩れたので禁止)。抽出元は `public/mark/source/official-cert-mark.svg` に保存。path 出現順: 0-1 六角シンボル / 2-3 R,e / 4 コロン / 5-7 ブース / 8-9 認証 / 10-29 右月桂樹 / 30-49 左月桂樹
- PNG 書き出しは `scripts/render-marks.mjs`(sharp をリポジトリ外に `npm i sharp` して NODE_PATH で実行。Windows は Noto Sans JP VF が入っているので文字が出る)
- LP には `#company` 直前のマーク導線と、フッター「廃棄ゼロマーク」リンクを追加。sitemap / llms.txt にも追加
- git: この回で 08-20 の LP リビルドも含めて初コミット (43f9c89)。remote なし
- 本番検証: HTTP 200 × 9 / タグライン一致 / 375・1280 で横スクロール0・画像全ロード・JSエラー0 / ダウンロードリンク10件 200

## ロゴ/favicon 修正 (2026-09-30)

Googleタスク「Reブースのロゴを修正する」の消化。旧LPの **favicon が Next.js 既定ロゴ（黒丸に三角）のまま**だったのを公式 Reブースマーク（六角形シンボル）へ差し替え。あわせて共有時のロゴ(OG画像)を追加。
- 生成元 = 公式サイトの favicon `https://rebooth.co.jp/wp-content/uploads/2026/06/favicon-450x450.png` と、公式ワードマーク `…/2026/05/logo-dark.svg`（`REB∞TH.` viewBox 0 0 212 37 / fills #E60012・#141414）
- 生成物: `app/favicon.ico`(16/32/48/64/128/256 内蔵 ICO) / `app/icon.png`(512) / `app/apple-icon.png`(180) / `public/og-rebooth.png`(1200x630 白地に REB∞TH.)
- `app/layout.tsx` に openGraph.images + twitter(summary_large_image) を追加
- `public/llms.txt` の禁止表記「Re:ブース」×3 → 「Reブース」
- commit `b2fb8ec`（branch=master）/ dpl_2BirjYvJFUjAejC4BfBFZXKgbyyD。本番 https://rebooth-site.vercel.app で favicon(ICO内蔵PNGを目視)・og:image・llms.txt を**実物確認済み**
- 資産生成の使い捨てスクリプト: `.claude/auto-session/work/build-rebooth-assets.mjs`（sharp は rebooth-site/node_modules のもの）
- **このリポジトリは remote 無し**（GitHub 未作成）＝PR/CI 不可。ローカル commit + `vercel deploy --cwd … --prod --yes` が正規の反映経路。
- **残**: 新公式 rebooth.co.jp（WordPress）の og:description/本文に「Re:ブース」3箇所が残存（2026-07-10 全社ルール違反・要WP修正）。

## 構成

- Next.js 16.2.9 (Turbopack, App Router) + TypeScript + Tailwind v4
- 単一ページ (`app/page.tsx`) アンカーナビゲーション
- Vercel kimkon-s-projects/rebooth-site にホスティング
- GitHub repo は **未作成**（classifier の "Create Public Surface" ブロックを回避。必要なら private repo として後付け可）
- ローカル: `c:\Users\uers\Downloads\rebooth-site\`

## 訴求コア

- CO2削減 **77%**（ISO 14067準拠、1案件あたり比較）
- 機能単位 1.70 vs 7.35 kg-CO2e/(m²・日)
- 廃棄段階ゼロ化が最大削減源
- 業界シェア50%達成時: 3,300〜6,600トン/年廃棄削減 (中規模の町1つ分の家庭ごみ全量)、約37億円/年コスト削減
- 顧客 Scope 3 Cat.1 組み込み用 CSV + ISO 14067 形式 CFP レポート

## 会社情報（フッタ・会社概要セクション）

[[user-orgiast-group-profile]] に準拠:
- 社名: 株式会社Reブース (Rebooth Co., Ltd.)
- 代表: 金 功勇 (きむこんよん)
- 所在: 東京都豊島区西池袋1-17-7 池袋カトエールビル4F
- 設立: 2026年4月1日 (事業承継は2022年〜)

## デザイン

- 黒 (`bg-neutral-950`) / 白 / `neutral-50` / emerald-500 アクセント（CTAと数字のみ）
- Noto Sans JP, scroll-smooth で全アンカーリンク
- レスポンシブ (mobile-first)

## 再デプロイ

```bash
cd c:\Users\uers\Downloads\rebooth-site
vercel deploy --prod --yes
```

または local で編集 → vercel CLI で push。

## 残課題

- GitHub repo (private) 作成して履歴管理に乗せる
- HP `http://www.orgiast.jp` の代わりに新ドメイン（例 `rebooth.co.jp`）が取得されたら DNS 切替
- 第三者検証取得後に「ISO 14067 検証済み」バッジ追加
- 実案件 BOM で算定数字を実証値に置換 (現在は業界推計)
- お問い合わせフォーム（現在は mailto のみ、後日 Resend/Vercel Functions で実装可）

## 関連

- [[user-orgiast-group-profile]] 会社情報の単一情報源
- [[project-co2-calculator]] このLPの数字の出元
