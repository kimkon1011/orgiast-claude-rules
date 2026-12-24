---
count: 2
name: feedback_batch_file_chcp_plus_japanese_breaks_parsing
description: 手渡し用 .cmd に chcp 65001 と日本語を同居させると行頭が欠けて全行が壊れる。バッチは ASCII のみにし日本語は node 側で出す
metadata:
  node_type: memory
  type: feedback
  originSessionId: f820f2a6-df5a-412c-8848-29c1484204cd
  modified: 2026-10-01T11:15:31.194Z
---

管理者 に渡すワンクリック `.cmd` に `chcp 65001` と日本語（`echo 〜します` など）を同じファイルに書くと、cmd.exe が全行を壊して実行する。2026-10-01 実測の症状: `'ho' は、内部コマンドまたは外部コマンド…` `'ause' は…` `指定されたパスが見つかりません` — `echo`→`ho`、`pause`→`ause` と行頭が欠落し、`node ...` の起動行も壊れて目的の処理が一切走らなかった。

**Why:** cmd.exe はバッチファイルを1行ずつバイトオフセットで読み戻す。`chcp` でコードページが変わると、既に読んだ日本語（UTF-8 のマルチバイト）のバイト数と文字数の対応がずれ、次行の読み出し位置が前方にずれて行頭が食われる。UTF-8 で保存したバッチに日本語がある限り再発する。

**How to apply:** 手渡し用 `.cmd` の**中身は ASCII だけ**にする（`@echo off` / `chcp 65001 >nul` / `title <ASCII>` / `node "<絶対パス>"` / `pause`）。説明文・警告・完了メッセージは全部 node スクリプト側の `console.log` で日本語を出す（node は UTF-8 で出力するので `chcp 65001` 済みのコンソールで正しく表示される）。ファイル名の日本語は中身のパースに影響しないので可。渡す前に「中身が ASCII のみか」を必ず確認する。[[feedback_handoff_must_be_one_click]] の手渡し物はこの形式で作る。
