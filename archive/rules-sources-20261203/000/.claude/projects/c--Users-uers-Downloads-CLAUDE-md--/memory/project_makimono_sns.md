---
name: project_makimono_sns
description: マキモノ（AI指示書マーケット）のX自動投稿システム。別Xアカウント・別リポで立ち上げ、引き継ぎ資料あり
metadata:
  type: project
---

**マキモノ** = AI指示書（プロンプト/MDファイル）のマーケットプレイス。https://makimono-md.vercel.app （運営：株式会社オージャスト）。コンセプト「ゼロから作らせない。巻物を、読ませる。」＝実績ある指示書をAIに読ませ最短ルートで動かす。使う側=トークン/試行錯誤削減、出品側=知見の資産化・在庫なし副業、開発者=認証不要APIでエージェントから利用可。対象客層=個人開発者/AIエンジニア/プロンプト作成者/AI副業層（AI代行堂＝中小経営者とは別）。

**X自動投稿システム（2026-07-23 構築）**: ローカル `Downloads/CLAUDE.md配布/makimono-sns-poster/`。AI代行堂の tanom-sns-poster を複製。**別Xアカウント・別APIキー・別GitHubリポ(予定 kimkon1011/makimono-sns-poster)で完全分離**。構成: poster.py(queue先頭1件投稿・長文自動スレッド分割・DRY_RUN対応)／queue.json(Sonnet 5生成49本済)／generate_makimono_posts.py(ANTHROPIC_API_KEYは tanom-ai/.env.local 流用・上書き生成)／.github/workflows/post.yml(cron 日本時間08:00/12:30/20:00)。

**引き継ぎ資料 = `makimono-sns-poster/HANDOFF.md`**（これ一本でセットアップ可）。**Googleドキュメント版=ID 1OY2vBdNehAyefd3A1FNtyY-EmqBwu8UAYFgHrxZ9_OI**（「作業ファイル」フォルダ、docs.google.com/a/orgiast.jp/document/d/…/edit、orgiast.jpドメイン閲覧継承。外部担当者へはshare_fileで個別メール共有）。2026-07-23にXアカウント作成の詳細手順(§1)とGoogle広告セクション(§6 マキモノ_検索・キーワード・広告文)を追記。share_fileツールは特定メール/グループ宛のみ(anyone-with-link不可)。人間作業=①マキモノ専用Xアカウント作成(認証まで)②Developer Portalで App作成・**権限Read and Write→設定後にAccess Token再生成(しないと投稿403)**・4キー取得。Claude自動=③`gh repo create`+`gh secret set`でリポ作成・キー投入(キーは1回共有)④動作テスト。**X API投稿は402従量課金になる場合あり(AI代行堂立ち上げ時もクレジット追加要)**。未実施=Xアカウント作成・API取得待ち。[[project_tanom_ai]] と同設計。


**2026-08-28: GitHub側を kimkon1011 に確定・push完了**。`seisaku-team-org`(User, 作成2025-08-17, 登録メール=**seisaku-team@orgiast.jp**←公開リポ makimono-plugin のコミットauthorから判明)の PAT が `workflow` スコープ無しで post.yml を push 不能・かつログイン情報不明(2FA壁)で詰んでいたが、**HANDOFF.md §81 の元設計どおり `kimkon1011/makimono-sns-poster`(private) に置くことで回避**。kim の gh CLI は `repo`+`workflow` 両方持つ。poster.py は tweepy+X APIのみで makimono-data/plugin に非依存＝poster だけ移して他は無傷。private リポの cron 稼働は tanom-sns-poster で実測確認済(2026-08-28も success)。**状態: コード+post.yml push済(54fcfa5)・Actions `post-to-x` active(id 344536018)・queue 49本・DRY_RUN通過。残り=X アカウント作成とAPIキー4点(未取得)→ gh secret set で投入すれば完走**。seisaku-team-org 自体の復旧は別セッション扱い（Admin Console で seisaku-team@orgiast.jp をリセット→GitHub復旧、ただし2FAで行き止まりリスク＋GCP/Supabaseが同アカウント利用中なら影響あり）。**tanom-sns-poster の X キーは AI代行堂用で流用禁止**（設計上完全別物）。

**X アカウント作成の依頼書（2026-08-28）**: マキモノ開発アカウント側に作業を渡すため作成。正本=`makimono-sns-poster/X-ACCOUNT-SETUP.md`(commit 1be1c98)、**Google Doc版=ID 1MR1IsMRqAYY3bMj36RWe-lApeHaDSzzynbo1Yx3NIOY**(旧版1VFBvLjTUy_PO-2_Al961xxRd4A7BDMCp-YbtTMr0nTMはタイトルで旧版明示して温存)（「作業ファイル」フォルダ 1uA0J3kPfL7O5t0Ro1jSfi2xDEJE-Y0si、docs.google.com/a/orgiast.jp/document/d/…/edit、orgiast.jpドメイン閲覧継承＝向こうのClaudeがDrive MCPで直読可能なのでkimの貼り付け不要）。**鍵の設計: secrets 登録は `repo`スコープ+リポadmin権限で足り `workflow` スコープ不要**→seisaku-team-org を `kimkon1011/makimono-sns-poster` の collaborator(admin) に招待すれば、向こうが既存PATのまま `gh secret set` でキー投入でき**キー4点が人の手を経由しない**(ルートB/推奨)。招待しない場合はルートA=キー4点をkimのセッションに1回渡す。X アカウントのメール推奨=seisaku-team@orgiast.jp(GitHubと同じで所有一貫)。**招待は送信済み(invitation id=330838099, admin, 2026-08-28)。ただし seisaku-team-org はログイン不可なのでメールリンク/Web UI で受諾できず、`gh api -X PATCH /user/repository_invitations/330838099` の API 受諾が必須**(既存PATのrepoスコープで通る)——これを書き忘れるとルートBが成立しないので指示文に明記済み。招待は7日で失効。**Doc作成の教訓: contentMimeType=text/markdown だと表(見出し行が生の`**項目**`)と番号リスト(1.反復)が崩れる→text/plain + ■◆●□/全角空白のプレーン整形が正解。Drive MCP の update_file はtitle/parentIdのみで本文編集不可なので作り直しになる。**

## 索引の要約
- [[project_makimono_agent_integration]]
