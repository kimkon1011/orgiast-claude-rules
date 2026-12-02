---
name: project-trial-review-app
description: トライアル合格審査アプリ。Growi マニュアル「トライアル完了後の合格審査」を半自動化する GAS サイドバー WebApp。稼働中
metadata: 
  node_type: memory
  type: project
  originSessionId: a96828bd-7458-47e3-b3ce-60da465369da
---

オージャスト在宅アシスタント/社員のトライアル終了時に、合格者本人向けメッセージ・担当責任者へのチェック依頼・審査結果報告の3つの文言を半自動生成する GAS WebApp（スプレッドシートバインド型・サイドバーUI）。2026-05-22 稼働開始。

**Why:** Growi マニュアル `/30:業務マニュアル/入社手続き/入社トライアルについて/トライアル完了後の合格審査` の手順（タスク集計→マニュアル更新数調査→責任者ヒアリング→結果報告）を毎回手作業でやっていたのを自動化。

**How to apply:** 次に触る時は以下を見る/使う、で迷わない。

- **ローカル**: `c:\Users\uers\Downloads\CLAUDE.md配布\トライアル合格審査アプリ\`
- **scriptId**: `1AWN-JHUyUTiQqxvygJ2CJRfefUDrTmdrFQo8Egy_2sexvDyrlJfKmapg` （`.clasp.json` 同梱）
- **コンテナ Spreadsheet**: `1kqrZxEAY-LNqXkn6kfadGgmVmcE3w4wdcJZzDdjL_nE`（「トライアル合格審査アプリ」、kim@orgiast.jp 所有）
- **参照シート3つ**:
  - 学会タスク進捗管理表 `1reLACNGD1K7U58heIBVH-YWC9CWErGHSfOy4unfgOYs` （行=タスク、列=学会×3列ブロック）
  - reブースタスク進捗管理表 `1t6eMvbPIu17m7hbv6foJcvd-fXrJkZqrePb8P6njxGI` （マニュアル指定 gid=1125846536）
  - マニュアル更新数集計 `1c5Av2YV--Cr2hxlNBi-GwLzU_wCS2rYAhtomQXfM0sM` （gid=835356313 がクロス集計シート）
- **修正フロー**: コード修正 → `clasp push -f`（[[feedback-gas-clasp-unified]] に従う）→ ユーザーに「F5 → メニューからキャッシュクリア → サイドバー再オープン」を案内
- **既知 TR 名のハードコードフォールバック**: `KNOWN_TRIAL_NAMES` に6名（TR氏家香夏 / TR岩本里音 / TR渡邉朱里 / TR佐藤優奈 / TR原龍祐 / TR羽田琴葉）。スキャンが空でも UI に最低限の候補が出るための保険。新規 TR が増えたらここに足すか、シートをスキャンさせる
- **集計ロジックの注意点**: 学会・reブース表は「同じタスク行に同じ担当者が複数学会/案件に並ぶ」構造。`countTaskMatches` で行内 `break` しないこと（2026-05-22 にこのバグで「全ヒット 11件」を出してユーザー指摘あり）
- **スキャン制限**: `SCAN_MAX_ROWS=600 / SCAN_MAX_COLS=400`（候補プルダウン用）、`COUNT_MAX_ROWS=3000 / COUNT_MAX_COLS=400`（集計用）。Growi更新管理の生データシート（40,703行のタイムスタンプ）はスキップされる
- **OAuth スコープ**: `spreadsheets`（フル、`spreadsheets.readonly` では `openById` が他人所有シートに対して落ちる）+ `drive.readonly` + `script.container.ui` + `script.external_request`
