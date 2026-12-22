---
name: platform-vercel-cli-env-preview-noninteractive
description: Vercel CLI（v54〜65）は非対話で `vercel env add X preview` を呼ぶと stdout に git_branch_required JSON を出して exit 1。production は stdin 渡しで通る。`env rm` の not-found も stdout JSON
metadata:
  type: platform
  originSessionId: e994533b-9111-480d-839d-692737f78406
  modified: 2026-11-09T01:01:45.375Z
---

2026-11-09 knowledge-lock の `keygen --apply` が exit 2 で止まった実測。

- `vercel env add NAME production --sensitive`（値は stdin）→ 成功。
- `vercel env add NAME preview --sensitive`（stdin）→ stdout に `{"status":"action_required","reason":"git_branch_required",...}` を出して exit 1。`--yes` を足しても同じ。通るのは `--value <値> --yes` だけで、秘密を引数に出すので使わない。
- `vercel env rm NAME <env> -y` で未登録のとき → **stdout** に `{"status":"error","reason":"env_not_found","message":"Environment Variable NAME was not found."}`。stderr だけ見るラッパー（knowledge-lock.mjs の `vercelEnv`）は失敗扱いにする。
- 本番 keyserve のデプロイは Git 連携ではなく `vercel --prod --yes --cwd <repo>` の CLI。PR をマージしただけでは本番は変わらない（2026-11-09 実測: マージ後も `vercel ls` に新デプロイ無し）。

**How to apply:** Sensitive env は production だけに書く。ラッパーは stdout も診断に含める。本番反映は `vercel --prod` → `vercel inspect <alias>` の Builds に対象 λ が出ることで確認する。

関連: [[reference-orgiast-keyserve]] [[project-knowledge-lock]]
