---
name: project_codex_sandbox_cannot_write_home_claude
description: codex-do 経由の Codex は workspace-write サンドボックスのため ~/.claude 配下(codex-fallback-order.json 等)を書けない。仕様書で ~/.claude の変更を頼むと未完了で返る
metadata:
  type: project
---

codex-do.mjs で起動する Codex は `sandbox: workspace-write [workdir, /tmp]` で動くため、`/mnt/c/Users/uers/.claude/*`（codex-fallback-order.json、provider-cooldown.json、settings.json 等）への書き込みは失敗し「作業ルート外で書き込み不可」として未完了報告になる（2026-09-10 実測）。

**Why:** 仕様に ~/.claude の設定変更を混ぜると、その項目だけ落ちて監督が後追いすることになる。

**How to apply:** ~/.claude 配下の設定変更は仕様から外して監督が直接書く（数行の設定なので §1.18 上も自分で実施で良い）。Codex に頼むのはリポ内ファイルだけにする。関連: [[feedback-codex-do-false-429-fallback]]
