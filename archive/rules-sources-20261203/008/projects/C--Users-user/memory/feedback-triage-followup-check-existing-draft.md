---
name: feedback-triage-followup-check-existing-draft
description: event-shop triage の「追客候補」は下書きの有無を見ない。作る前に gmail-search で in:drafts を確認（2026-11-20 BearMedi）
metadata:
  node_type: memory
  type: feedback
  originSessionId: fcf30ddb-b44b-4e3c-8d54-48946af6ec7d
  modified: 2026-11-24T07:17:26.731Z
  count: 3
  status: PROMOTED
---

2026-11-24 昇格済み: PR #2630（095156c7）で event-shop-inquiry-triage.mjs が下書きと kim-inbox の ask を照会し、「追客下書き済み・kim 承認待ち（下書き/inbox id）」を表示する。11/24 16:09 の実出力で BearMedi・インポートロッサに表示されることを確認。


event-shop-inquiry-triage.mjs の「顧客待ち・追客候補」は送信済みメールだけで判定し、seisaku-team@ に追客下書きが既にあっても候補に出し続ける。Gmail MCP の get_thread は下書きを省く（messageCount だけ1つ多い）ので、そこでも気付きにくい。

**Why:** 2026-11-20 無人セッションで BearMedi 追客下書きを目的に選んだが、11/19 に作成済み（下書き 1a1f49128718f03a、kim-inbox ki-20261119171119-1f45 で承認待ち）だった。

**How to apply:** 追客下書きを作る前に `node ~/.claude/nightly-repo/tools/gmail-search.mjs --user seisaku-team@orgiast.jp --query "in:drafts to:<宛先>"` と kim-inbox の Grep（会社名）を見る。あれば作らず承認待ちのまま次へ。2026-11-23 再発: 確認しないまま 11/21 に2通目（別スレッド 1a1fa978f6536c1c）が作られ、下書きが2通に重複していた。kim-inbox ki-20261122181900-7af1 で、どちらを送るかを聞いている。[[feedback-check-sent-before-send-parallel-sessions]]


2026-11-23 再発: 無人起動が BearMedi・インポートロッサの追客を選んだが、両社とも追客下書き2通ずつ（BearMedi 1a1f49128718f03a/1a1fa978f6536c1c、IMP 1a1fac96537e42f4/1a1fa6977b39f349）と kim-inbox ask（ki-20261119171119-1f45, ki-20261122181900-7af1, ki-20261120210939-a22a）が既にあった。**How to apply:** 追客を目的候補にする前に kim-inbox --list を社名で grep し、open ask があれば候補から外す。triage 側の併記は next-session 【夜間】6 で対応予定。

## 索引の要約
- 作る前に in:drafts と kim-inbox を見る（2026-11-20 BearMedi）
