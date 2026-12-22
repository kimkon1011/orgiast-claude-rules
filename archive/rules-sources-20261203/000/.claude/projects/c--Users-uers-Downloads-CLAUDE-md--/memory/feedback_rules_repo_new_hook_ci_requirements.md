---
name: feedback-rules-repo-new-hook-ci-requirements
description: rules repo に deny hook やルール行を足す PR が CI で落ちる定番4点（gate contract・rollout・21000B・template再生成）と、衝突時は CI が起動しない
metadata:
  node_type: memory
  type: feedback
  originSessionId: e62bc66f-5298-4f5f-b8f8-c834bc188a14
  modified: 2026-11-25T11:58:37.843Z
---

orgiast-claude-rules に PreToolUse の deny hook や ONBOARDING の 🔴 行を足す PR は、次の4点を最初から入れないと CI で落ちる（2026-11-25 PR #2748 で4往復した）。
1. `tools/gate-remedies.md` に remedy 節（gate-contract.test.mjs「deny hook has no contract」）
2. `tools/gate-rollout-manifest.json` に7日窓の rollout entry（「missing rollout entry」）
3. ONBOARDING の必須ルール合計は 21000 bytes 以下（onboarding-classifier.test.mjs）。足すなら同時に圧縮する
4. CLAUDE.md.template と tools/claude-md-legacy.json は手で編集せず生成スクリプトで再生成する（rule-dedupe.test.mjs）
さらに、PR が main と衝突していると pull_request の CI は1本も起動しない。statusCheckRollup が空なら `git merge-tree --write-tree origin/main HEAD` で衝突を疑う。

**Why:** 修正→push→CI失敗を4回繰り返し、マージまで約2時間かかった。
**How to apply:** rules repo の hook/ルール追加を Codex に頼む指示書に、この4点と「push 前に origin/main を merge」を最初から書く。関連テストは `node --test tools/gate-contract.test.mjs tools/onboarding-classifier.test.mjs tools/rule-dedupe.test.mjs` を必ず含める。
