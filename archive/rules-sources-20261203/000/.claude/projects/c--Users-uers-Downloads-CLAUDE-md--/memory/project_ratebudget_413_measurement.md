---
name: project_ratebudget_413_measurement
description: "PR #599(rate-budget の estimateTokens を CJK 1文字≒1トークンに修正)の実効性を executor-usage.jsonl の前後窓突き合わせで測る手順と実測値。2晩分の夜間窓で確定: 413 はマージ後 calls=447 に対し 0件（修正前は 5〜17%/日）"
metadata:
  node_type: memory
  type: project
  originSessionId: 0ac627f4-0850-45d7-9b36-2694b40af24a
  modified: 2026-10-04T18:02:47.885Z
---

# rate-budget の http_413 は `~/.claude/executor-usage.jsonl` の前後窓突き合わせで測る

**背景**: Groq 無料枠の TPM 制限に対し `tools/rate-budget.mjs` の `estimateTokens` が `size/charsPerToken` 方式で日本語を過小評価し、送信してから HTTP 413 を食らっていた。PR #599 で ASCII 4文字≒1トークン／非ASCII 1文字≒1トークンの合算に修正（マージコミット f129e45、2026-10-01 03:43 JST）。

**計測の正本とやり方**（読み取り専用・再現可）:
- 台帳は `C:\Users\uers\.claude\executor-usage.jsonl`（1行1呼び出し、`status` に `http_413` / `http_429`）。`tools/usage-stats.mjs:409-411` が cutoff 窓で集計している。
- スクリプト: `~/.claude/scratchpad/http413-post-pr599.mjs`（前後24時間＋日別＋時間別＋マージ後の理由内訳）、`http413-statusdist.mjs`（status 分布）。どちらも読み取り専用。
- **交差検証が要る**: 413 が 0 になった理由は「ローカル抑止」か「他プロバイダへフォールバック」か。status 分布を併せて見る（今回、POST 窓に deny/skip の新ステータスは出ず、ok が 134→139 に増えた＝llm-fallback 経由の正常化と整合）。

**実測（2026-10-03 03:17 JST 時点、全9,898行 parse error 0。2晩分で確定）**:
- PRE  09-29 18:43Z→09-30 18:43Z: calls=198 / 413=10 (**5.05%**) / 429=21
- POST 09-30 18:43Z→10-02 18:17Z: calls=447 / 413=**0** (0.00%) / 429=16
- 夜間窓（03:00 JST = 前日18Zバケット）: 第1晩 10-01 18Z calls=62・413=0、第2晩 10-02 18Z calls=74・413=0・429=0。**2晩連続で 413 ゼロ**。
- 日別の 413 は 09-20〜09-30 が毎日 7〜51件（4.4〜17.3%）だったのが、マージ後 10-01=0 / 10-02=0。マージ当日 09-30 の 9 件は全件マージ前に集中。
- 実装反映先: 夜間ジョブの実行ツリー `C:\Users\uers\.claude\nightly-repo`（`nightly-bootstrap.ps1` が毎ジョブ fetch+reset）と、フック実体ツリー `C:\Users\uers\orgiast-main` の両方で `nonAsciiTokensPerChar` を確認済み。

**結論（2026-10-03 確定）**: PR #599 の実効性は2晩分の夜間窓＋マージ後2日全体で裏付けられた（[[feedback_single_night_sample_is_not_evidence]] の要件を満たす）。http_413 は解消。この計測目的は完了。

**追記 2026-10-04（3日目の再確認・読み取り専用）**: 10-04 03:02 JST 時点で POST窓 calls=631 / 413=0（全10,082行 parse error 0）。日別 10-03（部分）も 413=0、第3夜間窓 10-03 18Z バケット（26 calls 時点）も 0。マージ後3日連続ゼロで結論の変化なし。`orgiast-main` は detached HEAD で毎時 `OrgiastSyncMainTree` が追従するため、ここだけ見て「未反映」と誤判定しない（[[feedback_pr_merge_detached_head_misreports]]）。

**封印 2026-10-05（監視終了・読み取り専用）**: 10-05 03:02 JST 時点で POST窓 calls=821 / 413=0（全10,272行 parse error 0）。日別は 10-01=0 / 10-02=0 / 10-03=0 / 10-04（全日）=0 の**4日連続ゼロ**、第4夜間窓 10-04 18Z バケットも 0。修正前（09-20〜09-30 は毎日 7〜51件・4.4〜17.3%）からの解消は揺るがない。**この目的の夜間再計測はここで終了する**——以後の headless 再開セッションは本メモの「完了」を読んで再実行しないこと。もし将来 413 が再発した場合は、estimateTokens の係数（nonAsciiTokensPerChar）が前提から崩れていないか（例: 新プロバイダ・新しいコンテンツ種別）を先に疑る新規目的として立て直す。
