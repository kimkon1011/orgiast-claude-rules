---
name: feedback_node_cannot_execfile_cmd_on_windows
description: Windows で npm 製CLI(.cmd シム)は execFileSync から直接起動できず EINVAL。shell:true が必要
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4d2912b2-19de-4dfd-98ae-d903cebf1f3c
  modified: 2026-08-21T07:45:32.960Z
---

Windows で `vercel` / `gh` / `clasp` などの **npm 製 CLI は `.cmd` シム**であり、Node の `execFileSync('vercel', ...)` では起動できない。`spawnSync vercel ENOENT`、`vercel.cmd` を明示しても **`spawnSync vercel.cmd EINVAL`** になる（CVE-2024-27980 対策で `.cmd` の直接起動が禁止された）。

**How to apply:**
- `execFileSync('vercel', args, { shell: true })` にする（`shell: true` が必須）。`.cmd` を明示するだけでは直らない。
- `shell: true` にすると引数がシェル解釈されるので、**渡す値に空白や `&` `|` `"` を含めない**。含む値は引数ではなく **stdin (`input`)** で渡す（`vercel env add NAME production` は値を stdin から読むのでこの形が安全）。
- `shell: true` は Node が `DEP0190` の DeprecationWarning を出すが動作する。警告を失敗と誤読しない。
- 検証は「read-only なサブコマンドで1回起動してみる」（`vercel --version` / `whoami`）。起動できるかと権限があるかは別問題なので分けて確認する。

[REDACTED]

## 索引の要約
- vercel/gh/claspはEINVAL。shell:true必須、値はstdinで渡す
