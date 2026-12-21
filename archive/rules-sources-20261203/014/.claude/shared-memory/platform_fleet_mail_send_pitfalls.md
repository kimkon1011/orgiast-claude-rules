---
name: platform_fleet_mail_send_pitfalls
description: fleet-mail 送信の2つの罠 — Git Bash が「/」始まりの引数を C:/Program Files/Git/ に変換する、GAS exec への POST が timeout/404 を一時的に返す(GET 200 なら再送1回で通る)
metadata: 
  node_type: memory
  type: feedback
  originSessionId: d8e8fd68-795e-45db-8e3d-20500ad15c29
  modified: 2026-09-22T01:22:42.078Z
---

`tools/fleet-mail.mjs --send` を Bash ツールから呼ぶと2つの罠がある(2026-09-22 実測)。

1. **MSYS パス変換**: `--why "/autopilot skill を…"` のように `/` 始まりの引数は Git Bash が `C:/Program Files/Git/autopilot skill を…` に書き換える。送信ログにそのまま残る。`/` 始まりの文字列を引数に渡すときは PowerShell ツールで呼ぶか、先頭を `/` 以外にする。
2. **GAS exec の一時エラー**: 同じ URL に GET は 200(アプリ層 401=トークン無し)なのに POST が timeout → HTTP 404 を連続で返した。3回目(数分後)は成功。GET が生きていれば構成の問題ではないので、原因調査に入る前に1回だけ再送する。送信ログ `~/.claude/fleet-mail-sent.jsonl` で `send-attempt` だけで `sent` が無い ID は未達。

**Why:** 404 を「デプロイ ID 不一致」と決めつけて2エージェント分の調査をしたが、実体は一時エラーだった。
**How to apply:** fleet-mail 失敗時の順序: GET 疎通(scratchpad の node スクリプト) → 生きていれば PowerShell で1回再送 → それでも失敗なら clasp deployments と env の ID 突合。関連: [[feedback_classifier_coexistence_bash_rules]]
