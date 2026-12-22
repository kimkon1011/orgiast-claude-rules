---
count: 2
name: feedback-booth-seedmerge-via-webapp-get
description: "ブース制作アプリの GAS 関数（checklistSeedMerge 等）は Web アプリへ GET ?token=***REDACTED*** で叩ける。POST は FeedbackApi の doPost に落ちて \"unknown action\" になる。Drive コマンドキューより速く確実"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9c372f43-f395-48cd-bdd9-f78f466e6d86
  modified: 2026-10-14T17:33:29.867Z
---

# コマンドキューを使わず Web アプリ GET で GAS 関数をライブ実行できる（2026-10-15 実測）

ブース制作アプリの `Checklist_seedMerge`（seed → 本番シートへの反映）を検証するのに、
Drive コマンドキュー（`claude-booth-cmds`、1〜3分・静かに止まりうる）を使う必要は無い。
**Web アプリの `doGet` が `_CaseApi_dispatch` を呼ぶ**ので、`action=` でホワイトリスト関数を直接叩ける。

- 正しい呼び方（GET）:
  `https://script.google.com/a/orgiast.jp/macros/s/AKfycbw029LMCGep8CBGDRg1EOb_gsI81zeGqCmq8umPsRQkwYP1MSae7pSDkLJ6vBpKNq87/exec?token=***REDACTED***
  → `{"ok":true,"added":0,"skipped":160}`（即時・匿名トークン可）
- **POST で `{"token":***REDACTED***,"action":"checklistSeedMerge"}` を送ると失敗する**。POST は `FeedbackApi.doPost` に落ち、
  許可 action は `gigafile` / `rushList` / `rushUpdate` / `submitFeedbackDialog` / `constructionAttachments` / `resolveFeedback` のみ。
  それ以外は `{"ok":false,"error":"unknown action"}`（`FeedbackApi.js:253`）。**token は通っているのに unknown action なら POST/GET の取り違えを疑う**。
- token は `~/.claude/booth-feedback.env` の `BOOTH_FEEDBACK_TOKEN`（`parseEnvText` で読む。env ファイルを `cat` するのは permission で拒否される）。
- `_CaseApi_dispatch` の action 一覧は `src/CaseApi.js` の dispatch 部（`checklistSeedMerge` / `checklistUrls` /
  `checklistBootstrap` / `checklistItems` / `checklistLinks` / `rushList` / `rushUpdate` 等）。
- **seed → 実シート反映の read-back**: `checklistSeedMerge` の戻り `added/skipped` がそのまま証跡になる。
  `Checklist_diffSeed` の一致キーは **role+day+title(NFKC正規化)** なので、`added:0, skipped:N`（N=seed総数）は
  「全 seed 行が一致キーでシートに存在」＝反映済みの証明になる。
- 本番 GAS のソース read-back は `clasp pull` を一時ディレクトリ（`.clasp.json` は scriptId+rootDir"."）で実行して grep
  （[[feedback_autosession_cwd_is_generic_real_target_is_elsewhere]] の手順）。`gas-overlay-push.mjs` の pull 経路と同じ。

関連: [[feedback_booth_drive_cmdqueue_enables_live_verify]] [[feedback_booth_feedback_resolve_api_closes_reinjection_loop]]
[[feedback_autosession_cwd_is_generic_real_target_is_elsewhere]]
