---
status: PROMOTE
count: 6
name: feedback-cr-pc-gdoc-publish-and-ops-delegation
description: 作業用011(cr@)では gdoc-publish.mjs が動かない（管理者@ なりすまし＋drive 鍵なし）→ Drive MCP に text/markdown で作れば表・リンク付き Google Doc になる。サーバー操作は lane-guard で直接 Bash が止まるので codex-do --kind implement で委譲
metadata:
  node_type: memory
  type: feedback
  originSessionId: 87d6a98e-1987-4e05-a8ef-60a044f2277f
  modified: 2026-11-06T00:48:47.549Z
---

2026-11-06 実測（セッション 87d6a98e）。
- `tools/gdoc-publish.mjs` は `getToken({ impersonate: '管理者@orgiast.jp' })` 固定で、このPCの鍵（aujust-sheets-reader.json）は drive scope が無いため「鍵なし経路は seisaku-team@orgiast.jp 固定です」で落ちる（--authuser を変えても同じ）。
- 代替: Drive MCP `create_file` に `contentMimeType: text/markdown` で渡すと Google Doc に変換され、表・見出し・URL リンクが保たれる（text/plain だとリンク化されない）。作成後 `share_file` で 管理者@ に共有し、`read_file_content` で読み戻す。Windows パスの `\.` はバックスラッシュが1つ落ちるので、パスはスラッシュ表記で書く。
- VPS などのサーバー操作: 直接 Bash は数回で pretooluse-lane-guard に拒否される。`node tools/codex-do.mjs --prompt-file <指示> --kind implement --origin interactive` で委譲（Codex 枠切れでも cheap-code/gemini-cli が実行する）。`--kind investigate` は llm-ask になりコマンドを実行しない（Gemini がサーバー接続を拒否した）。gemini-cli は 300 秒で切れるので、長い処理（dnf update 等）はサーバー側で nohup 実行し、短い確認を別に投げる。結果ファイルは Read で読む（Bash の cat も止まる）。gemini-cli の「確認結果」要約は捏造があり得るので、出力ファイルの実物で確かめる。

**Why:** gdoc-publish の失敗と、委譲先の誤ルーティング（investigate）・タイムアウトで往復が増えた。
**How to apply:** このPCで 管理者 向け Doc を作る時と、SSH でサーバーを触る時に最初からこの経路を使う。関連 [[project-cr-pc-gmail-read-via-gha-secret]] [[project-kanuma-kct-261121knm]]
