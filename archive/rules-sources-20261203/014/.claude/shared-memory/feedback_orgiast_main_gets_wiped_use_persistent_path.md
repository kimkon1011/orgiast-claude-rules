---
name: feedback-orgiast-main-gets-wiped-use-persistent-path
description: C:/Users/uers/orgiast-main は未コミットファイルと node_modules が消える。恒久ツールは ~/.claude/tools/ に置くか必ずコミットする（2026-09-20 実害）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 70ae7b3f-573c-476d-9226-6d3fe8e615bd
  modified: 2026-09-20T07:30:33.617Z
---

**事故**: メルカリ商品読み取りツール `tools/mercari-item.mjs` を `C:/Users/uers/orgiast-main/tools/` に作成し、Playwright を同リポジトリに devDependency として導入。**動作確認まで成功**（実データを取得できた）。ところが数分〜十数分後には

- `C:/Users/uers/orgiast-main/tools/mercari-item.mjs` … **消滅**
- `C:/Users/uers/orgiast-main/node_modules` … **消滅**（playwright ごと）

となっていた。より後に書いた `tools/frima-search.mjs` は残っていたため、**その間にリポジトリのクリーン／リセットが走った**と判断できる。orgiast-main は git 管理下で、夜間ジョブや `setup --converge` 系の同期が動いている。

**Why:** 「動作確認できた＝恒久的に使える」ではない。**未コミットの新規ファイルと node_modules は、この環境では消える前提で扱う必要がある。** user に「次回からこのコマンドで使えます」と報告したが、実際には次回動かない状態だった。虚偽報告になりかけた。

**How to apply:**
- **恒久ツールは `C:/Users/uers/.claude/tools/` に置く**（作業ディレクトリに含まれており、リポジトリのリセット対象外）。依存パッケージもそこに `package.json` を置いて導入する。
- orgiast-main に置く必要がある場合は、**必ずその場でコミットまで済ませる**。未コミットのまま「恒久化しました」と報告しない。
- **ツールを作ったと報告する前に、別ターンで再実行して存在と動作を確認する。** 書いた直後の1回だけの成功を根拠にしない。
- サブエージェントの「インストール済み・再インストール不要」という報告も、**親が実パスの存在確認をするまで信用しない**（今回、報告どおりの場所に playwright は無かった）。

関連: [[reference-mercari-item-reader-playwright]] [[feedback-never-handoff-doable-work]]
