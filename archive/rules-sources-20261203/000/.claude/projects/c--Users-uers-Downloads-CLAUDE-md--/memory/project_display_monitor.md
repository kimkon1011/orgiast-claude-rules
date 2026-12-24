---
name: project-display-monitor
description: リモート表示PC（マンションエントランスのデジタルサイネージ）を 2 日に 1 回 9:00 に自動スクショして Discord に @here 通知付きで送る常駐エージェント
metadata: 
  node_type: memory
  type: project
  originSessionId: 33fcfaf4-121c-40f8-95d1-3204eec636b6
---

# Display Monitor — リモートサイネージPC稼働確認の自動化

## 背景
オージャストはマンションエントランスのデジタルサイネージ用に複数の Windows PC を運用しており（建物名・テナント名を動画表示）、kim が定期的に Chrome リモートデスクトップ（seisaku-team@orgiast.jp）で繋いで稼働確認していた。毎回手作業 → 自動化案件。

**Why:** kim の「できる作業は全部 Claude 側でやる」方針（[[feedback_max_automation_minimum_handoff]]）、CRD は公式 API がなくブラウザ自動化は脆い、各 PC に常駐 agent を置くほうが堅牢。

**How to apply:** 新規対象 PC を追加する時は `install.ps1 -WebhookUrl ... -PcLabel ...` を CRD 経由で 1 度走らせるだけ。Webhook URL と PcLabel を変えれば横展開可能。

## ファイル構成

ローカル master: `c:\Users\uers\Downloads\CLAUDE.md配布\display-monitor\`
- `Send-DisplayScreenshot.ps1` — 全モニタを PNG キャプチャ → Discord に multipart POST（curl.exe + payload_json + files[N]）。DPI-aware・@here mention・allowed_mentions everyone 全部入り
- `install.ps1` — `%LOCALAPPDATA%\DisplayMonitor\` へ配置 + Task Scheduler 登録（デフォルト 2 日毎 09:00）+ 即時動作テスト
- `uninstall.ps1` — タスクと配置ファイル削除
- `README.md` — kim 向けセットアップ手順
- `display-monitor.zip` — CRD 転送用一括 zip

## 運用中の設定（T3shinsaiba 2026-06-04 確定）

- **タスク名**: `DisplayMonitor_WeeklyScreenshot`（中身は 2 日毎、名前はレガシー）
- **トリガー**: `Daily -DaysInterval 2 -At 09:00`、`StartWhenAvailable` 有効
- **権限**: 管理者不要。`LogonType Interactive` + `RunLevel Limited` で現ユーザーセッションを capture
- **依存**: curl.exe（Windows 10 1803+ 標準）+ Windows PowerShell 5.1 標準
- **モニタ**: `System.Windows.Forms.Screen.AllScreens` で個別 PNG、最大 10 添付/メッセージ
- **メンション**: 本文に `@here` 埋め込み + `allowed_mentions: {parse:["everyone"]}` で Webhook ピング有効化
- **ログ**: `%LOCALAPPDATA%\DisplayMonitor\monitor.log`

## 解決済みの罠（このプロジェクトで踏み抜いた）

- **PS 5.1 + 日本語リテラル**: BOM 付き UTF-8 必須（[[feedback_powershell_jp_script_pitfalls]]）
- **PS 5.1 + param default + $PSScriptRoot**: 稀に空評価、body 代入に逃がす（同上）
- **multi-monitor DPI scaling**: `SetProcessDpiAwarenessContext(-4)` (PER_MONITOR_AWARE_V2) を呼ばないと 125%/150% スケール時に 1536x864/1280x720 等の論理座標で部分キャプチャになる（[[feedback_dotnet_screen_capture_dpi]])

## 初期対象（稼働中）

- `T3shinsaiba (DESKTOP-MJ1M4UB)` — 心斎橋シン・システムビル、3モニタ構成
- Discord Webhook: orgiast サーバ `#t3shinsaibashi` チャンネル

## 未着手の拡張案

- 5秒×2枚撮影でフリーズ検出モード
- 他の【使用禁止】PC（AI運用002 / ネクストフォワード用011 / 東邦現場）への横展開
- 連続失敗時のメンション通知（現状は Discord 投稿が来なければ気付かない）

## 索引の要約
- 2日毎9:00 @here
