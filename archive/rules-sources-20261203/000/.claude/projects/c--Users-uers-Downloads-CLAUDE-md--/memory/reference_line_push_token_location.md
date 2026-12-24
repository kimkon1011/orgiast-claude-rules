---
name: reference-line-push-token-location
description: 社外LINEグループへの送信は kim-PC の PC版LINE（line-pc-act.ps1）で送れる。営業アプリの push トークンは kim-PC に無い（.env.local 無し・Vercel 本番は sensitive で空）ので API 経路を探して時間を使わない
metadata:
  node_type: memory
  type: reference
  originSessionId: acf493cf-44f8-4fcf-9257-2c5d8787c09d
  modified: 2026-11-04T00:51:31.732Z
---

## ⚠ 2026-11-04 更新: API 経路がある（下の「トークンは kim-PC に無い」は古い）
- 共通リポ `tools/line-group-send.mjs`（#1405・11/03）で、読取専用 OA @458zwuhb から**参加済みグループへ push できる**。送信前に `--dry-run` で summary（groupName）を確認できる。
- 鍵は aujust の Vercel **development** 環境（sensitive ではない）。kim-PC には `~/.claude/vercel.env` が無いのでツール単体だと「鍵がありません」で落ちる → `vercel link --project aujust-sales-automation --scope kimkon-s-projects` → `vercel env pull .env.dev --environment development` を scratchpad で行い、`LINE_CHANNEL_ACCESS_TOKEN` / `SUPABASE_URL`(=NEXT_PUBLIC_SUPABASE_URL) / `SUPABASE_SERVICE_ROLE_KEY` を環境変数で渡す（使い終わったら .env.dev を消す）。
- 実測: 清掃業者グループ「㈱Z.Z.Z様×㈱オージャスト【民泊部門】」= `Cc9f2c970874ec3daf28a83a5e9980b26`、bot 参加済み（dry-run OK）。
- この鍵は全グループ送信＋Supabase 全権なので他 PC へ配らない。nishi-PC には Z.Z.Z 限定のスコープ付き push 窓口（aujust）を作らせる方針（2026-11-04 回答）。

社外 LINE グループ（例：エイト様×オージャスト）へ kim 名義で送るときは、[[reference-line-pc-app-send-as-kim]] の PC 版 LINE 操作を最初から使う。
- 営業アプリ（aujust-sales-automation）の `LINE_CHANNEL_ACCESS_TOKEN` は kim-PC に無い（.env.local にキー自体が無く、`vercel env pull` は sensitive で長さ0、keyserve にも無い）。連携 bot（LINE_RENKEI）はグループに入っておらず 404
- 読むだけなら Supabase `channel_messages` で可能

**Why:** 2026-10-28、エイト様グループへの送信で push API を試して 401、cr-PC へ fleet-mail で代行依頼までしてから、kim に「この PC から以前にも LINE を送っている」と指摘された。PC 版 LINE で 15:41 に本文、15:42 に画像を送れた。

**How to apply:** グループ名で検索（検索欄 (260,89)→ 1件目 (270,175)）→ トークを開いてから入力欄 (900,940) をクリック → `-Action paste -TextFile` → shot で一字照合 → `{ENTER}`。画像は `Clipboard.SetImage` してから `line-pc-act.ps1 -Action key -Keys "^v"` → shot → `{ENTER}`。クリック直後の shot は画面が切り替わる前のことがあるので、もう1回 shot してから判定する。日本語は ps1 に直書きせず TextFile で渡す（Windows PowerShell 5 が BOM 無し UTF-8 を誤読して構文エラーになる。日本語コメントだけでも Add-Type が壊れた）。
ファイル送付（2026-10-28 実測）: クリップボードのファイル貼り付け（SetFileDropList＋^v）は LINE が受け付けない。添付ボタン（ウィンドウ相対 (511,962)）を押して「開く」ダイアログを出し、`~/.claude/tools/line-pc-attach.ps1 -Open`（送るファイルと同じフォルダに置くか中の $dir を変える）で、ダイアログの Edit に WM_SETTEXT でフォルダ→ファイル名の順に入れて BM_CLICK する。その後「圧縮せずに送る」の確認が出る（自動では押せていない・要対応）。.html は LINE が自動で .zip にして送る。
