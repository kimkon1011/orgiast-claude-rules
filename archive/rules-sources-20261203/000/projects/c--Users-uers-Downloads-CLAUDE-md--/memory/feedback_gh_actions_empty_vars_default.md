---
name: feedback-gh-actions-empty-vars-default
description: "GitHub Actions は未設定の vars.* を「空文字」で env に渡すため os.environ.get(name, default) がデフォルトに落ちない。空も既定にフォールバックせよ"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 03636da3-d2bd-4e22-80f7-e3792584e552
  modified: 2026-08-20T06:45:31.401Z
---

GitHub Actions の workflow で `SOME: ${{ vars.SOME }}` と書くと、そのリポジトリ変数が**未設定でも env は空文字で存在する**。Python 側で `os.environ.get("SOME", default)` としても「キーは存在する(値="")」ので **default に落ちず空文字が返る**。

**Why:** 2026-06-15、daily_top3.py で NF/東邦のシートIDを `vars.SHEET_*` 経由で渡したが GH変数未設定→空文字→シートID空→URLが `/d//edit` で404。dry-run 検証ログで「データ取得不可」を出して初めて発覚。

**How to apply:** env フォールバックは必ず「空もmissing扱い」にする。
```python
def _env_or(name, default):
    v = os.environ.get(name, "").strip()
    return v if v else default
```
JS/TS でも同様: `process.env.X?.trim() || default`（`??` は空文字を通すので不可）。
教訓の一般形: 設定値をCI経由で渡す時は「未設定=キー無し」ではなく「未設定=空文字」を想定して防御する。関連: [[feedback-execute-verify-before-done]]（dry-run実行ログで気づけた）。

## 索引の要約
- get(name,default)が空文字を返しdefaultに落ちない。空もmissing扱いに
