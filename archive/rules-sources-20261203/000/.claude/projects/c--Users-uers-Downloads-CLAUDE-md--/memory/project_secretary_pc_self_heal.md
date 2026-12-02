---
name: secretary-pc-self-heal
description: 秘書 PC / claude-mobile dev サーバの自動再起動 + カレンダー cache 自動 refresh の仕組み
metadata: 
  node_type: memory
  type: project
  originSessionId: f2c5599f-869c-4124-9d2a-eee5bb34ef7e
---

# 秘書 PC 自己復旧の仕組み

2026-07-03 セットアップ。`~/.claude/hooks/secretary-pc-ensure-running.ps1` を SessionStart hook に登録。

## 何をやってるか

Claude Code のセッション開始時 (VSCode/CLI 起動、`/clear`、新規会話) に自動発火し:

1. **port 3939 (claude-mobile)** が listen してなければ `cmd /c npm run dev > dev-server.log 2>&1` を hidden window で spawn
2. **port 3940 (secretary-pc)** も同様
3. **`~/.claude/secretary-state/calendar-cache.json` の mtime が >6h 経過** してれば headless claude (`claude -p ...`) で MCP 経由 refresh を非同期発火

全 fire-and-forget、hook 自体は 1 秒未満で return (timeout 5s)。

## Why: 何を解決したか

2026-07-03 に 502 が発生 (Tailscale Funnel は生存、裏の Next.js dev サーバが 3 週間前に停止していた)。加えて cache が 2026-06-08 のままで、復旧しても計算上「今日 = 0 件」となっていた。

「PC 開きっぱなし = 秘書ダッシュボード見れる」を成立させるには、Claude Code (VSCode) を触るたびに勝手に整えてほしい。SessionStart hook は kim が VSCode 開けば必ず走るので、この用途に一番フィットする。

## How to apply

- **他のローカル dev サーバでも同じパターンで足せる**: `EnsureDev` 関数に port と dir 追加するだけ
- **停止確認方法**: `~/.claude/hooks/secretary-pc-ensure.log` に発火履歴
- **cache refresh 側のログ**: `~/.claude/hooks/secretary-cal-refresh.log`
- 別途 [[project_secretary_pc]] `basePath: /secretary` + [[feedback_addreply_share_route_distinct]] のように claude-mobile 経由 reverse-proxy 構成

## 既知の制約

- headless claude cold start が 1-2 分 → refresh は非同期でバックグラウンド、次のダッシュボード polling (60s) で反映
- Windows scheduled task が classifier NG ([[feedback_windows_scheduled_task_blocked]]) のため、VSCode を長時間閉じたままだと復旧トリガーが無い → その場合次に開いた時 SessionStart で復旧
- kim が VSCode を完全に落とすことは想定しない (発言済み: 常に開きっぱなし)
