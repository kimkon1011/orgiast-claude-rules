---
name: project-cafe-checklist-app
description: カフェ(212coffee)出退勤チェックアプリ+Claude Codeセッション滞留チェッカー。引き継ぎ資料の場所と、Google Sites本文が取得不能という律速
metadata: 
  node_type: memory
  type: project
  originSessionId: 3eb7f07d-55b9-4be1-b06e-443f5f383062
  modified: 2026-08-27T07:13:51.048Z
---

カフェ（212coffee）の出勤時（開店準備）／退勤時（閉店作業）チェックを UI で入力→送信すると Discord/LINE へ通知するアプリ。追加要件として「Claude Code の全セッションを朝/昼/夕の3回走査して滞留（回答待ち・応答なし・作業待ち）を通知するチェッカー」も同じ依頼に含まれる。

**引き継ぎ資料（正本）**: Drive「作業ファイル」直下の Google ドキュメント
[【引き継ぎ】カフェ業務チェックアプリ + Claude Codeセッション滞留チェッカー](https://docs.google.com/a/orgiast.jp/document/d/1OqmfOnYVmqmTwsT62Ja8b5fzoiwn_ksXRLkMnZrvcqY/edit)
（10章構成: 依頼内容/一次ソース/既存リソース/未決Q1-Q4/アーキ/滞留チェッカー仕様/タスク分解11/社内ルール抜粋/貼付プロンプト/残TODO）。
Markdown 版 `HANDOFF-cafe-checklist-app.md` は **seisaku-team 側の PC にしか無い**（kim 機には存在しない）。Docs 側を正本として読むこと。

**律速＝マニュアル本文が取れない**: Google Sites「カフェマニュアル」(site file ID `1yAiYqIllZvEAz-3k6FT9NQbyyBNEAMGV` / 所有者 kim)。
新 Sites には公開 API が無く Drive export も不可。seisaku-team アカウントでは WebFetch(302→accounts.google.com) / Drive `read_file_content`(unsupported mime) / `download_file_content`(head revision に content 無し) / fullText 検索 の**全経路が失敗**（実測済み・再試行しないこと）。
kim アカウントなら WebFetch が通る可能性あり。通らなければ「共有を一時的にリンク公開（閲覧者）にする」1操作だけ依頼→取得後に戻す。

**新規作成前に確認する既存物**: Google フォーム「カフェ オープン前 チェックリスト」ID `1rTaqIMkw3mFv5S04E-e_Gi5JTaAeGrZ4v95-1eh2fbM`（2026-03-21 kim 作成）。項目定義の下敷きになる。

**Docs 版の既知の欠陥**: pptx/md→Docs 変換で絵文字が化けている（`ð·`=📷 / `ð¤`=👤 / `ð¡`=🟡回答待ち / `ð´`=🔴応答なし・エラー停止 / `ð `=🟠作業待ち）。読解には支障なし。修正は未着手。

関連: [[feedback_office_formats_need_pdf_conversion]] [[feedback_drive_default_folder]] [[feedback_check_existing_resources_first]]

## 索引の要約
- 引き継ぎ資料はDocs正本。Sites本文はseisaku-team側から取得不能
