---
count: 2
name: feedback-launch-skip-means-tab-already-open
description: "close-session 後の「[next-session] スキップ: 120秒以内に起動済み」は新タブが既に開いている印。lastLaunchAt を見て既存タブを案内する"
metadata:
  node_type: memory
  type: feedback
  originSessionId: a79c1edd-1e76-480e-a5ad-2bd423a15830
  modified: 2026-10-27T06:00:08.225Z
---

`close-session.mjs` が `[next-session] スキップ: 120秒以内に起動済みなので二重起動を防ぎます` を出したら、新しいタブは**既に開いている**（`--force-launch` でも同じスキップになる）。`~/.claude/next-session-launch.json` の `lastLaunchAt` / `lastCwd` / `lastPrompt` を読み、「◯時◯分に開いた /session-start 入りのタブで Enter」と案内する。

**Why:** 2026-10-23、スキップを「タブ未起動」と読んで user に「新しいタブを開いて /session-start」と手渡し、handoff-regret-gate に差し戻された。
**How to apply:** スキップ行を見たら手渡し文を書く前に next-session-launch.json を確認する。

- 2026-10-27 追記: スキップ理由「前回開いた VSCode タブがまだ未送信です」も同じ扱い（新タブは開かない・既存タブで Enter 1回）。手渡しは「Enter 1回」の1件だけにし、古いタブを閉じる操作は書かない（次の SessionStart/Stop で自動退避される）。Enter は拡張の setInputText 仕様で Claude から送れないため、`恒久策:` 行はこの memory を書く。

## 索引の要約
- next-session-launch.json の lastLaunchAt で既存タブを案内
