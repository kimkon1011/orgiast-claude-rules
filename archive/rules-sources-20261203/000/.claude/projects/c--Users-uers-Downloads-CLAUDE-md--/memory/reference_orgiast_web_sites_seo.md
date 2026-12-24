---
name: reference_orgiast_web_sites_seo
description: オージャストの公開サイト3つ（www.orgiast.jp / rebooth.co.jp / rebooth-site.vercel.app）の構成とSEO監査結果の所在
metadata:
  node_type: memory
  type: reference
  originSessionId: 0c4ef21f-c9ab-48f3-a292-c5924ec6d9f2
  modified: 2026-11-19T05:50:21.752Z
---

2026-11-19 実測。
- https://www.orgiast.jp/ : WordPress（/wp/）、SEOプラグイン All in One SEO Pack 2.11（旧版）。title/H1 は「社内イベント」系、構造化データは「展示会ブース制作」系で不一致。サイトマップ本体は sitemap_*.xml.gz（/sitemap.xml は空）。
- https://rebooth.co.jp/ : Re:ブース公式。WordPress + AIOSEO v4.9.9。事例は /works/<id>/、分類タクソノミ（業種・会場・小間・価格帯・レイアウト・色）あり。JSON-LD なし、トップ H1 空。
- https://rebooth-site.vercel.app/ : Next.js の別 Re:ブースLP（Scope3/CDP 訴求）。rebooth.co.jp の全ページ固定バナーがここへリンク。noindex なし。
- 監査レポート（優先5件）: Google Doc ID 1pkWtJ-UyuGKBaE5aJ1OXJaTPLzd6oqKblYSeF0Tbk1w（kim@orgiast.jp 所有）
- PageSpeed API はキーなしだと 429。Search Console は未照会。
- 2026-11-19 反映済み（本番読み戻し）: orgiast.jp トップ title「展示会ブース制作・社内イベント企画の株式会社オージャスト｜全国7拠点」・description・keywords削除・JSON-LD www統一（AIOSEO 2.11 設定＋テーマの aeo-jsonld.php を FTPS で）。rebooth.co.jp 固定バナー（フロントページ本文の画像ブロック 1085/1086）→ /why-choose-us/・alt付与、description の Re:ブース→Reブース。rebooth-site.vercel.app に noindex,follow（301はしない: 広告・バナー着地のため）。
- 未反映: orgiast.jp H1（theme editor 不可、FTPS で header.php を直す。案は作業フォルダの header.php.proposed）と viewport width=1024px、rebooth.co.jp の H1・Organization JSON-LD・og:image PNG・works description テンプレ。
- 作業フォルダ（変更前バックアップ・スクリプト・指示書）: C:\Users\uers\Downloads\seo-work-20261119。rebooth WP/FTP 認証は Drive「ランディングページのサーバー管理情報」サーバー!C19:I20（No16 の WP パスで先に試す）。

**How to apply:** 展示会ブース集客・SEO・サイト改修の着手前に読む。順位・流入は Search Console で実測してから判断する。[[booth-kw-research]]
