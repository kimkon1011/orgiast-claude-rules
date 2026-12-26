---
name: project_expo_index
description: EXPO INDEX 展示会情報サイト（本番稼働中）。Supabase ref/Vercel/データ鮮度の注意点
metadata: 
  node_type: memory
  type: project
  originSessionId: 85617222-581a-4d38-a234-4f5fdc5418cb
  modified: 2026-11-12T07:51:19.435Z
---

「日本最大級の展示会情報サイト」EXPO INDEX。公開展示会ディレクトリ＋一括資料請求＋出展企業ROI管理SaaS＋ブース制作RFP/コンペ比較の一体型。Reブース(展示会ブース制作)へのリード導線も兼ねる。

- **本番(独自ドメイン)**: https://expo-index.com （apex+www、Vercel購入・NS自動、SSL自動、2026-07-03 稼働）。旧 https://exhibition-japan.vercel.app も生かす(GAS同期APIの安定先。canonical=expo-index.com で重複解消のため vercel.app→独自 の全体リダイレクトはしない=POST body/authが壊れるため)。`NEXT_PUBLIC_SITE_URL=https://expo-index.com`。Vercelは.jp非対応→.com取得。ドメイン購入はエージェント不可(Vercelが拒否)＝user対話購入のみ。ICANNメール認証リンクのクリックがuser必須(未認証だと約15日で停止)
- **ローカル**: c:\Users\uers\Downloads\CLAUDE.md配布\exhibition-japan\web
- **スタック**: Next.js 16.2.6 App Router(proxy.ts convention) / React 19 / Supabase SSR / Tailwind v4 / Vercel / Claude API。event-shop-rental を下敷き
- **Supabase**: project ref `isqoyttkwyidscavwxnu`（kimkon's Org Pro `lomqzggqalifzyjspeuj`, Tokyo）。接続情報は .env.local に永続化済（`supabase db push --db-url $SUPABASE_DB_URL` で migration）
- **Vercel**: kimkon-s-projects/exhibition-japan
- **データ源**: Google Sheet `japan_exhibitions_2026`(10ZSTObaxhAPh5e8NOFTpiAhCGuMEg0deeodEEBFlnwY)。CSVスナップショット scripts/data/exhibitions_2026.csv を `npm run import` で取込(499件)。導出辞書 scripts/lib/derive.ts

**注意点**:
- **データ鮮度**: 元シートは2026年1〜5月のみ（最大 start_date=5/27）。現在日(6/15)より全件過去のため、homepageは「開催間近」→「新着」フォールバック、レコメンドRPCは日付フィルタなし(年次開催前提でカテゴリ類似)。シート更新で自然解消
- **未設定env(Vercel)**: ANTHROPIC_API_KEY（RFP生成はテンプレfallbackで動作中、キー投入でClaude生成に昇格）、DISCORD_WEBHOOK_URL（リード/RFP通知。未設定でskip）、LEAD_NOTIFY_EMAIL
- **カテゴリ未分類**: 41件が needs_review=true で category 'other'（人手レビュー or LLM補完待ち）
- 検証: `npm run import` 後の取込確認 + `node --experimental-strip-types scripts/verify-e2e.ts`（org/ROI/CPA/レコメンド/越境防止/lead の15項目, 本番DB対象・自動cleanup）

RLS方針: 公開Rテーブル(exhibitions等)=anon SELECT/書込service_role、orgスコープ=`is_org_member(org_id)` security definer、leads=anon policyなし(server action内service_role INSERT)。org作成直後の読み戻しは created_by SELECT許可で対応(0005)。

