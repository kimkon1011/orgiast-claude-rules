---
name: feedback-test-the-distributed-layout
description: 配布されるツールは「配布後のファイル配置」でテストする。リポジトリ完全版でしか動かさないと、配られないディレクトリへの依存を CI もろとも見逃す
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9f364223-a627-47b3-b98f-99b46da3df15
  modified: 2026-08-30T11:04:20.856Z
---

配布物を検証するときは、**手順だけでなくファイル配置も配布後の姿にする**こと。

`tools/onboarding-sync.mjs` が他PCへコピーするのは
**`tools/` / `rules-extracted/` / `skills/` の3つだけ**。`scripts/` は配られない。
（`.git` があるPCは `git pull` で全部入るが、zip 経路で更新されるPCは上の3つしか受け取らない）

**Why:**
- 2026-08-30 実害: `tools/growi-manual.mjs` が先頭で `../scripts/lib/drive-auth.mjs` を import していた。
  ローカルにも CI にも `scripts/` があるので**両方とも緑**。しかし zip 経路の他アカウントPCでは
  モジュールが無く**どのサブコマンドでも起動不能**になり、担当者が手で GitHub から
  ファイルを取ってきて復旧した（本来不要な手作業）。
- **CI は構造的に検出できない。** GitHub Actions は完全な checkout なので、
  「配布されないディレクトリへの依存」は永久に緑のまま通る。
- 「他アカウント経路を実測した」と言っていたが、検証したのは*手順*だけで、
  動かしていたのは自分のPCの*完全なリポジトリ*だった。
  [[feedback-esm-main-guard-symlink]] と同じ型（利用者が通る経路と違う経路で確認していた）。

**How to apply:**
- 配布されるディレクトリのコードは、**配布されるディレクトリの外へ相対 import しない**。
  共有したいモジュールは配布対象ディレクトリの中に置く（`tools/lib/` など）。
- 認証など一部サブコマンドだけが必要とする依存は**遅延 import** にし、
  依存が無くても他のサブコマンドは動くようにする。
- 恒久対策はテストで class ごと潰す: `tools/**` から `tools/` の外への相対 import を検出して落とす
  （`tools/no-undistributed-imports.test.mjs`。`tools/is-entry.test.mjs` と同じ発想）。
  **配布ディレクトリ名はテスト側に定数で持つ**（実装から読むと実装が壊れたときテストも緩む）。
- 検証の原則: 「利用者のPCに実際に存在するファイルだけ」で1回動かす。
  完全なリポジトリでの成功は、配布物の検証にならない。

関連: [[feedback-esm-main-guard-symlink]] [[project-growi-manual-cli]]
[[feedback-distributed-script-cache-and-versioning]] [[feedback-test-upgrade-path-not-just-fresh-install]]
