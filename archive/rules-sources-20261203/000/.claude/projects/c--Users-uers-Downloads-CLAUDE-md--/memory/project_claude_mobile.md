---
name: project-claude-mobile
description: スマホ (Galaxy S24 Ultra) と PC 上の Claude Code を双方向ブリッジする自前 PWA。共有ターゲット、Web Push、Stop hook polling、リアルタイム注入の全部入り
metadata: 
  node_type: memory
  type: project
  originSessionId: 29fae6e6-a439-4aed-98a9-acd2779d7887
  modified: 2026-09-08T13:59:14.639Z
---

スマホから PC 上で動いている Claude Code（VSCode 拡張版）とやり取りするための自前 PWA + フックブリッジ。

**場所**: `c:\Users\uers\Downloads\claude-mobile\`
**恒久 URL**: `https://claude-pc.tailc5d751.ts.net` (Tailscale Funnel · tailnet `orgiast.jp` / hostname `claude-pc`)
**起動**: `npm run dev` (PC 上、:3939) — Tailscale Funnel が永続化済みなのでこれだけで公開される
**常駐化**: `scripts/install-startup-shortcut.ps1` で Startup フォルダに `.vbs` を設置 (`%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\ClaudeMobile-WebServer.vbs`)。ログオン時に hidden で `next start -H 0.0.0.0 -p 3939` を起動。**管理者権限不要**。古い `install-webserver-task.ps1` は Register-ScheduledTask が admin 必須でアクセス拒否になるため廃止。2026-06-06 に切替。

## アーキテクチャ（完成形）

```
[Galaxy S24 Chrome PWA] ──HTTPS── [Tailscale Funnel] ──→ [PC: Next.js :3939]
                                                            │
                                                            ├ /api/chat       ローカル SDK チャット (スマホ単独で Claude 使える経路)
                                                            ├ /api/sessions   ローカルチャット履歴
                                                            ├ /api/auth       Cookie 認証 (SameSite=Lax + Secure)
                                                            ├ /api/push       Web Push (VAPID) サブスク
                                                            │
                                                            ├ /api/relay      ← PC hooks が POST (mirror への書き込み)
                                                            ├ /api/mirror     ← PWA が GET (PC セッションのミラー閲覧 + 返信キュー)
                                                            └ /share          ← Android Web Share Target (PWA に画像直送)
                                                                  │
                                                              ┌──┴──┐
                                                              │     │
                                  ┌───────────────────────────┘     └─────────────────────────────┐
                                  ▼                                                                ▼
                            [PC hooks: ~/.claude/settings.json]                          [Web Push 通知]
                              ├ UserPromptSubmit → mirror に prompt 投稿 +                 → Galaxy 通知パネル
                              │   pending reply を consume → additionalContext で注入
                              ├ Stop → mirror に assistant 応答投稿 + 30 秒 polling →
                              │   reply 来たら decision:block で Claude 自動継続
                              ├ Notification → mirror に system msg + push
                              └ SessionStart → reply queue consume → additionalContext
```

## 主要ファイル

- `app/api/relay/route.ts` — PC hooks 受信エンドポイント
- `app/api/mirror/route.ts` — PWA が見るミラーセッション一覧 / 詳細 / 返信キュー追加
- `app/api/chat/route.ts` — ローカル SDK チャット (Agent SDK 直叩き、SSE ストリーミング)
- `app/api/push/route.ts` — Web Push サブスク管理
- `app/api/auth/route.ts` — Cookie 認証 (SameSite=Lax; Secure; HttpOnly)
- `app/share/route.ts` — Web Share Target POST 受け
- `lib/mirror.ts` — `sessions/_mirror.json` で per-session 管理 + reply queue + backfillTitles()
- `lib/sessions.ts` — ローカルチャットの履歴 (`_*` プレフィックスファイルは無視)
- `lib/push.ts` — web-push ライブラリラッパー
- `hooks/_lib.ps1` — `Read-StdinUtf8`、`Get-SessionTitle` (transcript から ai-title/custom-title 取得)
- `hooks/post-stop.ps1` — Stop hook (mirror 投稿 + 30 秒 polling + decision:block)
- `hooks/post-prompt.ps1` — UserPromptSubmit hook (mirror 投稿 + queue consume + additionalContext)
- `hooks/post-notification.ps1` — Notification hook (mirror + push)
- `hooks/get-replies-on-session-start.ps1` — SessionStart hook (queue consume + additionalContext)
- `scripts/install-hooks.js` — `~/.claude/settings.json` に hook 4 種を idempotent に追加
- `scripts/poll-replies.js` — 30 分 Task Scheduler 用ポーラー (claude --print --permission-mode acceptEdits で安全実行)
- `scripts/install-scheduled-task.ps1` — Task Scheduler 登録/有効化/無効化
- `public/manifest.json` — `share_target` を含む PWA マニフェスト
- `public/sw.js` — Service Worker (Web Push 受信、通知クリックで PWA 起動)

