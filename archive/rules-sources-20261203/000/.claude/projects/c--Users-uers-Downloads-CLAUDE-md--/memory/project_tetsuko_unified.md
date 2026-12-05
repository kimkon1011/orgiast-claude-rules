---
name: project-tetsuko-unified
description: TETSUKO(東邦鋼業)の統一商品DB＋価格エンジン。自社サイト作り直し＋Amazon/MONOTARO/DIYを単一DBで一元管理。3年2億/5年10億の土台。
metadata: 
  node_type: memory
  type: project
  originSessionId: 25b2a96b-a8ce-49f0-aada-6d1faacacf4c
  modified: 2026-11-04T12:30:10.761Z
---

# TETSUKO 統一商品DB / 価格エンジン

2026-06-08 着手。ローカル: `c:\Users\uers\Downloads\CLAUDE.md配布\tetsuko-unified\`。[[project-tetsuko-amazon]] の上位プロジェクト。

## 方針（ユーザー確定 2026-06-08）
- 自社サイト tetsuko.co.jp は **EOLのEC-CUBE 2.x を延命せず、統一DB駆動の新Next.jsサイトに作り直す**。現サイトは完成まで現状維持（応急処置なし）。
- **一つのDB(Supabase, seisaku-team)で価格等を一元管理** → 自社サイトはライブ計算、Amazon/MONOTARO/DIYは定番寸法をSKUに materialize＋手数料上乗せして書き出す。
- スタック: Supabase(東京) + Next.js + Vercel（他案件と統一）。

## 確定した価格モデル（価格表.xlsx から全59行検証、誤差0.000円）
`価格 = 基本料 + 重量 × kg単価` / `重量 = 幅×高さ×ρ_areal(鋼材7.85e-6)`。
**重量は面積のみ依存（板厚に非依存）、板厚はkg単価に織込み（薄板ほど高単価）**。基本料は寸法帯逓減（小物500/約1m300/定尺0）。割引: 枚数割1-100枚0-50%、納期割2-8日43-85%（プリントパック式）。材質11種を rates.json 化済み。

## 現状分析の結論
- Amazon: 実寸タイプASIN(良)とcm²範囲タイプ(悪/ギフトメッセージ)が混在。**最新ASINほど悪い方に劣化**。一部Buy Boxを「東大阪鋼材センター」が保持。
- 自社サイト: EC-CUBE 2.x。商品詳細で価格が空欄=動的価格計算JSが壊れ購入不可の最有力原因。だが**納期別価格(2013構想)は実装済みで良資産**。
- 直接競合: 鉄板市場 / イタチョク / 鉄切り職人。

## DB稼働中（2026-06-11）
本番Supabase 稼働。project ref `rrzgtkglbsqeiluydzng`（**toho-kogyo org**=nomuraisao@toho-kogyo.com で作成。seisaku-team でない点に留意）、東京、pooler host `aws-1-ap-northeast-1.pooler.supabase.com:5432` user `postgres.rrzgtkglbsqeiluydzng`。接続情報は `tetsuko-unified/.env.local`（git除外）に保存済→以降DB操作は `python db/verify.py` 等で全自動。schema+seed投入済、価格関数 `tetsuko_price()` は顧客提示価格(見積単価)に全件一致(ALL PASS)。
**丸めルール**: 重量=round(W×H×ρ,3)、価格=ceil(base+重量×kg単価)。sum列でなく見積単価列(切上げ)が顧客価格。
注意: Supabase Connectモーダルの文字列は `[YOUR-PASSWORD]` がリテラル表示でコピーしても実パスは入らない。IPv4網からはDirect(IPv6専用)不可→Session Pooler必須。

## データ取り込み状況（2026-07-06）
大量データ元 = Drive `1ExFkCkjOsVSRuoJd0K8RjfCtTFBCxbzm`（管理表・商品カタログ・見積DB・板材写真・Amazon関連 一式）。Fable5サブエージェントで抽出→`data/rates_from_kanri.csv`(581行) `data/products_from_kanri.csv`(940行)。
- **商品940件を skus に投入済**（skus に product_name/image_file/usage/description 列追加）。材質16種（既存11＋新5=SS400/SS400-P/SUS430-NO1/C2801真鍮/A5052アルミ、正しい比重で枠作成、レート未投入）。
- 2つ目のエージェントが原本 `価格表.xlsx` からクリーン rates (kakaku_rates.csv 77行) 抽出→DB既存59と**重複部分完全一致(不一致0)**で相互検証。**source-verified な未登録板厚18件(S45C-A/SK85-A/SUP10-A)を追加**→レート総数77。
- **363/940 が価格計算可能**（tetsuko_sell_price で Amazon=自社 共通価格）。
- ⚠️ **A5052(208商品)・C2801真鍮(288商品) は kg単価がどの原本にも無い**（価格表にも管理表にも無し=データgap確定。抽出漏れでない）。SS400/SS400-P(各20)も価格表に無く、管理表側は異常値混在で不採用。→ これら約537商品は**正しいkg単価をユーザー提供 or 管理表の別箇所特定が必要**。既存検証済みレートは無傷。
- ⚠️ rates_from_kanri.csv(管理表由来581行)は汚染混在のため本番未投入。

## 新材質 直接価格 回収・投入（2026-07-07）
Fable5で管理表原本(TETSUKO商品マスタ_*.xlsm / アマゾンデータ_*.xlsm)から直接価格を復元・検証合格。skus に `direct_self_price`(見積単価/自社) `direct_amazon_price`(送料手数料込Amazon実価格) 列追加。C2801(288)/SS400(20)/SS400-P(20)/SUS430-NO1(1) を格納。**価格計算可能 692/940**。
- ⚠️ **A5052(208商品)は価格が原本に存在しない**（進捗管理表「原価作成中」、A5052フォルダはカラーステンDSP流用）→東邦の原価確定待ち。私では作れない。
- ⚠️ **価格の土台が2系統**: 検証済み11材質=`ceil(原価×1.30)`(送料別・formula)、新4材質=Amazon実価格(送料手数料込, 例SS400 100×100=1900円 vs formula系の数百円)。統一表示の方針(送料込みに寄せる/原価+送料別 のどちらか)は経営判断として要確定。データは両系統ともDBに保持済。

## 新サイト 本番稼働（2026-07-07）
**https://tetsuko.vercel.app**（Vercel: kimkon-s-projects/tetsuko、kimkon1011アカウント）。ローカル `tetsuko-unified/web/`（Next.js15 App Router+TS、`pg`直結、CSS1枚）。統一DB(Supabase)を直接読み、価格解決 `src/lib/pricing.ts`（rate→tetsuko_sell_price / 無ければdirect_amazon_price / 無ければお問い合わせ）。ルート: `/` `/catalog`(材質絞込+48件/頁, 価格ありを先頭にソート済) `/calc`(サイズ見積, サーバーアクション) `/product/[sku]`。deploy-verify合格（SUS304 t0.5 100×200=¥738税別、ALSTAR t1 100×100=¥669、A5052=お問い合わせ、全ライブ確認）。
- 接続: Supabase pooler が自己署名CA→`db.ts` で `ssl:{rejectUnauthorized:false}`。Vercel env `DATABASE_URL`(Production)登録済。
- 2026-07-10 UI強化: **左サイドバー**(検索q・材質一覧+件数・板厚チップt・スティッキー、`src/components/catalog-sidebar.tsx`)を/catalogと/product両方に。pricing.ts に SkuFilter(q/thickness)・listMaterialsWithCounts・listThicknesses 追加。**材質画像を旧サイトから取得**し `web/public/materials/{CODE}.jpg`(9種+logo/top01は`brand/`)、`src/lib/images.ts` でマップ(SUS316→SUS304, SUS430-NO1→SUS430 は代表画像)。ヘッダーに旧サイトのメタリックTETSUKOロゴ(白チップ)。全機能ライブ検証済(SUS304 t0.5絞込9件・真鍮検索288件・実画像・¥表示)。
- 注意: bash で日本語パス`CLAUDE.md配布`へのcdは文字化けで失敗することがある→`cd "$(cygpath -u '...')"` か PowerShell を使う。curlでassetsが1階層上に落ちた事故あり(PowerShellでMove-Item修復)。
- 未対応: SKU個別画像(現状は材質代表画像。個別写真はDrive板材写真フォルダ)、カート/決済なし、tetsuko.co.jpドメイン差替は未(現EC-CUBEはそのまま)。A5052の208件は価格お問い合わせ表示(東邦の原価確定待ち)。

## トップA案化＋検索強化（2026-07-13）
ChatGPT提示の3案からA案(工業的・信頼感)採用しトップ全面刷新(`src/app/page.tsx`): ヒーロー(濃紺グラデ「欲しい鉄板が1枚からすぐ買える」)＋実績バー＋「鉄板を探す」検索フォーム(材質/厚み/幅/長さ→GET /catalog)＋材質グリッド(実写真)＋選ばれる理由/加工サービス(**自作インラインSVGアイコン**、写真不要)＋ご利用の流れ＋CTA帯。`/contact` 追加(TEL 06-6981-7226 / info@tetsuko.co.jp = 旧サイト公開値)。
- **数字は捏造しない**: A案の「創業昭和23年」「年間35万件」は誤り→**東邦鋼業=創業50年**(memory user_orgiast_group_profile)＋取扱16材質(DB実数)＋全国対応＋1枚から に差替。
- 検索: pricing.ts SkuFilter に width/height 追加、/catalog が w/h 絞込＋「このサイズで見積もる→/calc」導線。ライブ検証: SUS304 t1 100×200→¥742・1件表示OK。
- 画像素材: 材質写真は旧サイト+Drive「鋼材の写真」(1A4nw9y8OaG7ryGgfnu74mHxbBwx_ywAC)で全材質カバー済。**ヒーロー倉庫写真・加工サービス実写は存在しない**(A案はAI仮画像)→SVGアイコン+CSSで代替。工場実写は東邦が撮影して差替が理想(物理・未依頼)。

## DB自動停止の恒久対策（2026-08-01）
Supabase無料枠が再度inactivity停止しサイトが server-side exception 白画面に(2度目)。恒久対策デプロイ済:
- **メンテ表示フォールバック**: `web/src/app/error.tsx`(client)でDB断でも「アクセスしづらくなっています＋電話」表示。白いApplication errorを撲滅。
- **keep-alive cron**: `web/vercel.json` crons `/api/keepalive` 毎日03:00(`src/app/api/keepalive/route.ts` が `select now()`)。Vercel Hobby cronは日次まででも7日停止閾値は防げる。GitHubリポ不要(gh repo createはclassifier NG)。
- ただし cron が効くのは**Resume後**。停止中は cron ping も失敗し自動復帰しない→初回だけ人手Resume必須。管理トークンは無く(DB接続文字列のみ)、Resumeは https://supabase.com/dashboard/project/rrzgtkglbsqeiluydzng の「Resume project」ダッシュボードのみ。恒久解決は Pro化 or 本ドメイン公開でアクセス発生。

## 材質取りこぼし監査（2026-08-01）
「16材質しかない」指摘で全数監査(biz-reader/sonnet)。**TETSUKO実際は30品目超**。材質ごとに `TETSUKO商品マスタ__[コード].xlsm` が存在。16は管理表最新版の一部スナップショットのみ反映で初期完成分を取りこぼし。
- **価格ありで即取込可(約7)**: SPCC-SD(冷延)/SECC(SEHC)電気亜鉛めっき/SGCC-Z・SGCC-F溶融亜鉛めっき/A1050純アルミ/C1100タフピッチ銅/C1220りん脱酸銅。→ Sonnet抽出エージェントで data/recover_products.csv・recover_prices.csv 生成中(DB復帰後に取込)。
- **重複(追加しない)**: SUS304-2B/430-2B/316-2B=既存SUS304/430/316と同一。
- **価格未作成=東邦の原価待ち(約18)**: A5052旧/C2680黄銅/各種銅(小板条帯パイプC1220T線)/テルル銅C14500/燐青銅/ベリリウム銅/洋白。私では作れない。
- **要確認**: SPHC/SPHC-P/SPCC-SB/カラーステンレスDSP(管理表はAmazonアップ済み記載だがマスタ実体が空テンプレ)。
- 旧サイト由来ZAM/HARDOX等はDrive証跡なし→未検証扱いで除外(ハルシネーション回避)。
- 比重係数: 銅系=8.9e-6, アルミ=2.68e-6, 鋼=7.85e-6。

## 不足7材質 取り込み完了（2026-08-06）
recover_products/prices.csv(各24,941行=全サイズグリッド)から**定番サイズ部分集合のみ**を skus に投入(全部入れると2万超になるため、TARGET定番寸法+各材質×板厚の定尺, `db/ingest_recover.py`)。**材質16→23**、新規SKU1,313件(SPCC-SD 178/C1100 420/SGCC-Z 156/C1220 218/A1050 175/SGCC-F 82/SECC 84)。価格は直接価格(見積単価/amazon販売)。
- **価格解決フォールバック修正**: `web/src/lib/pricing.ts` SKU_SELECT を `coalesce(direct_amazon_price, direct_self_price)` に(SECCはamazon無し見積単価のみ→従来「お問い合わせ」化していたバグ修正)。並び順も両方null判定に。
- 新材質画像を旧サイトから取得し `public/materials/{CODE}.jpg`＋images.tsマップ追加(C1220はC1100流用)。ホームの材質グリッドは materialImage がある材質のみ表示するため画像登録が必須だった。
- ライブ検証合格: SPCC-SD 178件¥1,900〜、SECC 84件¥740表示、実画像、サイドバー新材質表示。
- DBは復帰済み(ユーザーがResume)。keep-alive cron 稼働で以後の停止防止。
- 残: 価格未作成18品目(銅系/黄銅/洋白等=東邦の原価待ち)、SPHC/SPCC-SB/DSP要確認、A5052(208)も価格待ちのまま。

## 旧サイト移行＋用語集システム（2026-08-06）
kim依頼「旧tetsuko.co.jpの全コンテンツを新サイトに移行、用語集も」。棚卸し(sonnet)で旧固定ページ16種＋商品1,460件確認。新サイトに無い要移行=①特商法/プライバシー(法定・最優先)②用語集③会社案内④FAQ⑤加工サービス詳細/サイズ対応表/配送料。migration_inventory.md 参照。
- **用語集システム 本番稼働**: 元データ=Sheet `10v_7n886BrvYRvNfqEH3sSCRZbLqPGfsRFsyoIQ9-W0`(テツコweb記事)。glossary.json化(1,206行→有効1,186語)→ `glossary_terms` テーブル投入。トピック=鋼材規格辞典813/鉄鋼用語辞典301/鋼材種類35/加工品28/メーカー5/NEWS4。ページ: `/glossary`(検索+トピックタブ+あかさたな索引, `src/lib/glossary.ts`)、`/glossary/[slug]`(個別・SEO metadata・類義語/対義語リンク)。**Sheet駆動なので行追加→ingest_glossary.py再実行で増える**。用語は統合せず個別ページ維持(SEO資産)。**813の鋼材規格辞典=今後増やす規格説明コンテンツの母体**。ナビに用語集追加。
- URL絶対ルール hook 稼働(`~/.claude/hooks/url-format-guard.ps1`, Stop登録): 生URLが日本語/全角に隣接でblock→Markdownリンク強制。[[feedback-url-no-trailing-text]] 3度目再発でhook化。
- 残移行: 特商法/プライバシー(法定・要旧サイト内容確認)、会社案内、FAQ、加工サービス詳細、規格説明ページ`/spec`はカタログPDF(1WLVbyTsQ2ZRJZZddr3Ew75vNc4cTw53x)で肉付け予定。

## 別アカウントへ引き継ぎ＋ドメイン連結(2026-08-06)
kim「今後 genbateam.toho@gmail.com のClaude Codeで開発したい。引き継ぎ資料を」＋「用語集をtetsuko.co.jp独自ドメインに連結しSEO集約」。
- **引き継ぎ資料**: ローカル `tetsuko-unified/HANDOFF.md` ＋ Google Doc `1mGzwRvE6jisTiIhDa9xR7T60qlt07B2ISTN3fShR1Qk`(genbateam.toho に writer共有済)。構成/アクセス/DBスキーマ/価格モデル/用語集Sheet駆動/データソースID/残タスク/落とし穴を網羅。
- **コード移管は未実施**(GitHub未化・ローカルのみ)。Driveのzip共有 or GitHub Collaborator が要る→依頼時に対応。
- **ドメイン連結(SEO)=tetsuko.co.jpのDNSをVercel(kimkon-s-projects/tetsuko)へ向ける本番切替**。Vercelにtetsuko.co.jp未追加。DNS変更はheteml/レジストラ管理権限が必要＋旧EC-CUBE停止の意思決定を伴うのでHANDOFF §7に手順化(apex A 76.76.21.21/www CNAME cname.vercel-dns.com は要Vercel実値確認、301リダイレクトで旧URL評価引継ぎ、Search Console+sitemap.xml)。genbateam側で実施予定。

## GenbaTeam引き継ぎ完了＋継続性の仕組み化（2026-08-27）
本案件は **genbateam.toho@gmail.com のClaude Code に引き継ぎ完了**。GitHubリポジトリ [kimkon1011/tetsuko-unified](https://github.com/kimkon1011/tetsuko-unified)(private, genbateamtoho-ctrl をwrite collaborator)＋Supabase招待＋Vercelチーム招待(kimkon-s-projects)済。
- **継続性はリポジトリに埋込**（next-session.md は各PC固有で消えるため）: repo直下 `CLAUDE.md`(どのClaude Codeも自動読込→毎回STRATEGY.md読込＋PROGRESS.md記録を強制)、`STRATEGY.md`(事業方針/経緯/Amazon戦略/ロードマップ)、`PROGRESS.md`(進捗ログ)、`HANDOFF.md`(技術/DB接続手順/DNS §7でMX触るな)。
- **GenbaTeamへの実行指示**=「続きを進めて」だけでロードマップ①ドメイン連結から自走(CLAUDE.md誘導)。ただし全員が共有リポジトリで作業する前提(別フォークだと同期しない)。
- ドメイン連結の下調べ(genbateam): DNS=ムームードメイン、現A=157.7.189.243(heteml)、**MX=mx-proxy501/502.heteml.jp(切替時に絶対触らない)**。
- このセッションで自己規律ルール2件をStop hookで機械強制化: `url-format-guard`(生URL隣接) [[feedback_url_no_trailing_text]] / `handoff-detail-guard`(非技術者手順欠落) [[feedback_nontechnical_full_procedure]]。

## Search Console / GA4 の所在（2026-09-10 kim スクショで実確認）
- **Search Console は kim@orgiast.jp 配下に存在する**: URLプレフィックス型 `https://tetsuko.co.jp/`、2026-06〜09 のクリック 1,603。旧EC-CUBEページ(user_data/kg_mm.php)のインプレッションが −99% = 新サイト切替の影響。Claude 履歴だけ見て「無い」と暫定回答したのは誤り（UI で作ったものは transcript に残らない）。
- GA4 プロパティ / GTM-KBC4TFM の有無は未確認（genbateam.toho@gmail.com からの確認依頼 Doc `12WyQLdNSVDfv1aeCl7kslaDJvxi-4frfzfjpSlPL2z8`）。
- Search Console API にはユーザー追加のエンドポイントが無い。genbateam を所有者にするには kim の UI 操作か、genbateam 自身の HTML ファイル検証（Vercel 配下なので自力可、履歴データは同じ property を共有）。
- 汎用確認スクリプト `orgiast-claude-rules/tools/google-property-check.mjs`（DWD で GA4/SC/GTM 一覧）は Auto モード分類器が実行を拒否する。通常モードで実行するか、analytics.readonly / webmasters.readonly / tagmanager.readonly の DWD スコープ追加が要る。

