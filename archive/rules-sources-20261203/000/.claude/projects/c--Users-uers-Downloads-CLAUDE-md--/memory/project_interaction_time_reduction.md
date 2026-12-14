---
name: project-interaction-time-reduction
description: kim の対話時間を1/10にする計画。実測値・停止の内訳・5施策・日次ループの設計
metadata: 
  node_type: memory
  type: project
  originSessionId: 4846dd40-6da4-4670-87af-17a6e7580a7a
  modified: 2026-08-30T17:14:02.295Z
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
5. `--watch` が毎晩走り、①台数が変われば通知 ②稼働中の全PCが適用済なら `✅` を1回出して恒久的に黙る
   ③**12時間進んでいなければ停滞アラート**（未取込PC名＋そのまま貼れる修復文つき・1日1回まで）
   （オプトイン: `~/.claude/interaction-rollout-watch` があるPCだけ。kim-PC で有効化済み）
   **user に「翌朝確認する」作業を負わせない。成功時だけ通知して失敗時に沈黙するのは設計の誤り**（kim 指摘・2026-08-30）。
   分類は4つ: `適用済` / `旧版` / **`稼働中だが未取込`（3日以内に報告があるのに列が空＝実害）** / `未導入・電源off`。
   **完了判定と通知対象から未導入を外す**こと。入れると24台が常時残り永久に鳴り続ける。

初回実測: **適用済1台(kim-PC) / 未適用・旧版0台 / 未報告24台**。
シートで実際に報告しているのは **kim-PC / kimko-PC / 古川龍慶のノートブック の3台だけ**で、
残りは「報告実績なし＝未導入か電源off」。異常として数えないこと（[[project_fleet_liveness_classification]]）。

### 配布が届かない穴（2026-08-30 に発見し全部塞いだ）
当初 `onboarding-sync` の zip フォールバックは **`.git` が無いときだけ**動いた。
`.git` があるPCが diverged していると `git pull --ff-only` が失敗し、
**例外が握り潰されて静かに未更新**のまま skills/hook/CLAUDE.md だけ成功表示になる。
→ PR #146 で修正（取得失敗時も zip へ、`git status` のファイルは保護、結果を必ず1行で明示）。
→ 初回フォールバックが書いたファイルを次回「人の変更」と誤認して**その版で凍結**する
　二次不具合も同時に発見（除外が2件→55件に膨張）。書いた内容の sha256 を
　`~/.claude/onboarding-sync-fallback.json` に記録して自己出力と人の編集を区別。
→ インストーラも同じ穴があった（pull失敗を握り潰し `$gotRepo=true`）。PR #149 で修正。

**汚れたPCの手当（実機検証済み・一度やれば以後は自動化に戻る）**
1. そのPCの Claude Code に「`tools/onboarding-sync.mjs` を raw main の内容で上書きしてから
   `--force` で実行して。未コミットの作業は消さないこと」と頼む（最短）
2. PowerShell 1行（変数記号なしなので貼り付け先を選ばない）
3. 配布キットのインストーラ1行（PR #149 以降は汚れたPCも直る）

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

## 実測確認（2026-08-31 auto-session）
`--watch` の停滞アラート(PR #171, STALL_AFTER_MS=12h)が**実際に Discord へPOSTされ response.ok**で
state に `lastStallNotifiedAt` が書かれることを実機確認（kimko-PC「稼働中だが未取込」を検知して発火）。
runtime実行系(`~/Downloads/orgiast-claude-rules`)は git的にはuntracked/古いブランチのままだが、
該当ファイルの中身は origin/main の PR #171 と diff無しで一致 — 機能面は最新。以後この機構の生死確認は
`~/.claude/interaction-rollout-state.json` の `notifiedAt`/`lastStallNotifiedAt` の鮮度で足りる。

## 施策5「入り口の集約」実装（2026-08-31 auto-session / PR #175 マージ済み）
kim承認済みの3点をコード化: ①受け口 `tools/discord-inbox-intake.mjs`（Discordチャンネルから人間の投稿だけ拾い
`pending-decisions.jsonl` へ）②朝バッチ `tools/morning-batch.mjs`（1通に集約してWebhook通知＋`next-session.md`へTODO追記＋
decisionsをbatched化）③夕方ダイジェスト `tools/evening-digest.mjs`（batch-queueの結果＋未処理判断件数を1通で）。
判断キュー本体は `tools/pending-decisions.mjs`（`~/.claude/pending-decisions.jsonl`。**既存の
`~/.claude/batch-queue/pending.jsonl`(安いAI用ジョブキュー)とは別物**、名前が紛らわしいので注意）。
テスト9件green・全体730 pass。**まだ実行していないのは `register-morning-batch-task.ps1`(毎日07:00) /
`register-evening-digest-task.ps1`(毎日18:00) の2本だけ**——これを実行して初めてDiscordへ実際に届くようになる
（kimの最終承認後に登録する設計。`--dry-run` で実際の文面を確認してから登録するとよい）。

## 索引の要約
- kim発話171回/日・停止132回/日。**止まるべきだったかを見るhookが1本も無い**。施策1〜4で2.8倍、10倍は運用変更が必須
- 施策5のコードはPR #175でmain済み。残りはScheduled Task登録2本のみ（kim承認待ち）
