---
name: feedback-client-files-not-in-temp
description: 受け取った資料も作った資料も例外なく、案件の「制作」フォルダ内の該当サブフォルダへ即保存し、毎回「ここに保存しました」とURL付きで知らせる（kim 2026-11-13）
metadata:
  node_type: memory
  type: feedback
  originSessionId: a9d75ad9-2a1e-4630-99b6-1f5d0aa644f3
  modified: 2026-11-13T01:01:03.584Z
---

受け取った資料（ギガファイル便・Gmail/LINE 添付）も、Claude が作った資料（デザイン・文面Doc・PDF・画像・スクリプト）も、例外なく、その場で案件 Drive の「制作」フォルダ内の該当サブフォルダへ保存する。保存したら毎回、応答で「ここに保存しました：<フォルダ名> <URL>」と知らせる。案件ルートや Temp のスクラッチパッドだけに置かない。

**Why:** 2026-11-13 kim 指示。鹿沼 261121KNM で、小川様のアンケート原本「ご来場者様アンケート - ヤオハン用.docx」（11/2 ギガファイル便）を scratchpad にだけ置き、11/9 19:48 に中身が消えて（犯人未特定・ごみ箱なし・ストレージセンサーOFF）、リンクも期限切れで復元不能になった。作った台紙・アンケートも制作フォルダ外（案件フォルダ直下）に置いていた。

**How to apply:**
- 制作フォルダの標準構成: 01企画・提案／02手配（業者・外部との連絡文面、業者資料）／04制作（制作物。用途ごとにサブフォルダを作る）／05本番使用最終版（確定版）。
- 画像・PDF・docx は create_file で contentMimeType を指定し disableConversionToGoogleType=true（付けないと中身のない Google ドキュメントに変換される）。
- 保存後に親フォルダと kim 権限を読み戻す。
- 鹿沼の制作フォルダ: [[project-kanuma-drive-folders]]
- 関連: [[feedback-case-materials-to-seisaku-folder]]

## 索引の要約
- 受け取った資料も作った資料も例外なく案件「制作」の該当フォルダへ即保存し、毎回URL付きで報告（kim 2026-11-13）
