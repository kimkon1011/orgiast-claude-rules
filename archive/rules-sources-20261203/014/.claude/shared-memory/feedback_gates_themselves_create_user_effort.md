---
name: feedback_gates_themselves_create_user_effort
description: Stop hook の番人を増やすと user の手間が増える（再Stop 65%・誤爆 91% を実測）。gate は1ランナーに合流し、追加前に fixture で誤爆率を測る
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4de9f108-f5be-48c7-b099-b09aa04d2b27
  modified: 2026-09-06T15:44:09.577Z
---

2026-09-06 実測（kim-PC・7日）: Stop 304回中 198回が「gate block → 書き直し」の再Stop。handoff-quality-gate の block 78件中 71件は user への依頼が無い完了報告の誤爆（`/user.*操作/s` が「user の操作は0回」に一致）。user は同じ応答を2〜4回読まされていた。

**Why:** 「手間を減らす番人」を9本別プロセスで積み上げた結果、番人自身が最大の手間源になった。gate は個別には正しくても、直列で別々に block すると書き直しが掛け算になる。

**How to apply:**
- Stop gate は `tools/stop-gate-runner.mjs`（PR #292）に関数として足す。新しい Stop hook を別プロセスで追加しない。
- gate を足す/変える前に、実台帳（`handoff-ledger.jsonl` 等）の block 済み応答を fixture にして誤爆率を測る。導入2日後に台帳の block を1件ずつ読む（[[feedback_verify_gate_precision_after_two_days]]）。
- 効果は `tools/user-effort-kpi.mjs`（PR #293）の `rewrite_stops` で見る。ベースライン 208/7日、目標 ≤66。
- orgiast-claude-rules は **PUBLIC** リポ。実会話の抜粋（台帳の excerpt）を fixture としてコミットしない。ローカル fixture ＋環境変数で skip 可能なテストにする。
- auto mode classifier は「gate の打ち止め」「自動マージ」「マージを頼まないルール」のコミットを止めることがある。迂回せず、ファイルを残して kim に委ねる（[[feedback_auto_mode_blocks_external_exfil_post]]）。
