---
name: project_makimono_sns
description: マキモノ（AI指示書マーケット）のX自動投稿システム。別Xアカウント・別リポで立ち上げ、引き継ぎ資料あり
metadata:
  type: project
---

**マキモノ** = AI指示書（プロンプト/MDファイル）のマーケットプレイス。https://makimono-md.vercel.app （運営：株式会社オージャスト）。コンセプト「ゼロから作らせない。巻物を、読ませる。」＝実績ある指示書をAIに読ませ最短ルートで動かす。使う側=トークン/試行錯誤削減、出品側=知見の資産化・在庫なし副業、開発者=認証不要APIでエージェントから利用可。対象客層=個人開発者/AIエンジニア/プロンプト作成者/AI副業層（AI代行堂＝中小経営者とは別）。

**X自動投稿システム（2026-07-23 構築）**: ローカル `Downloads/CLAUDE.md配布/makimono-sns-poster/`。AI代行堂の tanom-sns-poster を複製。**別Xアカウント・別APIキー・別GitHubリポ(予定 kimkon1011/makimono-sns-poster)で完全分離**。構成: poster.py(queue先頭1件投稿・長文自動スレッド分割・DRY_RUN対応)／queue.json(Sonnet 5生成49本済)／generate_makimono_posts.py(ANTHROPIC_API_KEYは tanom-ai/.env.local 流用・上書き生成)／.github/workflows/post.yml(cron 日本時間08:00/12:30/20:00)。

**引き継ぎ資料 = `makimono-sns-poster/HANDOFF.md`**（これ一本でセットアップ可）。**Googleドキュメント版=ID 1OY2vBdNehAyefd3A1FNtyY-EmqBwu8UAYFgHrxZ9_OI**（「作業ファイル」フォルダ、docs.google.com/a/orgiast.jp/document/d/…/edit、orgiast.jpドメイン閲覧継承。外部担当者へはshare_fileで個別メール共有）。2026-07-23にXアカウント作成の詳細手順(§1)とGoogle広告セクション(§6 マキモノ_検索・キーワード・広告文)を追記。share_fileツールは特定メール/グループ宛のみ(anyone-with-link不可)。人間作業=①マキモノ専用Xアカウント作成(認証まで)②Developer Portalで App作成・**権限Read and Write→設定後にAccess Token再生成(しないと投稿403)**・4キー取得。Claude自動=③`gh repo create`+`gh secret set`でリポ作成・キー投入(キーは1回共有)④動作テスト。**X API投稿は402従量課金になる場合あり(AI代行堂立ち上げ時もクレジット追加要)**。未実施=Xアカウント作成・API取得待ち。[[project_tanom_ai]] と同設計。
