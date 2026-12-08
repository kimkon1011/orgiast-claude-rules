---
count: 2
name: feedback-feedback-kit-legacy-modal-registry-sweep
description: feedback-kit install は旧フォームの DOM だけ消して配線 JS を残す(読込時 null 落ちで全停止)。登録台帳は nightly-repo で rescue に掃かれるので verify 直後に deploy し、エントリは正本へ別途マージ
metadata:
  node_type: memory
  type: feedback
  originSessionId: 63ee3d04-8ae1-404e-86a6-db783d6d429b
  modified: 2026-10-15T16:23:12.875Z
---

feedback-kit（`tools/feedback-kit/install.mjs --upgrade`）を既存アプリに当てたら、(1) 旧フォーム配線 JS を自分で消す、(2) e2e でページ読込に JS エラーが無いことを確認してから deploy、(3) 登録台帳の変更は約10分で消えるので verify が通った直後に deploy する。

**Why:** 2026-10-13 倉庫アプリ。`replaceLegacyModals` は `#feedbackDialog` の中身を iframe に置き換えるが、index.html の `document.getElementById('btnCloseFeedback').addEventListener(...)` 等は残るため、読込時に TypeError で script 全体が止まり備品一覧も勤怠も動かなくなる状態で push 直前だった（bihin-ui e2e のタイムアウトで検出）。また kit が書く `nightly-repo/tools/feedback-zero-registry.json` のエントリは auto-session rescue（10:00/10:04 など）が rescue 枝に退避して origin/main に戻すため、インストール直後は verify ok でも数分後に `zero-backlog-registered`/`dm-submitter-on-done` 不足でゲートに止まる。

**How to apply:**
- install 後に `grep -n "getElementById('feedbackForm')\|btnCloseFeedback\|feedbackThumbs" index.html` し、残っていれば開閉だけに縮小。kit の「閉じる」は `style.display='none'` なので `dialog.close()` に付け替える。
- 台帳が消えていたら `git -C ~/.claude/nightly-repo checkout <rescue commit> -- tools/feedback-zero-registry.json tools/feedback-apps.json` → `node tools/feedback-kit/verify.mjs --app <dir>` が ok → 同じ分内に deploy。
- エントリの diff を runs/ に保存し、正本（kimkon1011/orgiast-claude-rules）へは書込権限のある PC/管理者 でマージ（cr568 は push 不可、[[feedback-fork-pr-never-automerges]]）。
- Playwright で偽 `google.script.run` を使うときは `addInitScript` ではなく `<head>` に `<script>` を埋め込む（`setContent` では init script が走らない）。iframe 内 localStorage を使うページは `setContent` ではなく file:// で開く。

**追記 2026-10-16: 正本反映は完了済み（PR #763）。上記の「checkout で戻す」workaround は不要。**

`gh api` 実測（正本 main）: `tools/feedback-apps.json` に `"倉庫アプリ":"cr568/warehouse-app"`、`tools/feedback-zero-registry.json` に 倉庫アプリ エントリ（appName=倉庫アプリ / kind=gas / intake=relay / refs=FEEDBACK_BBB271DAAB67_*）。PR #763 が 2026-10-15T07:53:44Z にマージ済み。rescue に掃かれた分はこの PR に byte 一致で取り込まれた。

ゲートの実体（2026-10-16 実測・再確認）:
- GAS アプリの §2.11 ゲートは `feedback-form-gate.judge()` → `checkKit()` → `tools/feedback-kit/verify.mjs --app <root>` → **zero registry** で判定する。`feedback-apps.json` の登録チェックは **kind=next 専用**（`if (kind === 'next')`）。
- 倉庫アプリの実ルートは **`D:/repos/warehouse-app/current-app`**（`D:/repos/warehouse-app` 直下ではない。直下を `--app` に渡すと `kind:null` で全項目 missing になり誤診する）。
- `node tools/feedback-kit/verify.mjs --app D:/repos/warehouse-app/current-app` → `{"ok":true,"missing":[]}`（ローカル registry / 正本 registry の両方で）。`judge({command:'clasp push -f', cwd:'D:/repos/warehouse-app/current-app'})` → `{"deny":false}`。

関連: [[project-warehouse-app-bihin]] [[reference-barcode-app-deploy]] [[feedback-fork-pr-never-automerges]]

## 索引の要約
- feedback-kit導入は旧フォーム配線JSを消さないと読込時に全停止。GASのゲートはzero registry判定(apps.jsonはkind=next専用)。倉庫アプリの正本反映はPR #763で完了(2026-10-15)・checkout回避は不要