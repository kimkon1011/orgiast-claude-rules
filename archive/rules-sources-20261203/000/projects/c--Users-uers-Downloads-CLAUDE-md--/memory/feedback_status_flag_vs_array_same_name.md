---
name: feedback-status-flag-vs-array-same-name
description: 呼び出し元が真偽値として読む戻り値のキーを、実装側が配列で返すと `[]` が truthy で常に成立する。名前を共有した瞬間に壊れる
metadata:
  type: feedback
---

コマンドの戻り値に「状態フラグ」と「明細の配列」で**同じキー名**を使うと、
呼び出し元が `if (ret.skipped)` と書いている限り **`[]` は truthy なので常に成立**し、
成功しているのに「スキップ」と表示される。型が無い GAS/JS では気付けない。

**Why:** ブース制作アプリ実行パネル「お客様メールの添付を預かり素材に取り込む」が、
実際に保存できていても毎回「⚠ スキップされました」と出た (2026-08-21)。
規約は `{skipped: true, reason}`(真偽値) なのに `MailAttachments_syncCase` は
`{saved:[], skipped:[], errors:[]}`(明細配列) を返していた。`reason` が無いので
既定文が出て、**エラーでもないので誰も気付かない**まま稼働していた。
1つのコマンドを足した時点で、既存の全コマンドの表示規約を壊していた。

**How to apply:**
- ディスパッチャ側の分岐は **`=== true` / `=== false` で厳格に**書く（truthy 判定に頼らない）
- フラグと明細でキー名を共有しない（`skipped`(bool) と `skippedItems`(array) に分ける）
- 「成功なのに違う表示」は例外を吐かないので、**表示文言そのものをテストする**。
  ソース原文を正規表現で検査する退行テストが安い (`test/mailAttachmentsPanel.test.mjs`)
- 表示の既定文が固定文（「完了 (リンクは…参照)」等）なら、コマンドごとに
  `panelResult` で上書きできる口を用意する。固定文は別の意味で誤誘導になる
- [[project-booth-exec-panel-percase]] / [[project-booth-mail-attachment-intake]]

## 索引の要約
- `if(ret.skipped)`+`skipped:[]`で成功が⚠表示になった