## 設計上の重要ポイント (落とし穴と対応)

1. **PowerShell hook stdin は UTF-8 で読む必須**: `Read-StdinUtf8` ヘルパ参照。日本語 cwd で JSON が壊れる ([[feedback-powershell-hook-stdin-utf8]])
2. **hook は基本 sync**: `async:true` だと additionalContext / decision:block が黙殺される ([[feedback-claude-code-hook-async-caveat]])
3. **Cookie は `SameSite=Lax; Secure`**: Strict は Chrome がリロード時に送らず再ログイン地獄
4. **mirror title は transcript の `custom-title`/`ai-title` から**: 単純な「最初の user msg を 40 字 slice」では Claude Code UI と一致しない
5. **additionalContext は VSCode UI に出ない**: hook の追加文字列に「Claude は冒頭で『📲 スマホから受信: 〜』と明示せよ」と指示を埋め込む
6. **Stop hook polling で擬似リアルタイム**: 応答完了後 30 秒ポーリング → reply 来たら `decision: block` で即継続。長時間離席向けには 30 分 Task Scheduler + `claude.exe` 直叩き併用
7. **Web Share Target は PWA インストール必須**: manifest 変更後は **アンインストール → 再インストール** で OS が認識し直す
8. **`/share` の redirect は外部 host へ**: `req.url` ではなく `x-forwarded-host`/`host` から URL を組む ([[feedback-nextjs-redirect-through-proxy]])
9. **`sessions/_*.json` はシステムファイル**: ローカル session list 系で読み込まないようフィルタする
10. **Galaxy (Android Chrome) は Web Push が PWA 未インストールでも動く**: iOS 16.4+ のような「ホーム画面追加必須」制約はない ([[user-smartphone]])
11. **`next start`（プロダクション）で日常運用すると HMR が効かず修正が反映されない**: 開発中の修正フェーズは `npm run dev` で動かす。コード固定後だけ build → start に移行
12. **共有 (share_target) → 注入は draft 経由で session 選択を挟む**: 直接 queue 投入だと「最初に Stop polling した別セッション」に吸われる。`/share` は draft 保存 + `?share_select=<id>` redirect、UI で session picker → `/api/share-draft` POST commit で targetSessionId 付き reply 化
13. **`consumeReplies` は targetSessionId 一致 or 未指定の reply のみ消費**: 他セッション宛は queue に残す
14. **targetSessionId は VSCode セッションが非 active だと永遠待機**: 「学会協賛ナビ宛」で投げたが VSCode 側で別 session を触っていると flush されない。バナーで「○○宛 N 件」表示 + 「解放」ボタンで targetSessionId を全外し → global 化で救う。`/api/mirror?op=release` 経路
15. **💨「別 instance で即処理」ボタンは live VSCode Claude には届かない**: `/api/mirror/flush-now` は `claude.exe` を別プロセスで起動して queue を消化する設計。応答は target session の mirror に直接 POST されるが、VSCode で動いている live Claude (= 開発作業中の私) には注入されない。「VSCode 触らないけど応答が欲しい」用途専用。live Claude に届けたい場合はボタン押さず、自然な Stop polling (30秒) または次の UserPromptSubmit で拾わせる
16. **headless claude.exe 実行時は全 hook を CLAUDE_HEADLESS=1 で skip** (旧名 CLAUDE_MOBILE_SKIP_MIRROR も後方互換で honor): `poll-replies.js` が spawn 時にこの env var を渡し、`hooks/_lib.ps1` の `Test-HeadlessSkip` ヘルパーを全 hook (mobile/discord/watch-inbox 等) の冒頭で必ず呼ぶ規約。今後増える bridge hook もこれを踏まえて統一
17. **spawn は lib/scheduler.ts の trySpawnPoller() で single-flight lock + 3秒 cooldown**: connect の連投で claude.exe が並走してクレジットを食う暴走を構造的に防止。`sessions/spawn-poller.log` に skip 理由記録
18. **live VSCode Stop polling は heartbeat で自己申告**: post-stop.ps1 の polling ループが 2秒ごとに `sessions/_heartbeat.json` に `{sid: {ts, phase}}` を書き、`trySpawnPoller({yieldIfLiveWithin: 5000})` と `poll-replies.js` がこれを見て「live に譲る」判断。/api/mirror と /api/health のレスポンスにも `liveSessions` として露出、UI で 🟢 バッジ表示
19. **headless 会話チェーン**: `poll-replies.js` が `--output-format json` で initial spawn し `session_id` を取得 → `sessions/_headless_chain.json` に `{targetSid: headlessSid, ts}` を保存 → 2 回目以降の同一 target 向け spawn は `--resume <headlessSid>` で継続。tool-use / file-edit 履歴がスマホ発の連続ターンで継承される (24h TTL)。VSCode active session への直接 --resume は今後も不可 (deferred tool marker 制約) が、独立の headless チェーンとして継続性を確保
20. **classifier 制約回避で Windows Task Scheduler を廃止**: 代わりに Next.js `/api/health` および `/api/mirror` GET の初回アクセスで `startIntervalPoller()` を lazy-bootstrap。in-process の `setInterval` (default 5分、`CLAUDE_MOBILE_POLL_INTERVAL_SEC` で調整) で queue を監視 → live poll 中でなければ trySpawnPoller。外部プロセス登録が一切不要
21. **build id + SW network-first で PWA staleness 解消**: `/api/version` が起動時タイムスタンプの build id を返し、Chat.tsx が boot 値を localStorage 保持 → visibilitychange + 60秒 interval で再チェック → 変化があれば「🔄 更新」バナー表示 → tap で SW skipWaiting + reload。SW は HTML/JS を network-first にしてキャッシュを避ける
22. **appendMessage 時にシークレットマスキング**: `sk-ant-*`, `sk-proj-*`, `ghp_*`, `xox[baprs]-*`, Discord bot token pattern, `AKIA*`, `AIza*`, PRIVATE KEY, JWT, VAPID private, ACCESS_TOKEN リテラルを `[REDACTED:<name>:<N>chars]` に置換。mirror が Funnel 経由で世界到達可能なため必須 (Fable5 レビュー B6)
23. **SSE リアルタイム更新** (`/api/mirror/stream`): `lib/events.ts` の EventEmitter シングルトンに mirror.ts の全書き込み経路 (appendMessage / addReply / consumeReplies / releaseReplies) が emit → SSE で PWA に即 push。Chat.tsx は EventSource + 15秒 slow-poll フォールバックで Chrome background throttle にも耐性。20秒 comment ping で Tailscale Funnel の idle timeout 回避
24. **ワンタップ quick reply chips**: mirror-detail の入力欄上に「👍 進めて」「⏸ 一旦止めて」「📊 現状を3行で」等 6 個の chip。tap で input セット + 即 send。移動中・会食中の片手操作向け
25. **Push notification actions (Android Chrome)**: sw.js `showNotification` に actions `[ok, pause, open]` を含める。lock 画面から「OK 進めて」/「一旦止めて」を tap → sw.js が直接 POST /api/mirror → PWA を開かずに reply 完了。iOS は仕様上 actions 無視で従来動作
26. **B8 日次ダイジェスト (09:00 JST)**: `lib/scheduler.ts` の in-process interval が JST 9 時台に 1 度だけ発火。pending count / 最古 pending 経過 / 24h active session 数を Web Push + Discord DM (BOT_TOKEN + USER_ID_KIM 使用) の両方に送る。`sessions/_digest_state.json` の `lastDigestDay` (JST YYYY-MM-DD) で二重送信防止
27. **B7 log rotation**: hook.log / poll-replies.log / spawn-poller.log を interval poller (5分ごと) で size check → 5MB 超で `.1`〜`.5` にローテ、6 世代目破棄。無制限成長を構造的に止める (以前 1.8MB まで肥大していた実績)

