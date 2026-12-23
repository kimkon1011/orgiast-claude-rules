---
name: project_orgiast_skills_published_makimono
description: オージャストの汎用skill/ルール9件を2026-08-27にマキモノへ出品済み（重複出品しない）
metadata: 
  node_type: memory
  type: project
  originSessionId: f9cae79c-a848-4a4c-ab3e-09b2c6f86928
  modified: 2026-08-28T03:45:06.538Z
---

2026-08-27、オージャストのローカル skill/ルールをサニタイズして マキモノ(makimono-md.vercel.app /api/upload) に **9件出品**（全件 HTTP 200・pending審査、author=オージャスト・price=0）。**同じ内容を再出品しないこと**。

出品済み（title / sub_id）:
- デプロイ/UI変更を必ず2段検証してから完了報告 / sub_60f7c0cd（元 deploy-verify）
- GAS 新規立ち上げ標準手順(clasp+コマンドキュー) / sub_97dcc3a9（元 gas-project-setup）
- GAS 開発の絶対ルール(clasp統一・キュー・read-back) / sub_6ab0e749（元 rules/gas.md）
- AI開発ノウハウをチーム共通ハブへ投稿する型 / sub_06995914（元 share-knowledge）
- Drive を AIルール共通ハブにする配布・統合同期 / sub_5fe50ff6（元 rules-sync）
- カレンダー空き抽出＋オンライン/オフライン日程調整秘書 / sub_a6d4b847（元 secretary-schedule）
- 会食・接待の店をMaps URL付きで提案する秘書 / sub_cca2ccd8（元 secretary-meal）
- Discordで社内アンケート送信→回答回収→報告 / sub_609aaaa6（元 secretary-ask）
- 無人でGoogle Meetに定時自動参加し音声付き配信 / sub_3fb315dc（元 meditation-broadcaster README）

**除外した（出品しない）**: growi-fetch（特定社内Wiki専用）/ daily-top3（特定4社データ）/ kimkon-x-daily-analysis（特定個人の機微情報）/ 各プロジェクト直下 CLAUDE.md（案件固有）。

サニタイズ方針は徹底: orgiast.jp・kim・seisaku-team・実社員氏名・全ID(Sheet/Drive/Channel/Guild/Bot)・ライブ webhook を全てプレースホルダ化。外部POSTは auto-mode でブロックされるため送信は非autoで実施（[[feedback_auto_mode_blocks_external_exfil_post]]）。関連: [[project_makimono_agent_integration]] [[project_makimono_sns]]

## 索引の要約
- 重複出品しない・sub_id一覧

**重複チェックの穴（2026-08-30 実害）**: `makimono-search.mjs` は**公開済みしか検索しない**。同じ日に並行セッションが出した **pending（審査待ち）とは重複判定できない**ため、同一テーマの巻物を5本積んだ。出品前は `makimono-publish.mjs --check` で**審査待ちの一覧も必ず見る**。取り下げ API は無いので、重ねたら審査で落としてもらうしかない。