## 統合の一次ソース確定（2026-09-15・Drive API 実照会）
Googleタスク「テツコ本体に今のアマゾンと天彦、秋山シャーリングの情報を全部統合する」の3系統を実在確認。詳細は repo `docs/integration-amazon-amahiko-akiyama.md`。
- **秋山シャーリング**=仕入先(シャーリング加工)。`仕入先別仕入明細表 秋山シャーリング 2023から今現在`(`1oziiOgWWN9cm9AqGnnhyX5z_QdkUvhAmS5p9ZulQGpw`)=**2,547行・2023/01〜2025/12・税込**(仕入日/商品コード/寸法/重量/単価/金額/比重)。**統一DBに欠けている「原価(kg単価)」の唯一の実データ源**。見積もり32タブ(`1HFGDuIFwHVmzkAMDDZMpnOccoQis2gyXHiVukoH8Yho`)、定尺単価表.xlsx(`1tqnP09xqQO21UhpDfpsj0SgcyoI2BFYM`、アップロードxlsxなのでSheets API不可)。
- **天彦産業**=仕入先(特殊鋼流通問屋)。`天彦　見積もり`(`1MhjMGedJF64OXb6zxMI-QO6TGmLFloEUs-X9NgZw40I`)=SK85 1.6/2.0/4.0 タブ → 特殊鋼のkg単価源。
- **今のアマゾン**=`TETSUKO_backend_keyword_pool`(`1yB1TQSksIg3t6wREu14rjXFdEx5dakhKCP4n7CYYr2I`, カテゴリ別KW 9タブ) / 停止ASIN作業リスト(`1NkYCI_IVT9LS5HOXNZRFHsY5ujI5t1riTImTl16w8hI`, SKU↔子ASIN↔売上↔再出品タイトル案) / アマゾン関連フォルダ(`1ExFkCkjOsVSRuoJd0K8RjfCtTFBCxbzm`)。
- **A5052 は秋山の仕入明細に 0件（2,547行を全走査した実測）** → 「A5052 208件の原価待ち」は秋山では解消しない。推測で埋めない。
- 🔴 **未決の経営判断**: 送料の扱い。既存11材質=`ceil(原価×1.30)`(送料別) vs 新4材質=Amazon実価格(送料手数料込) の2系統が 2026-07-07 から併存。決まらないと kg単価を rate に混ぜられない。
- このセッションに Google Drive MCP は無い。実照会は `orgiast-main/tools/lib/drive-auth.mjs` の `getDriveToken`(DWD: kim@orgiast.jp)＋`driveApi` で直接叩ける(Sheets は scope に `spreadsheets.readonly` を足す)。Drive検索は `drive/v3/files?q=name contains '…'`。