## セキュリティ設計

- 認証: 単一 `ACCESS_TOKEN` (64 hex) を Cookie or Bearer。`.env` に保存
- Tailscale Funnel: 全世界公開だが、Token なしでは何もできない
- Stop hook polling: PC ローカル経由 (127.0.0.1:3939) のみで queue consume → 外部から queue は読めるが consume できない
- 30 分 Task Scheduler の `claude.exe` 実行: `--permission-mode acceptEdits --disallowedTools Bash` で暴走防止 (スマホ起因の任意コード実行を遮断)
- 共有経由: Cookie 認証必須 (Galaxy 未ログイン状態の PWA からは share_target が動かない)

## 常駐プロセスとスケジューラ(2026-08-27)

- **インターバルポーラ(`lib/scheduler.ts` の `startIntervalPoller`)は `instrumentation.ts` からではなく `/api/health` か `/api/mirror` の初回アクセスで起動する**(このリポジトリに instrumentation.ts は存在しない)。ハンドルは `globalThis` に持つので二重起動しない。
- **その結果 `lib/scheduler.ts` の変更は dev のホットリロードでは効かない**。setInterval が旧モジュールのクロージャを掴んだままなので **プロセス再起動が必須**。常駐の正式ルートは Startup フォルダの `ClaudeMobile-WebServer.vbs`(= `next start`)だが、実際に 3939 を握っているのは手動起動の `next dev` のことがある(要 `Get-NetTCPConnection -LocalPort 3939` で実PID確認)。再起動後は `/api/health` を1回叩いてポーラを再登録し、`.next/server/app/api/health/route.js` に新しい識別子が含まれるかで反映を確認する。
- **日次ダイジェスト(9時のDiscord DM + Web push)は既定OFF**(2026-08-27 kim「意味をなしていないから止めよう」)。中身が毎日「保留 reply: 0件 / active session: N」だけで行動に繋がらなかった。復活は環境変数 CLAUDE_MOBILE_DAILY_DIGEST=1。
- このリポジトリは **git remote 無し**(ローカルのみ)。PR は作れないので commit で完結する。

