---
name: feedback-no-fable5-subagent
description: Fable は「定額内なら監督用のみ」可（2026-09-03 改定）。旧「全用途禁止・別課金」は前提が誤りだった。サブエージェント/実装への指定は今も禁止
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 053c3f6e-9632-458c-8eb0-ad311ba59669
  modified: 2026-09-03T08:43:29.223Z
---

**Fable は監督（設計・分解・指示・レビュー・検証＝メインループ）に限り使用可。ただし自分のアカウントで
定額内と確認できている場合のみ**（単一の設定源 `tools/fable-policy.json` の `planIncluded`）。
**サブエージェント / 実装 / 量産 / 分類への Fable 指定は引き続き禁止**（単価が Opus の2倍、§1.18 の委譲原則）。
実装は Codex（[[feedback-codex-for-coding]]）、量産は Sonnet、分類は Haiku、長文脈は Gemini。

## 前提が誤りだったと分かった経緯（2026-09-03・kim 指示で改定）

旧ルールは「Fable5 は別課金枠だから全用途禁止」だった（2026-07-13 kim 指示「別料金がかかるので」）。
2026-09-03、kim が「定額制の中に入っていないってことかな」と問い、**実測したら課金ゼロだった**。

支出レポート（claude.ai/analytics → Export spend report、期間 2026-09-01..09-02）の実測値:

| 対象 | 実測 |
|---|---|
| kim@orgiast.jp / Claude Code / claude-fable-5-1 | 13 req、出力 51,036 tok、**net $0.00 / gross $0.00** |
| seisaku-team@orgiast.jp / Chat / claude-fable-5 | 2 req、**$0.00** |
| 同期間に実際に課金されたもの | sonnet-5 $8.64 + opus-5 $2.77 = $11.41 |

管理画面の「当月累計支出 $11.40」の正体は **Sonnet と Opus の上限超過分**で、Fable とは無関係だった
（5時間/週間上限を超えた分が「使用クレジットをオン」により従量で継続していた）。

**$0.00 が定額内の証明になる根拠**: 公式ドキュメント（code.claude.com/docs/en/fast-mode）に
「Fast mode usage draws directly from usage credits, **even if you have remaining usage on your plan**」
とある。usage credits 課金の機能は**上限に関係なく課金される**ので、支出が $0.00 なら定額内。

## 判定を誤らせた2つの罠（次に同じ問題を見たとき用）

- **専用のレート制限バーがあることは「定額内」の証明にならない**。fast mode も credits 課金なのに
  専用のレート制限プールを持つ。私は VSCode 拡張の「Fable limit」バーを見て一度「定額内」と即断し、
  次に「credits 課金の疑い」へ揺れた。**証拠は支出レポートの金額だけ**。
- ただし**「週間制限」枠の中に Fable バーが並んでいる**のは定額内の傍証になる（プラン上限の表示場所）。
  個人の使用量画面（claude.ai の設定 > 使用量）で、Fable が「すべてのモデル」と同じ「週間制限」
  セクションに出て、使用に応じて 3%→9% と増えた。

## 再確認の手順（プラン変更・seat tier 変更時、および疑いが出たら）

1. claude.ai/analytics を開く（右上アバターで kim@orgiast.jp に切替）
2. 「How much is Claude costing?」の **Export spend report**、期間 MTD
3. CSV の `model` が fable の行の `total_net_spend_usd` を見る。0 でなければ
   `tools/fable-policy.json` の `planIncluded` を **false** に戻す（false のアカウントは従来どおり全用途禁止）
4. データは**1日遅れ**。当日分は翌日にしか出ない

## 機械側の強制（2026-09-03 改定後）

`tools/fable-policy.json` が単一の設定源で、次の3つが同じファイルを読む。
`planIncluded: false` のアカウントでは**従来どおり全用途禁止として振る舞う**（安全側の既定）。

- `tools/fable-session-guard.mjs` … メインループの Fable を transcript 末尾 256KB から検知。
  planIncluded なら警告しない（実物 58MB あるので全読み禁止）
- `tools/model-agent-guard.mjs` … Agent/Task の `model:"fable"` を PreToolUse で deny（改定後も deny）
- `tools/cost-work-loop.mjs` … 日次レポート。planIncluded なら 🚨 ではなく ℹ️

`~/.claude/fable-allow.json`（user 明示指定・60分・同一セッション限り）の免除経路は改定後も残る。

## 旧ルール時代に効いていた診断（今も有効）