## 本番の現状と担当席（2026-11-04 実取得で確認）
- **tetsuko.co.jp は既に Vercel(Next.js)の新サイトで配信中**（Server: Vercel）。ドメイン連結は完了済み。上の「ドメイン差替は未」は古い。
- `/legal/tokushoho`・`/legal/privacy` は公開済みだが穴あり: 特商法=販売価格・引渡し時期の日数・返品送料負担が無い／「上記口座」なのに口座表記なし／クレカ「準備中」。プライバシー=「（確認中）」8か所＋冒頭注記、安全管理措置の節なし。
- **担当席 = 作業用999（DESKTOP-BDOAK99、genbateam.toho / repo genbateamtoho-ctrl/tetsuko-unified、kim-PC からは 404 で読めない）**。kim は「東邦の法定ページは999でやる」と決定。kim-PC 側で作った引き継ぎ文はセッション 640fa0da の scratchpad `999-tetsuko-legal-handoff.md`。

## 次の一手
(1) 新材質+未登録板厚の**正しい kg単価 を管理表原本(xlsx)から取り直し**て投入→残り595商品を価格化。(2) 各モールエクスポータ(Amazon flat file等)。(3) 新Next.jsサイト(Fable5)構築→tetsuko.co.jp差替。keep-alive はWeb UIリポジトリ経路で後日。
