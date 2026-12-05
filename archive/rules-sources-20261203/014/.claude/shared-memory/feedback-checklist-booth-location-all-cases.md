---
status: PROMOTE
count: 4
name: feedback-checklist-booth-location-all-cases
description: "当日チェックアプリは全案件で設営・本番・撤収日に「🧭 ブースの場所: 小間 <番号>」と会場内マップのリンクを出す（cr 2026-10-19）。マップは資料台帳「会場内マップ」→案件フォルダの小間割・会場レイアウト図の順で自動検出"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 6d3cb967-6db8-40d6-ab63-b6119dc0461a
  modified: 2026-10-19T05:20:00.591Z
---

搬入口から入ったあと会場内で迷わないよう、当日アプリの項目に小間番号と会場内マップ（リンク）を全案件・全役割で出す。2026-10-19 W2 設営当日に cr から「今後も全案件そのように」と指示。

- 実装: booth-production-app `src/ChecklistCaseContext.js`（ChecklistCaseContext_pickBoothMap / findBoothMapInFolders / boothDetail、Checklist_contextItems の 📍集合場所の直後）。設営前日は出さない。
- 小間番号の出所は実施計画書「概要」の「小間位置番号」（CaseApi_resolveVenue の boothNo）。空なら警告「小間番号が未登録」。
- マップの出所: ①資料台帳の type に「会場内マップ/小間割/会場レイアウト…」を含む登録（最新）②案件フォルダ（深さ3・最大80フォルダ）のファイル名「小間割・小間配置・会場レイアウト・フロアマップ・会場図」等。「動線」入りを優先。見つけたファイルはリンク閲覧可に自動変更。
- 案件フォルダに無い案件（例: 主催 RX の展示会は年1回の全体レイアウト図が別案件フォルダにある）は `booth-cmd MasterWriteBack_recordArtifact [caseId,"会場内マップ",title,url,note]` で登録すれば即反映（再配備不要）。W2 は seisaku-team@ 所有の「IT・DX・営業デジマ・EC店舗 Week 2026_会場レイアウト図（最新）.pdf」1wCteEvJoAb7BAG6phU-_we-_SfELINjq を登録。

- **社外共有の壁（10/19 実測）**: アプリ実行者 管理者@ は Drive ファイルを「リンクを知っている全員」にできない（元ファイルも自前コピーも `アクセスが拒否されました: DriveApp`）。社外の設営スタッフにも開かせるには、①主催者の公式サイトの公開マップ URL を台帳に登録する（最優先・Japan IT Week 秋は https://www.japan-it.jp/doc_map_a/ ＝2ページ目4ホールに A16-56）か、②cr@ の upload.mjs で cr@ 所有ファイルとして上げてリンク閲覧可にする。PR #53 の自動コピーは共有に失敗するとゴミ箱へ送り6時間再試行しない（PR #54・公開 @71 で修正済み）。#54 以前に1件だけ残ったコピー 117s_jmoYuMNQVRifgOYTzp9QZQAag_WH（管理者@ 所有・社内限定）は cr@ から消せない。

**Why:** 集合場所（搬入口）までは案内があったが、入ったあとのブース位置が分からなかった（10/19 7:31 のスクショ）。
**How to apply:** 新しい案件では主催者の小間割・会場レイアウト図を案件フォルダに入れるか台帳登録する。当日アプリの警告「会場内マップが未登録」を見たら先にこれを埋める。関連 [[project-checklist-app-data-paths-and-head-race]] [[project-checklist-deploy-blocked-feedback-kit]]

## 索引の要約
- 台帳「会場内マップ」→案件フォルダの小間割/会場レイアウト図を自動検出・無い案件は recordArtifact で登録（cr 10/19）
