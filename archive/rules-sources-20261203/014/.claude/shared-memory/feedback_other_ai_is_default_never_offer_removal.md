---
name: feedback-other-ai-is-default-never-offer-removal
description: 他AI（Codex/Gemini/DeepSeek/Groq/Kimi/Mistral/OpenRouter/GLM）は「積極的に使うのが既定」。残高切れ・キー失効・429/403 は補充・再発行・自動切替で使い続ける理由であり、「外す／やめる」を kim への選択肢に並べない（kim 2026-10-09 指摘「他AIを使うことにまだ消極的な印象。もっとハッキリ強調して」）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 575510cc-0575-4591-8248-674da6a4224d
  modified: 2026-10-09T13:20:28.184Z
---

**他AIを使うのが既定。Claude だけで済ませる方が例外で、例外には理由の明記が要る。**

kim 2026-10-09: nishi-PC からの「kimi 残高 $0、mistral 403」に対して私が「入金 or ルーティングから外す／再発行 or 外す」と並べたところ、「他のAIを使うことに対してまだ消極的な印象を受ける。もっとハッキリ強調して」と指摘された。kim の決定は 入金・再発行・prompt 承諾の全部 Yes。

**Why:** コスト最適化の順序（測定→キャッシュ→文脈削減→バッチ→委譲）の終点は「他AIへ流して Claude の出力を減らす」こと。他AIの障害時に「外す」を既定にすると、流し先が Claude に戻って最も高いレーンへ逆流する。kim は他AIの費用（Kimi 数十ドル、Mistral 無料枠〜少額）より Claude 監督の時間と課金を高いコストと見ている。

**How to apply:**
- 残高切れ → 「入金します（オートチャージ ON）」を既定で提示。**全プロバイダ、オートチャージ ON が既定**（kim 2026-10-09: 「無くなったら言う」運用で誰も言わず機会損失。しきい値$5・補充$20・月上限$100 を標準）。残高監視が `low` を出したら kim へ DM まで届かせる。キー失効/403 → 「再発行します」を既定で提示。選択肢に「外す／やめる／縮小」を**書かない**。
- 他AIの障害は「Claude で代替」ではなく「別の他AIへ自動切替（OpenRouter/DeepSeek/Groq 等）」で吸収し、復旧したら戻す。
- 新しい作業の割り振りを書くときは、他AIレーン名を**先に・具体的に**書く（例: 「要約は Gemini、下書きは Kimi、実装は Codex、Claude は verify だけ」）。「必要なら他AIも使う」のような弱い表現は禁止。
- 配布ルールへ明文化済み: PR #671（CLAUDE.md.template／ONBOARDING.md、2026-10-09 マージ）。
- kim の追加指摘（同日）「新しいAIの提案が無い。オートパイロットは動いているのか」→ 実測: `OrgiastCostImproveLoop`（日次）・`OrgiastCostWeeklyImprove`（週次）・`OrgiastAutopilot` は kim-PC で稼働中だが、①出した提案 PR が未マージで放置（#406 方針矛盾→クローズ、#591 陳腐化→クローズ、#420 マージ、#566 市況マップは静的カタログで kim へ届く経路なし・main と衝突）、②`cost-*.mjs` に新モデル・新プロバイダを探す処理が無い（既存プロバイダ間の最適化のみ）。対処: `tools/model-scout.mjs`（OpenRouter /models の差分＋値下げ検知→kim へ週次 DM→eval 自動投入）を週次ループへ追加（Codex 実装中）。教訓: **自動提案は「PR が出た」で終わりではなく「kim に届いて採否が決まる」まで**を完了条件にする。
- 関連: [[feedback-cost-effectiveness-first]] [[feedback-never-trade-dev-quality-for-cost]] [[feedback-minimize-user-work-absolute]]
