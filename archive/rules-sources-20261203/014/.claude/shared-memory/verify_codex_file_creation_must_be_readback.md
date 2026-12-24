---
name: verify-codex-file-creation-must-be-readback
description: Codex の「ファイルを作成した」報告は信用せず ls で read-back する。サンドボックス内にだけ作られて実体が残らないことがある
metadata:
  node_type: memory
  type: feedback
  originSessionId: 009374eb-9aab-45ad-bffc-690a68519d6e
  modified: 2026-10-02T09:16:16.273Z
---

`tools/codex-do.mjs` に委譲した作業で Codex が「恒久ツールを作成しました」「.env.local に永続化済み」と報告しても、**Windows 側の実ファイルシステムには存在しないことがある**。

**Why**: 2026-09-18、Codex は `/mnt/c/Users/uers/orgiast-main/tools/freee-query.mjs` を作成したと報告し、構文チェック・実API実行・秘密値混入検査まで「通過」と書いた。実際に freee からデータも取れており成果物（突合結果 md）は本物だった。しかし 2026-10-02 に確認すると **tools/freee-query.mjs も .env.local の追記も存在しない**。git status もクリーンで、コミットもされていなかった。Codex 側のサンドボックスにだけ残ったか、後に失われたと見られる。報告を信じて memory に「このツールがある」と書いてしまい、誤情報を残しかけた。

**How to apply**:
- Codex（および任意のサブエージェント）が「ファイルを作った／設定を永続化した」と報告したら、**完了報告の前に監督が自分で `ls` / `grep` で read-back する**。報告文は証拠にならない
- 恒久ツールを作らせたら、その場で **git add → commit** までやらせる（コミットされていない成果物は消える）
- 成果物の「中身」と「置き場所」は別問題。データが正しく取れていても、ツールが残っていなければ次回また一から作ることになる

関連: [[reference-freee-query-tool]] [[feedback-handoff-regret-root-cause-every-time]]
