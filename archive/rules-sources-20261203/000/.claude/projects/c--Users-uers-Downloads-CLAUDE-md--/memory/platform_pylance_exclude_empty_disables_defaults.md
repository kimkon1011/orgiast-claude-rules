---
name: platform-pylance-exclude-empty-disables-defaults
description: VS Code の python.analysis.exclude は配列を書いた時点でデフォルト除外が消える。空文字1件だけの状態が最悪
metadata: 
  node_type: memory
  type: project
  originSessionId: 95ae8c8f-f9e9-4ae8-b44c-6e2e5b57dd51
  modified: 2026-09-20T03:40:49.249Z
---

VS Code の `python.analysis.exclude`（Pylance）は**配列を明示した瞬間にデフォルト除外（`**/node_modules` / `**/__pycache__` / `.git` / venv）が全部無効になる**。設定 UI の「項目の追加」で空文字を1件入れただけの `[""]` が一番危険で、何も除外しないうえにデフォルトも殺すので Pylance が node_modules ごと解析して重くなる。

2026-09-20、kim-PC の `C:\Users\uers\AppData\Roaming\Code\User\settings.json` が実際にこの `[""]` 状態だった → `["**/node_modules","**/__pycache__","**/.venv","**/.git"]` に置換して解消。

**How to apply:** このキーを触るときは必ずデフォルト相当の4件を自分で書き戻す。設定 UI のダイアログが開いている間にファイルを書くと UI 側の書き戻しと衝突するので、閉じてから書く。書いた後は `node -e JSON.parse` で構文と値を read-back する（[[feedback_readback_verify_after_write]]）。
