---
name: project-interaction-time-reduction
description: kim の対話時間を1/10にする計画。実測値・停止の内訳・5施策・日次ループの設計
metadata: 
  node_type: memory
  type: project
  originSessionId: 4846dd40-6da4-4670-87af-17a6e7580a7a
  modified: 2026-08-30T02:05:27.299Z
---

kim の「セッションでやり取りしている時間を1/10、品質は下げない」という目標に対する実測と計画（2026-08-30 着手）。

## 実測（2026-08-16〜08-30 / 200セッション / 901MB / このPC）
`node ~/orgiast-claude-rules/tools/interaction-loop.mjs --days 14` で再現できる。

- kim の実発話 **2,396回 = 171回/日**
- Claude が止まって kim を待った回数 **1,845回 = 132回/日**
- 張り付き待機（停止から5分以内に kim が返信）**571回・1,200分 = 86分/日**
- 「すすめて」112回（`すすめて|進めて|続けて` 系で127回）、「これ」82回（スクショ添付）

停止の理由別（14日・機械分類）:
REPORT_DONE 573 / OTHER 430 / ASK_INFO 371 / HANDOFF 201 / ASK_PERMISSION 153 /
EMPTY_NOTICE 53 / LIMIT_ERROR 35 / ASK_CHOICE 29 → 削減可能 843（46%）

## kim の発話の中身（Groq分類・1,132件＝全体の47%サンプル）
NEWTASK 26% / QUESTION 17% / BUGREPORT 14% / CONTEXT 13% / OTHER 10% /
NUDGE 9% / MANUAL_RESULT 5% / APPROVE 2.6% / CORRECTION 1.4% / CLARIFY_ANSWER 1.1% / RESTATE 0.7%

**本物の新規依頼(NEWTASK)は26%しかない。残り74%は Claude への反応・催促・状況確認。**
2番目に多い QUESTION 17%（「どう?」「どこ?」「これは?」）は進捗の問い合わせで、
夕方ダイジェストが直接潰す対象。NEWTASK だけに絞っても 45回/日 なので、
**10倍(17回/日)には「1メッセージに複数依頼をまとめる」朝の一括投入が構造的に必須**。

## 診断
**ルールはあるが hook による強制が無い項目だけが実測に残っている。**
ONBOARDING §1.15 は「完了報告で stop せず自律進行」と定めるのに REPORT_DONE が最多。
Stop hook は10本動いているが、全部が「手渡しの質」「テストしたか」を見ており、
**「そもそも止まるべきだったか」を見る hook は1本も無い**（2026-08-30 時点で確認済み）。

構造としては同期ラリー（1指示→1実行→停止→次の指示）になっている。
判断は溜めて束ね、完了は溜めて日次1本にするのが本体。個別 hook 改善は補助。

## 施策（依存順）と削減見込み
1. 止まるな hook（Done Digest）−35回/日 — 残TODOがあるのに完了報告で止まったら block
2. 判断キュー `~/.claude/pending-decisions.jsonl` −28回/日 — 止まらず積んで先へ、まとめて1回聞く
3. 自動再開 −7回/日 — session limit / API error / 空通知
4. 情報の先回り取得 −10回/日 — kim に聞く前に keyserve と過去 transcript を引いたか検査
5. **入り口の集約（kim の運用変更）−60回/日** — 朝の一括投入＋夕方ダイジェスト

**施策1〜4だけでは 2.8倍（171→61回/日）にしかならない。10倍は施策5が必須。**
止まる理由を潰しても、思いついた順に打ち込む限り発話回数は構造的に減らないため。
施策5は kim の判断事項なので勝手に変えない。→ 提案書で A/B/C を提示済み。

## 全PCへの配布（2026-08-30 実施・PR #137/#138/#139/#140）
配布経路は既存のものに乗せた。**新しい仕組みは作っていない**。
1. main へマージ → 各PCの SessionStart で `onboarding-sync` が `git pull --ff-only`
2. `fleet-command.json` の `runId` を更新して `task: rules-resync` を出す
   → 各PCが毎日03:15の `fleet-poller` で `onboarding-sync --force` を1回だけ実行
3. 各PCが `fleet-sheet-report` でフリートシートへ適用状況を報告
   （送るのは**版・自己テスト結果・最終実行時刻の3つだけ**。発話内容も集計値も送らない）
4. `node tools/interaction-rollout.mjs` で 適用済/未適用・旧版/未報告 を一覧
5. `--watch` が毎晩走り、**変化した日だけ** Discord へ通知。全台適用済で1回だけ「完了」を出して黙る
   （オプトイン: `~/.claude/interaction-rollout-watch` があるPCだけ。kim-PC で有効化済み）

初回実測: **適用済1台(kim-PC) / 未適用・旧版0台 / 未報告24台**。
シートで実際に報告しているのは **kim-PC / kimko-PC / 古川龍慶のノートブック の3台だけ**で、
残りは「報告実績なし＝未導入か電源off」。異常として数えないこと（[[project_fleet_liveness_classification]]）。

### 未解決の穴
`onboarding-sync` の zip フォールバックは **`.git` が無いときだけ**動く。
`.git` があるPCが diverged していると `git pull --ff-only` が失敗し、
**例外は握り潰されて静かに未更新のまま**になる。kim-PC の `~/orgiast-claude-rules` が
まさにこれ（`feat/pc-hardware-spec`・未コミット75件・main より53遅れ）。
別セッションの作業なので勝手に直さない。適用状況の列で「旧版」として可視化はされる。

## 資産
- `tools/interaction-loop.mjs` + `.test.mjs`（commit `091a6bb`）— 対話回数版の cost-work-loop
- 提案書アーティファクト: https://claude.ai/code/artifact/39ec75d2-43da-480a-9bfc-a9ba1e8a8fd6
- 日次配線: nightly-batch.ps1 に `--digest` を追加（静穏ルール＝5指標が±5%以内なら書かない）

## 落とし穴
- transcript の user 行には人間の発話でないものが混ざる。`<task-notification>` /
  `Stop hook feedback:` / `<system-reminder>` のみ / `[Request interrupted` /
  `<user-prompt-submit-hook>` を除外しないと**発話数が 3,364 と 41% 過大**になる。
- 停止は「人間の発話の直前にあった text だけの assistant ターン」1件に限る。
  途中経過の text ターンまで数えると停止数が実発話数を超える（初版 Codex 実装が 14,125 回と出した）。
  → [[feedback_codex_tests_can_hide_broken_feature]] の実例。テストは全green だった。

関連: [[feedback_proactive_continuation]] [[project_cost_work_loop]] [[feedback_minimize_user_work_absolute]]
[[feedback_notifications_must_carry_new_information]] [[feedback_handoff_only_for_quality]]
