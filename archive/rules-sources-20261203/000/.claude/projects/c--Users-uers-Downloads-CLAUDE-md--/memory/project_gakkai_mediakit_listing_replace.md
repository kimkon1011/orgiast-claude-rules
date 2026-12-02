---
name: project-gakkai-mediakit-listing-replace
description: 学会協賛ナビ媒体資料をメディアレーダー/ビズパで差し替える正しい手順と落とし穴（2026-11-12 実測）
metadata:
  node_type: memory
  type: project
  originSessionId: 89bfecd3-74c3-4e23-b630-c29d96cecc3c
  modified: 2026-11-12T01:09:34.660Z
---

学会協賛ナビ媒体資料（`学会協賛メディア/media-kit-node`）を掲載サイトで差し替える手順。2026-11-12 に 2026.11 版で実施して成功した。

- **メディアレーダー**: 既存の資料は ID 35822（公開）。`MR_ITEM_ID=35822 MR_FILE_ONLY=1 MR_NO_DELETE=1 node media-radar-item.mjs --submit` を使う。
  - MR_ITEM_ID を付けずに `--submit` すると**新規登録**になり、重複資料ができる（2026-11-11 の実害: ID 36489。今は非公開にしてある）。
  - 「ファイル1を削除する」に印を付けたまま送ると「資料の登録は最低1つ必要です」と出て保存されない。そのため MR_NO_DELETE=1 が必須。
- **ビズパ**: 媒体 ID は 15303。`node bizpa-pdf-replace.mjs --id 15303 --go` で資料を追加する。「ファイルを追加」を押した時点で保存され、保存ボタンは無い。古い行は `--remove-title "<旧版の文字列>"` で dry 確認したあと `--go` で外す。`bizpa-publish.mjs` は公開・非公開の切り替え専用。
- 読み戻しは scratch の確認スクリプトで行い、編集ページの `agency_filetitle1` と「この資料は現在公開中です」の表示で判定する。

**Why:** 掲載サイトの差し替えは社外公開の操作なので、重複資料ができたり古い版が残ったりすると、見込み客が見る情報が食い違う。

**How to apply:** 媒体資料の版を更新したら、listing JSON の file/pdf とタイトルを書き換え、この手順で両サイトを差し替え、編集画面で読み戻して確認する。守秘のため、不動産の実績は入れない（[[feedback_gakkai_realestate_ban]]）。
