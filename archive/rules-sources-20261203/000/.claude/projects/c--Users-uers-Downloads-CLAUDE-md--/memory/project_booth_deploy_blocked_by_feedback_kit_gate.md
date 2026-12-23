---
name: project-booth-deploy-blocked-by-feedback-kit-gate
description: ブース制作アプリの本番 webapp は @63 で止まっており、FB-row の実装（row20/21/22/28/30/32/33/37）は master と GAS HEAD にあるのに利用者に出ていない。原因は feedback-form-gate で、素の install.mjs は FeedbackRelay.js を丸ごと上書きして Checklist.js が呼ぶ独自関数を消すため「コマンド1発」では解けない
metadata:
  node_type: memory
  type: project
  originSessionId: efed8275-b9cd-4e48-acb7-25c8caacc2d4
  modified: 2026-10-29T08:31:38.342Z
---

2026-10-15 実測（FB-row32 セッション）。`C:\Users\uers\Downloads\ブース制作アプリ`
（`kimkon1011/booth-production-app`, scriptId `1aYHQBPv…QunTLDdAUqq-pB`, `.clasp.json` rootDir=`src`）の本番 webapp は
`clasp deployments` で **`AKfycbw029LMCGep8CBGDRg1EOb_gsI81zeGqCmq8umPsRQkwYP1MSae7pSDkLJ6vBpKNq87 @63`**
（"FB31 案件キーワード絞り込み / FB33 撤収日先頭項目"）のまま。row32 の QR 表示 (`ee4d839`, 2026-10-12) は
**origin/master にも本番 GAS HEAD にも入っている**（`origin/gas-sync/1791848369777-…` の read-back に `qrImageUrl` が4ファイルで存在）のに、
`GET …/exec?app=checklist` は 105,166B で `qrBox` を含まない＝**未配備**。FB28/row30 も同じ理由で止まっていた。

**Why（素の解消コマンドが効かない理由）:** `clasp push`/`clasp deploy` は PreToolUse hook
`~/.claude/nightly-repo/tools/feedback-form-gate.mjs`（settings.json:547）に阻まれる。判定は
`.feedback-exempt`(要user同意) → `hasFeedback` → `hasEmbeddedForm` → `checkKit` の順で、
ブースアプリは `src/FeedbackRelay.js` があるため `checkKit` まで進み `.feedback-kit.json` 不在で deny。
hook は `install.mjs --app … --upgrade` を案内するが、**そのまま実行すると本番が壊れる**:
`install.mjs --dry-run` の対象は6ファイル（`ui/FeedbackForm.html`, `FeedbackRelay.js`, `CaseApi.js`,
`ui/Checklist.html`, 新規 `FeedbackKitIntegration.gs`, `FeedbackKitLauncher.html`）で、
`src/FeedbackRelay.js` は正本テンプレートで**丸ごと上書き**（アプリ570行/24,118B vs 正本648行/28,770B）。
上書きで消えるアプリ独自5関数のうち `_FeedbackRelay_postToChannel` と `_FeedbackRelay_replyInChannel` は
**`src/Checklist.js:873,936,964` から呼ばれている**（当日チェックリストの緊急持ち出し依頼の Discord 投稿・修正・取消）。
また `doGet` 改名（`CaseApi.js`）と `ui/Checklist.html` の `#fbModal` の iframe 置換も入る。

**How to apply:**
- 「FB-row が未完了」を見たら、まず `git -C <booth> ls-tree -r --name-only origin/master -- src/<対象>.js` と
  `git log origin/master -S "<識別子>"` で**実装済みか**を先に確定する（row32 は実装済みだった）。
  次に本番実測: `curl` 相当で `…/exec?app=checklist` を取得し、目当ての DOM id を grep。無ければ**未配備**が残作業。
- 未配備の解消は「install を1回叩く」では済まない。**正本6関数をアプリ独自5関数を残してマージ**してから
  `.feedback-kit.json` を置き、`clasp deploy -i AKfycbw029… -d "…"`。スタッフURLは変わらない。
- `.feedback-exempt` を自分で置くのは安全機構の自己解除なので**やってはいけない**（user 同意が要る）。
- ロールバックは @63 が残っているので、`clasp deploy` で作り直せば戻せる。
- **2026-10-29 解消（実測）**: 本番は既に kit 1.0.0 統合済みで、不足は 1.1.0 の `submitter-history-link` だけだった。
  手順: ①clasp pull 直後の `src/FeedbackKitIntegration.js` を `.gs` に改名（install/verify は `.gs` 名しか見ず、`.js` だと「doGet が複数」で止まる。clasp では同一ファイル）
  ②verify で不足を診断（push しない比較用ディレクトリに仮の .feedback-kit.json）③不足分だけを正本テンプレートから**追加のみ**で取り込む（`FeedbackRelay_historyUrl` / `FeedbackRelay_serveHistory` / `template.historyUrl` / フォームのリンク2か所）
  ④`.feedback-kit.json` を kitVersion 1.1.0 で置き verify `ok:true` を確認 ⑤`HANDOVER.md`（2026-10-29 に正本リポジトリへ新規作成済み）もステージングへコピーして push。
  **install.mjs --upgrade は FeedbackRelay.js を丸ごと上書きするので使わない**。master bound（`Downloads/reブースタスク進捗管理表-bound`）は FeedbackRelay を持たず方式B判定になるため、`FeedbackDialog.html` に共通フォーム（`?form=feedback&app=ブース制作アプリ`）へのリンクを1本入れて通した
- 関連: [[feedback_booth_drive_cmdqueue_enables_live_verify]] [[project_booth_exec_panel_percase]] [[feedback_autosession_cwd_is_generic_real_target_is_elsewhere]] [[project_booth_app_feedback_and_learning_loop]]
