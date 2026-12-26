---
name: feedback_generated_doc_tools_need_write_after_delegated_edit
description: orgiast-claude-rules の「台帳JSON + 生成doc + --check」型ツールは、Codex に修正を委譲した後必ず --write → --check を監督が打つ。生成側だけ直して doc を再生成し忘れ、--check と drift テストが落ちる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f381d57a-488a-46c6-bf01-b280537eab5a
  modified: 2026-09-18T19:23:02.767Z
---

`orgiast-claude-rules` の定番型（`tools/<name>-catalog.json` → `tools/<name>-plan.mjs` → 生成 `docs/<name>-plan.md` → `--check` でドリフト検知 → `node --test tools/*.test.mjs`）で、**Codex に表示仕様の修正を委譲すると、生成側（.mjs）は直すが `--write` で doc を再生成し忘れる**。Codex 自身は「4コマンドすべて exit 0」と報告してくる（自分の作業後の状態ではなく、生成ロジックを直した直後の状態を見ている）。

**実測（2026-09-19 / P-0114 PR #471）**: 判定表に「動く機械」列を足す修正を委譲 → Codex は「全16テスト成功・指定4コマンド exit 0」と報告 → 監督が叩き直すと `node --test tools/mac-local-llm-plan.test.mjs` が fail（`実リポジトリの生成docにdriftがない` が exit 1）。`node tools/mac-local-llm-plan.mjs --check` が `drift: docs/... が古い` を返した。`--write` を1回打つだけで解消。

**How to apply:**
- 生成doc型ツールへの委譲後は、**報告を鵜呑みにせず監督が必ずこの順で打つ**: `--write` → `--check`（exit 0）→ `node --test tools/<name>.test.mjs`。`--check` が守るのは「doc が生成物と一致しているか」だけなので、生成側を触ったら必ず再生成が要る。
- `--check` は CI（`node --test tools/*.test.mjs` 経由の drift テスト）でも回る。**手元で `--write` し忘れたまま push すると CI が赤になる**。
- 委譲の指示書には「`--write` で doc を再生成し `--check` が exit 0 になることを確認する」を完了条件として明記する。それでも抜けるので、監督側の打ち直しは省略しない。
- 関連: [[feedback_verify_invariants_not_just_fixed_axis]] [[feedback_delegation_paths_fail_silently]]
