---
name: feedback_codex_do_write_detect_false_positive
description: codex-do.mjs の「変更を書き込めていません(read-only サンドボックスの疑い)」は新規ファイルのみ／非 git な cwd だと誤検知して exit 1 になる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 611eccc2-465f-4d74-a060-9068597c5028
  modified: 2026-09-23T07:01:48.773Z
  count: 2
---

`tools/codex-do.mjs` が最後に出す `🚨 Codex は変更を書き込めていません（read-only サンドボックスの疑い）` + exit 1 は、**次の2条件で誤検知する**。Codex は実際には正しく書き込んでいる。

1. **変更が未追跡（untracked）ファイルだけのとき** — 検知が tracked diff しか見ないため、新規モジュール1本を追加する作業では必ず誤検知する
2. **`--cwd` が git リポジトリでないとき**（例: 複数リポジトリをまたぐため親ディレクトリを cwd にした場合）

**How to apply:** exit 1 を見ても即座に「WSL 経路で再実行」しない。先に `git -C <対象> status --short` と、対象ファイルの実体・テストで**実際に書き込まれたかを確認**する。2026-09-23 のイベント発送自動化では3回連続でこの誤検知に当たり、いずれも Codex の書き込みは成功していた（テスト件数が 646→664→684→705 と増えていることで確認）。

再実行すると同じ作業を二重に走らせることになるので、確認なしの再実行はしない。

関連: [[feedback_handoff_regret_root_cause_every_time]]
