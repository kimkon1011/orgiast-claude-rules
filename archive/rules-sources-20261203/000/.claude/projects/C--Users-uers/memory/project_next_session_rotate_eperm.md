---
name: project_next_session_rotate_eperm
description: next-session-rotate の rename EPERM（11/26 夜間失敗）原因確定・修正は Codex 枠回復後
metadata:
  node_type: memory
  type: project
  originSessionId: 1e0b88f5-eaed-4d62-ba93-2c8991a93e79
  modified: 2026-11-26T12:07:36.536Z
---

**解決済み（11/26 夜）**: PR #2822 マージ・nightly-repo 反映・本番実行成功（並行セッションが完了）。残骸 tmp の削除だけ ask ki-20261125232316-5901 回答待ち。

11/26 03:05 の夜間バッチで next-session-rotate が `EPERM rename next-session.md.<pid>.<ms>.tmp -> next-session.md` で失敗（他の夜は ok）。原因は tools/next-session-rotate.mjs rotate() の writeFileSync(temp)→renameSync に再試行も temp 後始末も無いこと。~/.claude に同名 tmp 残骸62個（10月〜）。

11/26 08時台、無人セッションの close-session.mjs も同じ EPERM で2回連続 exit 1（Edit も sensitive file 拒否）→ セッション側の保護で恒常的に拒否される型。close-session が回転失敗で退避まで止まる。指示書に「回転失敗を捕まえて退避は続行」を追記済み。

11/26 18:3x 点検: 修正は main 未着地、作業ツリーを main 87720091 に早送り済み、指示書の完了条件を4ファイルに修正、残骸64個。引き継ぎ info ki-20261126093955-fdc3。

**Why:** Windows では他プロセスが開いている瞬間に rename が EPERM/EBUSY になる（codex-do.mjs 1438行に同型の再試行あり）。
**How to apply:** 指示書 C:\Users\uers\gb-reports\hourly-1126\brief.md・作業ツリー同 wt（branch fix/next-session-rotate-eperm、未変更）で 11/27 0:00 以降に codex-do（無人枠 8/8 で 11/26 は不可）。残骸削除は kim-inbox ask ki-20261125232316-5901 の回答待ち。引き継ぎ info ki-20261125232201-8433。[[feedback_unattended_codex_budget_precheck]]