**リアルタイム同期(2026-06-15追加)**: シート→`POST /api/sync/exhibitions`(Bearer CRON_SECRET)→`lib/ingest.ts`でupsert+特徴量更新+`revalidatePath`即時ISR再検証。安全ゲート=既存公開数の70%未満のpushでは論理削除(deleteMissing)をskip(部分push事故防止)。**データは現在1125件**(ライブシートはCSVの499より大幅増。シートが一次、CSVは初期スナップショット)。**罠**: ingestの`.in(全id)`はSupabase URL長超過で400"Bad Request"→定数フィルタ全削除+id chunk(100)化で解決。sitemap/getCounts/generateStaticParamsは**1000行上限**を`fetchAll`(rangeページネーション)で全件化必須。GAS pusher: standalone clasp script ID `19Eai7uePmZsHunpSzCDTSZIBeU7ndAMft52e-VtvNHVJn02-s1Q6TSBz`(kim@orgiast.jp所有, ローカル exhibition-japan/gas/)。10分トリガー+onEdit。**要1回手動**: Script Property `SYNC_SECRET` 登録→`setupSync`実行(OAuth認可)。導出/取込は `lib/derive.ts`+`lib/ingest.ts`(app/scriptで共用、tsconfig allowImportingTsExtensions)。

**来場者・ターゲット層データ(2026-06-30追加)**: シート列6-13(来場者数合計/1日平均/職種役職/業種/企業規模/海外比率/出典年度/その他)を exhibitions に追加(migration 0008)。`visitor_count` は来場者数合計からパース(3桁以上の数)しランキング活用。GAS Code.gs readRows_ が13列送信、ingest が clean()/parseVisitorCount で格納。詳細ページに「来場者・ターゲット層」セクション、カードに来場者数バッジ、homeの注目は来場者数降順。値が"不明"/空は null 化。56件に visitor_count・17件に属性が入る(シートの埋まっているセル分のみ)。

**⚠️ ISR/revalidate の罠(重要)**: `revalidatePath('/exhibitions/[slug]','page')` は Vercel CDN キャッシュを**パージしない**(generateStaticParams 付き SSG ページ)。X-Vercel-Cache:HIT で Age が伸び続け、time-based revalidate まで更新されない。→ 公開ページの `revalidate` を **60秒** に下げて near-real-time を担保(検証済: データ変更が再デプロイ無しで~60-90秒で反映)。sitemap は3600のまま。

**デザイン(2026-07-04, Re:ブース統一)**: 参照 https://rebooth-site.vercel.app （CSS/HTMLから抽出）。**Noto Sans JP**(next/font自己ホスト, `--font-sans`, preload:false CJK)＋**エメラルド緑アクセント**(#00bb7f=emerald-600主CTA/emerald-700リンク)＋**ニュートラル基調**(stone→neutral全置換)＋ミニマル。amberは「開催まで N日」警告バッジのみ残置(意図的)。主CTAは bg-emerald-600 text-white、ヒーローは写真+from-neutral-950グラデ。

**検索流入強化(2026-07-01)**: カテゴリ/地域/一覧に intro文(可視テキスト)+ItemList+BreadcrumbList JSON-LD(`lib/seo.ts`)+キーワードtitle(「〜の展示会一覧【2026年】｜会期・会場・来場者数」)。IndexNow 実装(key=INDEXNOW_KEY, public/<key>.txt, `npm run indexnow`で全URL送信=Bing/Yandex即クロール、1155URL送信済)。GSC所有権確認メタは `GOOGLE_SITE_VERIFICATION` env で配線済(token入れれば<meta>出る)。**GSC登録はkimのGoogleアカウント必須の唯一の手作業**(URL-prefix property→HTMLタグtoken受領→env設定→確認→sitemap送信)。**罠**: ヒーロー検索inputは`bg-white`必須(濃紺背景に溶けて「検索窓が無い」と見える。Tailwind v4でinput既定bg透明)。

