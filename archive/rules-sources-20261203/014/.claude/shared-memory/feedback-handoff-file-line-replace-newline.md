---
count: 2
name: feedback-handoff-file-line-replace-newline
description: ~/.claude/next-session.md の TODO 行を Edit で置換するとき old_string に前後の改行を含めると隣の項目が同じ行に連結されて壊れる。置換後は番号順を grep で必ず確認する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 2c44c012-20e6-4621-ac8e-1a0daebd3385
  modified: 2026-09-29T15:36:16.570Z
---

`~/.claude/next-session.md` の TODO 行を Edit ツールで差し替えるとき、`old_string` / `new_string` の**先頭・末尾に改行を含めない**。

**Why**: 2026-09-30 auto-session #3 で、残TODO #5 を「取り消し線＋✅＋訂正メモ」の2行ブロックに置換したあと、挿入した新項目 #7 を後ろへ移すために `old_string` を `"\n7. [ ] …"` の形（先頭に改行）で置換したところ、区切りの改行が1つ巻き込まれて **#6 の項目が前の行の末尾に連結された**（`…runs/2026-09-30-3.summary.md6. [ ] 【write権限PC待ち…`）。同じ行に2項目が入るため、`^\d+\.` で拾う集計・パーサから #6 が**丸ごと消えたように見え**、次セッションが項目の存在に気付けなくなる。連結は目視では気付きにくい（長い1行の中間なので折り返しで隠れる）。

**How to apply**:
- 置換するときは `old_string` を「行の中身だけ」にする（前後の `\n` を含めない）。挿入したい場合も同様に中身だけを差し替える。
- 置換後は必ず `grep -n '^\(~~\)\?[0-9]\+\.' ~/.claude/next-session.md | cut -c1-45` を実行し、**番号が飛ばず・各項目が行頭から始まる**ことを確認する。
- 連結事故を見つけたら、`…summary.md6. [ ]` のような連結文字列を検索して改行を差し戻す（`grep -c 'summary.md<番号>\.'` が 0 なら正常）。
- この種の事故は「ファイル全体を上書きしない」規約を守っていても起きる。**行単位置換＝編集後に構造を機械検証**までを1セットとする。

関連: [[feedback-session-close-footer-already-enforced]]

## 索引の要約
- next-session.mdのTODO行をEditで置換する時は前後の改行を含めない(隣項目が連結して消える)。置換後は番号順をgrepで機械検証