**セッション固定モデルは PreToolUse では止まらない**。`/model` の選択はセッションに張り付き、
`~/.claude/settings.json` の `"model": "opus"` でも戻らない。2026-08-20 の実測では単一セッションが
7/10 から 8/18 まで Fable のまま使われ続けて 891k tok を出していた。
発生源の割り方: `~/.claude/projects/**/*.jsonl` を走査し `message.model` を
`message.usage.output_tokens` で **transcript 単位に集計**する（ファイル mtime ではなく行ごとの
`timestamp` で期間を絞る。長寿命セッションの全履歴を誤集計するため）。
**警告は数字だけでなく発生元セッションIDまで出す**。行動できない警告は放置される。

関連: [[feedback-cost-effectiveness-first]] / [[feedback-codex-for-coding]] / [[feedback-token-efficiency]]
/ [[feedback_sonnet_1h_cache_can_cost_more_than_opus]]

## ルール改定は3面ぜんぶ直さないと矛盾が残る（2026-09-05 実害）

Fable の 2026-09-03 改定は ONBOARDING §1.16 だけ直っていて、**残り2面が旧文言のまま**だった。
そのせいで「結局 Fable は使っていいのか」が判断できない状態が2日続いた。改定時は必ず3面そろえる。

1. `ONBOARDING.md` §1.16 本体 — 2026-09-03 に更新済みだった
2. `rules-extracted/token-model-cost-routing.md` — **各PCが raw main で読む Why の一次ソース**。
   ここが「全用途禁止・別課金」のまま残っていた（2026-09-05 に同期、commit b9aa4f3）
3. **claude.ai の組織インストラクション**（2026-09-05 kim が更新完了・3面そろった） — Owner が
   Organization settings → Organization and access → Organization instructions（3,000字上限、
   反映に最大1時間）で設定する。**API/CLI からは変更できない Console 専用の設定面**で、
   かつ「組織 > 個人」の優先順位なので、ここが古いと CLAUDE.md をいくら直しても上書きされる。
   反映に最大1時間かかるため、直後のセッションの system prompt には旧文言が残ることがある。

`~/.claude/rule-enforcement.json` は自動で追随する。旧 detector は
`/fable/i.test(e.message.model)` で**メインループの全応答**を違反に数えていたため
80/80=100% で block に昇格していた。detector 改定後に
`node tools/run-rule-compliance-loop.mjs` 相当（`runAndPersist`）を1回走らせると
0/0 → warn へ自動降格する。SessionStart の `rule-compliance-report.mjs` は
`~/.claude/rule-compliance.md` を cat するだけなので、**再生成しない限り古い数字が出続ける**。

## 診断: なぜ fable なのかの切り分け（2026-09-03 実測・改定後も有効）
`/session-start` で立ち上がった3セッションが **main-loop で fable、subagent は 0件**だったとき、
`grep "model fable"` は **0件**＝`/model` は誰も打っていなかった。真因は
`~/.claude/settings.json` の `"model": "claude-fable-5-1[1m]"`（既定モデルの差し替え）。
＝**`message.model` が fable かつ `/model` 実行が0件なら、セッション固定ではなく settings.json の `model` を見る。**
既定モデルを1行変えるだけで全新規セッションが fable になるので、transcript の `message.model` 集計だけでは
「なぜ fable なのか」に到達できない。`model-agent-guard.mjs`(Agent/Task) も `fable-session-guard.mjs`(警告のみ) も
この経路は止めない。

**`fable-allow.json` は疑問文にも発行される**: 当日の allow は
「Fable5.1は別課金枠なのかな。定額制の中に入っていないってことかな。」という**質問**で発行されていた。
明示指定ではないので、`cost-routing-gate.mjs` の発行条件は命令形に限定するのが正しい（**未修正**）。

## 索引の要約
- 2026-09-03 改定。定額内(実測$0)なら監督のみ可。サブエージェントは今も禁止。判定は支出レポートの金額だけ

## 補正(2026-09-10): $0 でも「プラン上限」は食う。Fable 専用の週間バケットが先に埋まる
支出 $0.00 は従量課金が無いことの証明にすぎない。利用状況 API の `limits[]` に `weekly_scoped`(scope.model=Fable)
があり、2026-09-10 実測で全体 15% に対し Fable 26%。既定モデルを Fable[1m] にしたまま監督が自分で作業すると、
この Fable 専用枠と 5 時間枠が先に枯れる。対策は [[feedback-fable-consult-lanes]]、実測は [[feedback-fable-limit-drain-2026-09-10]]。
