---
name: project-fleet-mail-v2-preexisting-reds
description: tools/fleet-mail-v2.test.mjs の E/F2/G3/G9 系11〜12件は 2026-10-17 時点で pristine main (12d70e4) でも失敗する既存赤。修復レーンの全緑判定を塞ぐので別目的で直す
metadata:
  node_type: memory
  type: project
  originSessionId: 54aef98a-9ccc-46c7-8ff1-ad34780f5bd4
  modified: 2026-10-16T22:49:18.509Z
---

2026-10-17 の nightly-health 修復 (model-scout/task-ledger, commit 9de5788) 時に全テストを実行したら `tools/fleet-mail-v2.test.mjs` の11〜12件が失敗。**pristine main（nightly-repo @12d70e4）でも同一の失敗**を確認済みで、修復差分とは無関係（fleet-mail.mjs は task-ledger/model-scout を import しない）。朝バッチ報告の「回帰テスト失敗: （名前なし）」はこれが正体の可能性。

**Why:** 修復レーンの完了条件 `node --test tools/*.test.mjs tools/lib/*.test.mjs` が全緑にならないため、以後の修復 PR が毎回この赤を踏んで判定不能になる。

**How to apply:** fleet-mail-v2 の赤はこの件（既知・外部起因ではない既存バグ）として扱い、修復レーンの全緑判定からは「本差分と無関係な既存赤」であることを実測（pristine での再現）つきで報告する。本体修正は別セッション・別目的（[[feedback_split_sessions_per_task]]）で行う。nightly-health の baseline 抑制（--update-baseline）に登録するのも一時的な回避策。
