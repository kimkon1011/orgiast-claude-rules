---
name: feedback-windows-nondetached-child-killed-with-parent
description: "Windows の Node で detached なしの子プロセスは親終了時に libuv のジョブオブジェクトごと殺される。hook から背景送信するなら detached+windowsHide+stdio:'ignore'（no-visible-console-window.test の例外登録が要る）"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 39085936-f2bd-4e41-8813-bf413397698f
  modified: 2026-10-21T07:26:56.022Z
---

Windows の Node.js で `spawn(..., { windowsHide: true, stdio: 'ignore' }).unref()` だけで親を即終了すると、子は libuv のジョブオブジェクト（KILL_ON_JOB_CLOSE）ごと**親と一緒に終了**し、処理が一度も走らない。エラーもログも出ない。

**Why:** 2026-10-21 Claude上限ダッシュボード（PR #950, tools/plan-usage-report.mjs --hook）で実測。no-visible-console-window.test の「detached 禁止」に合わせて detached を外したら、hook からの送信が全滅した。前面実行では成功するので気付きにくい。
**How to apply:** hook から背景で動かす単発処理は `detached: true, windowsHide: true, stdio: 'ignore'` をこの順で書き、`tools/no-visible-console-window.test.mjs` の oneShotPurge 例外リストにファイルを追加する（purge-sessions と同じ扱い）。戻り値などに `detached: true` という文字列を書くと lint が誤検知するので避ける。検証は「状態ファイルを消す → --hook 実行 → 20秒後にログ行が増えたか」。

関連: GAS Web App は clasp deploy 直後の約1分は旧版が応答する（[[feedback-gas-webapp-pinned-deployment]]）。デプロイ直後の失敗・未反映は1分待って再送してから判定する。
