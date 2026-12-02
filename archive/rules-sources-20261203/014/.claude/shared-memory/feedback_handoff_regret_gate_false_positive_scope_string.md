---
name: feedback-handoff-regret-gate-false-positive-scope-string
description: DWD スコープ追加は API が無く管理コンソールのみだが、Claude が専用 Chrome(9333) の DevTools 直結で追加できる（2026-11-09 実測）。kim への手渡しは不要。handoff-regret-gate の誤検知メモも保持
metadata:
  node_type: memory
  type: feedback
  originSessionId: e994533b-9111-480d-839d-692737f78406
  modified: 2026-11-09T01:02:17.844Z
---

**2026-11-09 更新**: DWD スコープ追加は kim に頼まなくてよい。専用 Chrome（`chatgpt-kim-chrome` プロファイル、port 9333、kim@orgiast.jp で Google ログイン済み）に `Target.createTarget` で `https://admin.google.com/ac/owl/domainwidedelegation` を開き、対象行（client_id 文字列を持つ span → closest row）の「編集」button を `.click()`、ダイアログの入力に `Input.insertText` でスコープを追加、「承認」を押して一覧を読み戻す。実例: drivecopy（110910358431552197763）に `admin.directory.user.readonly` を追加し、`offboarding-watch --json` の workspace が 401 → ok になった。操作スクリプトの雛形は chatgpt-cdp.mjs と同型（admin.google.com タブを対象にしたもの）。

旧記録（2026-10-22）: kim に管理コンソールで `calendar.events` を追加してもらった後、Codex 指示書にスコープ名を書いただけで handoff-regret-gate が「Claude 自身が実行できた」と2回差し戻した。gate は「手渡した文字列が後の tool 入力に出現」で判定し、利用と実行を区別していない。

**How to apply:** 管理コンソール系の設定は、まず専用 Chrome(9333) が生きているか `Get-Process chrome` で確認し、生きていれば Claude が実行する。ログインが切れているときだけ「開いている Chrome でログインして」を1操作だけ頼む（[[feedback-admin-console-try-cdp-chrome-first]]）。
