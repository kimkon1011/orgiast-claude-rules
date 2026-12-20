---
count: 2
name: feedback_check_existing_pr_before_implementing_issue
description: フォーム/Issue由来の修正依頼を受けたら、実装に着手する前に必ず gh pr list で同一Issueの既存PRを確認する。別セッションが既に直してCI緑のPRを出していることがあり、再実装は二重PRとトークン浪費になる。2026-10-01 実測
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9ff518e7-34b0-48e8-b895-439c7a3f570a
  modified: 2026-09-30T16:52:32.545Z
---

# 実装着手の前に「同一 Issue の既存 PR」を必ず引く

**事象（2026-10-01・購買部アプリ Issue #23）**: ヘッドレス自動セッションで
「⑦完了報酬転記がエラー画面になる」の修正と PR 作成を指示された。原因調査
（遷移表 `lib/domain/caseStatus.ts` で `reward_transferred` へは `arrived` からしか進めない／
シート追記と `reward_transfer_ym` 保存が遷移より前で中途状態が残る／action に try/catch が無い）まで
進んだあと `gh pr list --state all` を引いたところ、**PR #27 がまったく同じ 3 点を修正済み**で
CI（Lint/Typecheck/Test・E2E）も緑だった。危うく同一修正の二本目の PR を作るところだった。

**Why:**
- 自動セッションは前セッションの成果が見えないまま起動する。Issue から再現手順を追うと
  「まだ直っていない」と錯覚するが、直っている成果物は**ブランチ/PR 側**にある。
- 調査を先に全部やると、既存 PR に気づく頃には実装コストの大半を払い終えている。
  確認は**調査より前**（最初の 1 コマンド）に置くべき。
- さらに前セッションは「Codex / cheap-code に委譲できない・Claude 本体の編集もガードで停止」で
  **実装を 管理者 に手渡して**終わっていた。cheap-code レーンで起動したこのセッションは同じ作業を
  実行できた＝レーン次第で「手渡し」は不要だった（[[feedback_handoff_regret_root_cause_every_time]]）。

**How to apply:**
1. フォーム / Issue 由来の修正依頼は、**着手前の最初のアクション**で
   `gh pr list --repo <owner/repo> --state all --limit 15 --json number,title,state,headRefName,url`
   を引き、`headRefName` か本文に当該 Issue 番号を持つ PR を探す。あれば `gh pr checks <n>` と
   `gh pr diff <n>` を読んで**検証に切り替える**（重複ブランチは作らない）。
2. 既存 PR が open で CI 緑なら、成果は「PR を出すこと」ではなく「正しさの検証」に置き換わる。
   検証は ①遷移表など純粋関数を手でトレース ②副作用の有無を実装で確認 ③CI の head SHA が
   現在の head と一致しているか ④壊れた既存データが回復するか、の 4 点。
3. 「実装レーンが使えない」を理由に手渡して終わる前に、**安いレーン（cheap-code / llm-ask）で
   自分が起動し直せないか**を先に検討する。数行〜1 ファイルの修正は安いレーンで足りる。

機械化: memory（本ファイル）+ MEMORY.md 索引（index/apps.md）。
hook 化するなら auto-session の起動プロンプトの手順 1 を「Issue とコードを確認」→
「**まず `gh pr list` で既存 PR を確認**、無ければコードを確認」に差し替えるのが確実
（`orgiast-main/tools/feedback-*.mjs` のプロンプト生成側）。

関連: [[feedback_handoff_regret_root_cause_every_time]] [[feedback_cost_effectiveness_first]]
