---
name: project_gemini_api_cli_rollout
description: gemini-api-cli（Google公式CLI）全PC導入 11/25 途中。installer はkim-PCで導入成功、whoami判定バグと予算ガード連動が残り
metadata:
  node_type: memory
  type: project
  originSessionId: dbabdc08-24e6-4669-b627-dc368dc2be5a
  modified: 2026-11-25T08:07:06.061Z
---

2026-11-25 グロボ経由 kim 依頼。branch feat/gemini-api-cli-rollout-1125（commit ee6dc036, push済み・PR未作成）。kim-PC で `install-gemini-api-cli.mjs --json` ok:true（v0.5.0、%LOCALAPPDATA%\Programs\gemini-api、PATH・skill・dry-run OK）。キーは keyring に保存済みだが installer が whoami の `credentials["api-key"].source` を読まず keyStored:false と誤判定。

**Why:** Gemini は今月 $314（予算471%・level=stop）、直API 402。gemini-api の実呼び出しはそのままでは失敗し、予算ガードの外で課金が増える経路になる。
**How to apply:** 残りは C:\Users\uers\gb-reports\lbang-cc-1125\HANDOFF.md。PR 着地前に予算ガード連動ゲートを入れる。codex-do は無人枠上限時 `--origin interactive` で動いた。関連 [[project_gemini_spend_source_gemini_cli]]
