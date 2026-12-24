---
name: project-keyserve401-distribution-deadlock
description: keyserve 401 の実因は鍵ローテーションでなく配布リポのブランチ滞留デッドロックだった（2026-09-25 解消）。401が出たら先に ~/orgiast-claude-rules の branch と onboarding-sync.mjs の版を確認
metadata:
  node_type: memory
  type: project
  originSessionId: a8689d4a-af45-4910-8ab6-036436940f72
  modified: 2026-09-24T17:12:20.853Z
---

2026-09-25 解消済み。`onboarding-sync --force` の「keyserve 401・秘密がローテーションされた可能性」は**サーバ側ローテーションではなく**、
配布リポ `~/orgiast-claude-rules`（= `~/Downloads/orgiast-claude-rules` への junction）が未マージ fix ブランチ + 未コミット WIP に滞留し、
zip 自己更新が `onboarding-sync.mjs` 自身を「人の変更」として保護 → pc ヘッダ(`x-orgiast-pc`)無しの旧版のまま起動し、
per-PC 派生鍵のサーバ(api/keys.js)に 401 になるデッドロックだった。

**Why:** エラーメッセージの rotationHint がサーバ側を疑わせるが、実因はローカル配布経路だった。
`keyserve-status.mjs --json` が 200 を返すのに onboarding-sync だけ 401 なら、クライアント版の差（pc ヘッダ有無）を疑う。

**How to apply:**
- 401 が出たら `git -C ~/orgiast-claude-rules branch --show-current` と `rev-list --count HEAD..origin/main` と tools/onboarding-sync.mjs の `keyserveAuthHeaders` 有無を最初に確認。
- 修復パターン: WIP は rescue ブランチに commit+push で保全（ログ類は Sensitive-Source Provenance 拒否対象→push しない）→ main checkout + ff-only pull → `--force` で検証（keys-sync-state.json の last が実行時刻に更新される=全鍵取得成功の積極証拠）。
- rescue/20260925-protected-wip に fix/negative-claim-gate-restore-v2 の8コミット分相当 + WIP が退避済み（未トリアージ）。

関連: [[feedback-classifier-coexistence-bash-rules]]
