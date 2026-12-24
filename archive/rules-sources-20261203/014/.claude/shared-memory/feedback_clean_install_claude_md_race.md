---
name: feedback-clean-install-claude-md-race
description: "clean-install CI の rules:claude-md NG は PR の問題ではなく「onboarding-sync が CLAUDE.md を書く前に setup --converge(2〜3分)を同期実行する」競合。main で通っていたのは converge が即失敗していた偶然。2026-10-18 に登録順を入れ替えて修正（PR #871）"
metadata:
  node_type: memory
  type: feedback
  originSessionId: f697a78c-c9cc-4617-9cfa-c5abe6a04071
  modified: 2026-10-18T08:16:49.284Z
---

**事実（2026-10-18 実測）**: PR #871 の clean-install が `[NG] rules:claude-md` で落ちた。診断ログ比較で、失敗 run は onboarding-sync が `updated repository` の後に hook 登録（`setup.mjs --converge`、timeout 180 秒・実測 129 秒 @main でも同じ）に入ったまま、検証ステップ（setup --verify）が先に走っていた。直前に通った run では converge 子プロセスが `AssignProcessToJobObject: (50)` で**即失敗**し、その直後に CLAUDE.md が書かれていた。

**Why:** 「main では通る／自分の PR だけ落ちる」でも PR のコードが原因とは限らない。先行 run が偶然の失敗経路で通っているケースがある。CI 失敗はまず `gh run download <id>` で診断アーティファクト（clean-install-logs/diag-onboarding-sync.log）を取り、通った run と**時系列で**比べる。

**How to apply:**
- clean-install の `rules:claude-md` NG → まず diag-onboarding-sync.log に `updated (hash …)` 行があるか、`hook registration failed` が出ているかを見る。
- 修正は onboarding-sync.mjs の hook 登録を `deferredHookRegistration` に積んで main の finally（CLAUDE.md 更新後）で実行する形にした。戻さない。
- setup --converge はクリーン HOME で 2 分超かかる（main/branch 同じ）。「自分の変更で遅くなった」と疑う前に main で同条件計測。
[[project-fleet-chase-obligation-ledger]]