**展示会かぶりチェッカー(2026-11-01 追加・Codex 実装)**: `/overlap-check`（名称検索 or 日程+カテゴリ手入力）、`GET /api/overlap?slug=|start&end&category[&region][&near]`、詳細ページ「同時期の同ジャンル展示会」欄、ホーム/ヘッダー/フッター導線。純粋ロジック `lib/overlap.ts`（会期重複=full 60/前後N日=near 30 + 同カテゴリ25/関連10 + 同地域15 + 来場5万人10/1万人5、上限100。verdict: full+同カテゴリ=danger）、データ層 `lib/overlap-data.ts`、テスト `npm test`(node:test 16件)。候補(alternatives)は end_date>=今日 の同/関連カテゴリで target と前後N日超のものだけ → **DB に未来の会期が少ないと候補が出にくい**（2026-11 時点は 11〜12月分のみ）。2027年分がシートに入れば自然に増える。同時に `lib/format.ts` の会期表示が1日前にずれていた既存バグ（`T00:00:00+09:00` を getUTC* で読んでいた）を修正。プレスリリース原稿 Doc: `1ELfUNIG4Sz7dExA7DH_8SPoazT98hP2No6s95JcaIxg`（kim 所有、配信日未定）。**2026-11-04**: kim 指示でストック原稿として山田千絵美さん（web23@orgiast.jp・Discord ID 1382622755480145920、`tools/discord-dm.mjs "山田千絵美"` で一意解決）へ Doc を writer 共有＋DM 送付済み。Doc 末尾に「■ 配信前に確定が必要な項目」（配信日・件数の当日取り直し・サムネ・問い合わせ先）を追記。本文の「10月20日に公開を発表」は PR TIMES #37（datePublished 2026-10-20 11:00）で裏取り済み。配信は kim の指示後。別件の単体サイト「展示会かぶりチェッカー」（[[project-exhibition-overlap-checker]]、110 件・来場者数付き）のデータを EXPO INDEX のシートへ取り込む案は未着手。

**主催会社アプローチ(2026-11-11 着手)**: 計画Doc `1tBj7nfABa8r-l-ZxwuP_A03YWhnX4A2BDIiCWKYCz60`(kim所有)。実測: organizers.forward_email 登録0件=**一括資料請求は主催者に一切届いていない**(leads は DB+Discord通知のみ)。実リード3社(ワインハウスゲアハルト9/5・S.N CARE 9/13(4重送信バグ)・ひたちなか市デコ活10/16)未対応。2027年会期0件。**最大の主催会社=ブティックス(btix.jp)**: dxpo.jp 157件+caretex 47件=204件(全体の約18%)、先方から営業連絡多数(Webフォーム 3136 佐藤 tsubasa.sato@ / 3143 鈴木 kaito.suzuki@)。organizers テーブルは「展示会URLのドメイン」単位で主催会社名ではない(195件)。日本コンベンションサービス中野様(y-nakano@convention.co.jp)と 11/13 16:00 Meet 確定。主催者連絡先抽出: `scripts/organizer-contacts.ts`(commit 781d631, `node --experimental-strip-types --env-file=.env.local scripts/organizer-contacts.ts` → scripts/out/organizer-contacts.csv)。結果シート `1goLIvdPyGi6my1HKwXzOmT_Pl6BBMsjNUGxRw9XHAFE`(228主催/名前156/メール110/フォームのみ48/失敗78)。**送信ゲートの罠**: gmail-draft --send は「承認直前の Claude 発言に本文全文が記号なし(コードブロック可)で載っていること」を要求。`>` 引用で見せると承認が無効になり再承認が要る。初回連絡で既存スレッドが無い時は send-context-check を `--thread <下書きのthreadId>` で通す。

**SEO(学会ナビ知見移植)**: 公開ページは cookieless anon client(`lib/supabase/public.ts`)で読み、root layoutも getUser をやめ client `AuthNav` 化 → `/`=静的ISR、詳細499/カテゴリ/地域=**SSG**(generateStaticParams, ISR 10m)。JSON-LD=WebSite+SearchAction(home)/Event+BreadcrumbList(詳細)、canonical絶対URL、OGP(/og.png 要画像)、sitemap全499。同期時にrevalidateで即更新。[[feedback_account_ownership_per_resource]] [[project_co2_calculator]] [[project_gakkai_db]]
