---
name: project-handoff-audit-system
description: user への手渡しを安い LLM が応答確定前に監査する仕組み（handoff-audit）。同期段=Stop hook 第2段、夜間段=ノウハウ蓄積。2026-09-12 main にマージ・稼働開始
metadata: 
  node_type: memory
  type: project
  originSessionId: 4ef624d7-ef62-40b2-ab72-faab073aab0b
  modified: 2026-09-12T17:32:24.820Z
---

# handoff-audit — 手渡しの中身を安い LLM が監査する層

2026-09-10〜12。kim 要求「user に依頼する時、別のサブエージェントが本当に自分でできないか監査し、『実は自分でできた』ノウハウを貯める」。kim の追加質問「夜間だけだとセッション中のミスジャッジは防げるのか」→ 防げないので**同期段が本体**という設計にした。

## 構成（すべて origin/main にマージ済み）

| 層 | 実体 | 役割 |
|---|---|---|
| regex 第1段 | `external-state-claim-gate.mjs` ほか既存ゲート群 | 形式違反を LLM なしで block |
| LLM 第2段 | `handoff-audit-gate.mjs` | regex が通した応答の**中身**を Groq→OpenRouter→DeepSeek で監査。20秒で fail-open |
| 夜間段 | `handoff-audit-nightly.mjs` | 前日 ledger を再判定し `handoff-audit-knowledge.json` に経路を蓄積、`next-session.md` に起票。kim への DM は出さない |
| 判定基準 | `handoff-audit-rules.md` | kim の11ルール（手作業は最上位コスト／Claude 側ログは証拠にならない／内部宛はチャット表示／ヘッジ付き否定は断定扱い 等） |

- **regex が既に block した応答では LLM を呼ばない**（`regexBlocked` フラグ）。無駄トークン防止のための設計であり、E2E で HANDOFF-AUDIT が出ないのは正常。
- 実測: 実害文（TETSUKO GA4 の誤判定）を `evaluateAudit(..., regexBlocked:false)` で **3.9 秒 block**、指摘内容は「DWD SA で analyticsadmin API を直接照会せよ／取れなければ未確認と書け」で正しい。
- Stop hook の timeout は 10 → 30 秒に変更済み（LLM 呼び出しが入るため）。

## この PC 固有の注意

- Stop hook に登録される runner のパスは `register-hooks.mjs` の既定で `~/orgiast-claude-rules`。**そのクローンは他セッションの作業ブランチにいることがあり、監査ファイルを持たない**。2026-09-12 に settings.json の Stop 登録を `~/orgiast-main` 側の runner へ手で向け直した（バックアップ `settings.json.bak-audit-*`）。
- 他セッションが `register-hooks.mjs` を既定で実行するとパスが戻る可能性がある。監査が効いているかは `grep -c handoff-audit <登録先>/tools/stop-gate-runner.mjs` で確認する。

## 関連
[[feedback-absence-in-claude-logs-is-not-absence]] [[feedback-internal-messages-in-chat-not-gmail-draft]] [[feedback-orgiast-main-branches-get-reset-push-immediately]] [[feedback-register-hooks-needs-orgiast-repo]]