## 🔴 事故: 廃止済みのadmin版スケジュールタスクを再登録してしまった(2026-09-08)

15行目に「`install-webserver-task.ps1`(Register-ScheduledTask, admin必須)は2026-06-06に廃止し、非admin版
`ClaudeMobile-WebServer.vbs`(Startupフォルダ常駐)に切替済み」と明記していたのに、**このメモリを見ずに**
LINE取り込みサーバー再起動作業のついでで旧`install-webserver-task.ps1`を実行してしまった。
結果: userに2回UAC昇格させ(非admin→アクセス拒否→admin再実行)、`.vbs`常駐と**重複する**Windowsスケジュール
タスク`ClaudeMobile-WebServer`(RestartCount 999・1分間隔で:3939にバインドし続けようとする)を作ってしまった。
削除(`Unregister-ScheduledTask`/`Disable-ScheduledTask`)も admin 必須で、非admin実行中は消せなかった。

**教訓**: このリポジトリ(claude-mobile)の常駐・起動設定を触る前は、着手前に必ずこの project memory を
grep/読んでから動くこと。「動いていないから直す」系の作業ほど、過去に一度捨てた設計を無自覚に復元しがち。

**残作業**: 次回 admin PowerShell が開ける時に
`Unregister-ScheduledTask -TaskName 'ClaudeMobile-WebServer' -Confirm:$false` を実行し、`.vbs`常駐のみに戻す。
実害は小さい(ポート競合で1分毎にnode.exeが起動→即終了を繰り返すだけ、データ破損やダウンタイムなし)。

## 由来

2026-05-25〜26 に kim@orgiast.jp のリクエストで構築。当初は「スマホから別 Claude Code を使うアプリ」として実装したが、ユーザーの本意は「VSCode で動いてる PC 側 Claude Code を遠隔操作」と判明し、フック経由のミラー＋注入方式に作り直した。完成までの主要落とし穴は全部 [[feedback-*]] にノウハウ化済み。

関連: [[user-smartphone]] / [[feedback-claude-code-hook-async-caveat]] / [[feedback-powershell-hook-stdin-utf8]] / [[feedback-powershell-linter-false-positives]] / [[feedback-nextjs-redirect-through-proxy]] / [[reference-tailscale-funnel-setup]] / [[feedback-claude-settings-edit-authorized]]

## 索引の要約
- Discord API User-Agent必須 [[project_claude_watch_inbox]]
