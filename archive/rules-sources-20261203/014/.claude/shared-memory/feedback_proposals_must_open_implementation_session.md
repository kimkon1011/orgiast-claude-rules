---
name: feedback-proposals-must-open-implementation-session
description: 自動提案（新AI候補・コスト改善）は Discord DM や未マージ PR で終わらせず、「実装提案セッション」を kim-PC に自動で立ち上げて持ってくる（kim 2026-10-09「DMだけではなく実装の提案をセッションで立ち上げてしてきて」）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 575510cc-0575-4591-8248-674da6a4224d
  modified: 2026-10-09T14:26:48.933Z
---

**自動提案の完了条件は「kim が開いたセッションに、採用案・変更内容・費用効果・承認ボタン相当が並んでいる」こと。** DM 1 通や open PR は「届いた」に数えない。

kim 2026-10-09: model-scout が新AI候補 4 件を DM した直後に「DMだけではなく実装の提案をセッションで立ち上げてしてきて」。同日の前段で「新しいAIの提案が無い」「他AIの活用に消極的に見える」とも指摘。背景には、9 月の cost-improve PR 4 件が未マージのまま誰にも届かなかった実害がある。

**Why:** kim の行動単位は「開いているセッションで Yes/No を言う」。DM は読んでも次の行動につながらず、PR はレビュー導線が無い。提案を kim の作業導線（VS Code の Claude Code セッション）に乗せるまでが自動化の責務。

**kim 2026-10-09 追加「もっと積極的に」→ 積極度の基準（全PC）:**
1. 新AI偵察は**日次**（週1は受け身）。情報源は OpenRouter カタログ＋各社公式リリース（Gemini Web 検索）＋X（grok-x-fetch）。
2. 候補が出たら**当日に eval を回す**（夜間バッチを待たない）。
3. 低リスク用途（summarize／classification／extraction）は**承認を待たず自動採用**: 安くて合格率が現行−3pt 以内なら即ルーティング変更、7 日間の自動ロールバック（失敗率・429 が悪化したら戻す）付き。kim には事後報告 1 行。
4. 高リスク用途（code／jp_reply）と、新規契約・キー発行が要る新プロバイダは**提案セッション**。登録手順・費用試算・初月予算・オートチャージ設定まで用意した状態で持っていく。
5. 安さだけでなく**能力**でも提案（1M 文脈・マルチモーダル・新機能）。費用が上がっても「今できないことができる」候補は提案に乗せる。
「見送り」「様子見」を既定にしない。迷ったら試験導入して測る。

**2026-10-09 23:2x 実装完了**: PR #677（`tools/proposal-session.mjs`、`skills/session-start/SKILL.md` §1.5）マージ。model-scout 初回実走で Haiku 5.5（eval 15/15、$0.1/$0.5）と Ling 3.1 Flash の提案 7 件が `~/.claude/proposals/` に生成され、`next-session.md` 先頭に `<!-- PROPOSAL-SESSION START -->` ブロック、kim へ DM 済み。次の `/session-start` で 1 件目「classification に Claude Haiku 5.5 を採用」が提示され、「承認」で Codex が routing 変更→PR→pr-merge まで進む。判断依頼④（CommandQueue フォルダ `claude-booth-cmds` 1W9uuMTPO_rduhD3l2a7eLxuU0bngRjPz を cr@orgiast.jp に編集者共有）は暫定 B で回答し、A は kim 同意待ちの提案として扱う。積極モード（`codex-task-scout-aggressive.md`）は未着手。

**How to apply:**
- 提案を出す側（model-scout／cost-improve-loop／decision-watch 等）は `tools/proposal-session.mjs`（2026-10-09 Codex 実装依頼）に「題名・根拠・採用案・変更差分の見積・費用効果・却下時の代替」を渡す。proposal-session が ①提案ファイルを `~/.claude/proposals/` に保存 ②次セッションの最初のプロンプトとして提示されるよう `next-session` 導線に登録 ③既存の VS Code セッション自動起動経路で kim-PC に立ち上げる ④kim の「承認」で Codex 実装→PR→pr-merge まで進める。
- DM は「セッションを立ち上げた」の通知に格下げする（本文は 1 行＋セッション名）。
- 新AI候補は eval 結果が出てから提案にする（品質未検証のまま採用案にしない）。eval が未了なら「評価中・結果が出たら提案セッションを開く」と DM し、eval 完了をトリガにセッションを開く。
- 関連: [[feedback-other-ai-is-default-never-offer-removal]] [[feedback-minimize-user-work-absolute]] [[feedback-always-close-with-next-and-autopilot]]
