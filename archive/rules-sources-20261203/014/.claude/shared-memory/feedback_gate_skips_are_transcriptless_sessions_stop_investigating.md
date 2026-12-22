---
name: feedback_gate_skips_are_transcriptless_sessions_stop_investigating
description: ルール遵守レポートの「gate判定スキップN件」は transcript が生成されないセッションが原因で、こちらからは直せない。同じ調査を3回繰り返したので打ち切る
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 6e2827f5-70df-479b-af47-1864a4ce1f84
  modified: 2026-09-05T12:56:41.674Z
---

**「gate判定スキップ N件」を見て原因調査を始めるな。答えは出ている。**

SessionStart で毎回注入されるルール遵守レポートに
`gate判定スキップ: 158件` のような行が出る。これは**ゲートの故障ではない**。
判定対象の transcript が**ディスクに存在しないセッション**で出ている。

## 3回調べて分かったこと（2026-09-05 時点の最終結論）

| 仮説 | 検証結果 |
|---|---|
| 抽出器のバグ | **一部は本当だった**（→ [[feedback_guard_text_extraction_was_blind_in_three_copies]] で修正済み）。だがスキップ率は 32.5% → 29.6% までしか下がらなかった |
| `purge-hidden-sessions.py` が消している | **違う**。purge ログ・`closed-sessions.json`・`hidden-sessions-ledger.json` のどれにも該当IDが無い。purge には「直近10分以内の jsonl は触らない」保護もある |
| サブエージェントのセッション | **ほぼ違う**。16件中 親transcript内に出現したのは2件だけ、**14件は孤児** |
| パスの大文字小文字（`C--` vs `c--`） | **違う**。Windows は case-insensitive で解決する |

**実体**: セッションは確かに走っている（`~/.claude/current-sessions/<id>.json` に
実在の cwd と時刻があり、`projects/<proj>/<id>/tool-results/` の sidecar ディレクトリも作られる）。
にもかかわらず **`<id>.jsonl` がどこにも生成されない**。
`_deleted-backup` にも無い。頻度は約8件/日。

**Claude Code 側の transcript 永続化の挙動であり、こちらのフックからは直せない。**
読む本文が存在しない以上、スキップは**正しい振る舞い**（判定できないものを判定しない）。

## 数え方の注意（誤読しやすい）

- 台帳 `~/.claude/handoff-gate-skips.jsonl` の件数を「実害」と読むのは誤り。
  **実際の Stop 地点を復元して測る**こと（= 機械生成でない人間の user 発言の直前にある、
  text を持つ最後の非 sidechain assistant 本文）
- 修正後のスキップは全件 `reasonCode: "unreadable"`。
  `no-path` や `no-assistant-text` が増えたら**それは別の問題**なので、その時だけ調べる

**Why:** 前セッション・2026-09-03 の私・2026-09-05 の私で**同じ調査を3回**やった。
レポートの `🚨 ...（強制が効いていない可能性）` という文言が毎回調査を誘発している。
**調査そのものが user の時間を食う無駄**になっていた。

**How to apply:**
- レポートの「gate判定スキップ」行は**無視してよい**。`reasonCode` が `unreadable` である限り既知
- 調べる価値があるのは `reasonCode` が `unreadable` **以外**に変わった時だけ
- 確認コマンド:
  `node -e "const fs=require('fs');const r=fs.readFileSync(process.env.USERPROFILE+'/.claude/handoff-gate-skips.jsonl','utf8').trim().split(/\r?\n/).map(JSON.parse);const c={};r.slice(-50).forEach(x=>c[x.reasonCode||'(none)']=(c[x.reasonCode||'(none)']||0)+1);console.log(c)"`

関連: [[feedback_guard_text_extraction_was_blind_in_three_copies]]
/ [[feedback_stop_hook_active_makes_the_gate_a_one_shot]]
/ [[feedback_never_present_a_guess_as_a_conclusion]]

## 索引の要約
- 「gate判定スキップN件」は transcript が生成されないセッションが原因で直せない。3回調べた。reasonCode が unreadable 以外に変わった時だけ調べる。
