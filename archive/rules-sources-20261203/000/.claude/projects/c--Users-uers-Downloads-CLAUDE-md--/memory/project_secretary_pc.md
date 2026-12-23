---
name: project-secretary-pc
description: kim 用秘書ダッシュボード PWA。スマホファースト Next.js 14、Tailscale Funnel 経由 https://claude-pc.tailc5d751.ts.net:8443/ で公開。Polls/Projects/Members/Quick-Ask を統合
metadata: 
  node_type: memory
  type: project
  originSessionId: f2c5599f-869c-4124-9d2a-eee5bb34ef7e
  modified: 2026-11-06T07:21:03.628Z
---

# 秘書 PC (PWA)

2026-06-06 立ち上げ。kim が「これだけ見ていたら毎日だいじょうぶ」のダッシュボードとして使う。重要な情報を 1 画面に集約し、随時 widget を追加していく拡張型。

## 公開 URL

- 本番: `https://claude-pc.tailc5d751.ts.net/secretary/` (port 443、claude-mobile reverse-proxy)
- 初回 cookie 取得: `https://claude-pc.tailc5d751.ts.net/secretary/api/auth/exchange?t=<TOKEN>`
- token は `c:\Users\uers\Downloads\secretary-pc\.access-token` に自動生成保存

### ルーティング構成 (2026-06-08 更新)

- Tailscale Funnel 443 → localhost:3939 (claude-mobile)
- **2026-11-06 変更**: claude-mobile の `app/secretary/[[...path]]/route.ts`（ページ・資産）と `app/secretary/api/[...path]/route.ts`（API・認証付き）が **fetch で `http://127.0.0.1:3940` へ転送**。next.config.js の `rewrites()` は廃止（Next 14.2.18 の http-proxy が Node 24.22.2 で要求直後に半クローズ→3940 が切断→500。`localhost` は ::1 に解決され IPv4 待受の 3940 に届かない）
- secretary-pc は本番 `next start`（distDir `.next-production`、`SECRETARY_NEXT_DIST_DIR=.next-production` でビルド）。起動は `secretary-pc\start-prod.vbs`、自動起動は Startup の `SecretaryPC-WebServer.vbs`、ログ `prod-server.log`。dev 運用は1リクエスト30秒・コンパイル6分で実質停止するため禁止
- `node_modules\.bin\playwright*` に WSL シンボリックリンクが混ざると Windows の next build が EACCES で落ちる（退避先 `Downloads\_backup\secretary-pc-wsl-bin-20261106`）
- secretary-pc Next.js は `basePath: '/secretary'` 設定済み
- これにより mobile Chrome の PWA install (port 443 必須らしい) を満たす

**過去の試行**:
- 当初 port 8443 で Tailscale Funnel 別ポート公開していたが、Android Chrome の PWA installability check が port 8443 を弾いて install option がメニューに出なかった
- `--set-path=/secretary` はパス削除する仕様で Next.js basePath と不整合
- 結局 claude-mobile を reverse proxy として使う構成に落ち着いた

## widget 構成 (v1)

| Widget | データ源 | 状態 |
|---|---|---|
| 📅 今日のスケジュール | `~/.claude/secretary-state/calendar-cache.json` | スタブ。Calendar API (OAuth or SA) 接続は v2 |
| 📨 進行中アンケート | `~/.claude/secretary-state/polls.json` + Discord reactions live | ✅ 動作 |
| 🛠 プロジェクト | `~/.claude/projects/c--.../memory/project_*.md` パース | ✅ 22 件表示、status/links 抽出 |
| ⚡ クイックアクション 質問送信 | `/api/quick-ask` → Discord POST + polls.json append | ✅ 動作 |
| ⚡ 空き見る / 会食探す | (v2) | スタブ |

## 主要ファイル

- `c:\Users\uers\Downloads\secretary-pc\` プロジェクトルート
- `app/api/*` Next.js API routes
- `components/*` Dashboard, ScheduleWidget, PollsWidget, ProjectsWidget, QuickActions, AskModal
- `lib/polls.ts` polls.json IO
- `lib/projects.ts` memory パース＋status 推定
- `lib/members.ts` 13 名ハードコード（[[project_secretary_app]] の v2 sheet と同期）
- `lib/discord.ts` bot REST ラッパ

## v2 候補

- Calendar OAuth or service account で Today's Schedule をライブ化
- 「空き見る」「会食探す」フォーム実装
- Web Push 通知（[[project_claude_mobile]] のパターン流用）
- メンバーマスタを Sheet 直引き化（v1 ハードコード解消）

**Why:** kim の「毎日これだけ見れば OK」という要件。Discord/Calendar/Sheet がバラバラに散ってる状態を 1 画面に集約することで、業務オーバーヘッドを下げる。

**How to apply:** 新 widget は `components/*Widget.tsx` で `card`/`card-title` クラスを使った 1 つの section として実装。データは `/api/*` を追加して fetch（`checkAuth`+`runtime='nodejs'`+`dynamic='force-dynamic'`）。state は `~/.claude/secretary-state/*.json`。Dashboard.tsx に並べる。

**⚠️ 実運用は `next start`(本番ビルド)であって dev ではない**（2026-06-15実測。旧「hot reload が拾う」は誤り）。新ルート/新widgetを足したら **`npm run build` → 3940 の `next start` プロセスを kill → `node node_modules/next/dist/bin/next start -H 0.0.0.0 -p 3940` で再起動**しないと 404(古いビルドが提供される)。`.env.local` の変更も要再起動。**git は remote 無しのローカル専用リポ**(push不要)。

**外部ジョブ→widget の ingest パターン**: GH Actions等が Tailscale Funnel 公開URL `…/secretary/api/<x>/ingest` へ `x-<x>-secret` 付き POST → state json 保存 → widget が GET。実装済: tasks(GAS) / top3([[project-4sha-smartphone-keiei-os]] daily_top3)。
