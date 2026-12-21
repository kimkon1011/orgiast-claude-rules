---
status: PROMOTE
name: feedback-absence-in-claude-logs-is-not-absence
description: 外部システム(Google/Vercel/GitHub等のアカウント内の状態)について「Claude の履歴・memory に無い」を根拠に「存在しない(可能性が高い)」と答えるのは禁止。対象システムを直接照会した結果だけが証拠。照会できないなら「未確認」と書き、検証を user に投げない。2026-09-10 管理者 厳命
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4ef624d7-ef62-40b2-ab72-faab073aab0b
  modified: 2026-09-10T12:07:56.114Z
  count: 3
---

# Claude 側ログの不在は、外部システムの不在の証拠ではない（絶対ルール / 2026-09-10 管理者 厳命）

**事例**: TETSUKO（東邦鋼業）の GA4 / Search Console が 管理者@orgiast.jp にあるか、という確認依頼。過去 transcript と memory を Grep して「TETSUKO 紐づきゼロ」→「存在しない可能性が高い」と暫定回答し、確定は 管理者 に「analytics.google.com を開いて見てください」と投げた。実際は Search Console が 管理者 配下に存在し（クリック 1,603）、管理者 がスクショで示して発覚。管理者「推測で伝えて検証をuserの作業に頼っている。今後は二度と起こらないように。汎用的に再発防止を」。

**Why:**
- transcript / memory に記録されるのは **Claude が行った操作だけ**。人が Web UI で作ったもの、他アカウント経由で作ったもの、Claude 導入前に作ったものは一切残らない。したがって「ログに無い」は外部状態について **何も語らない**。
- 「可能性が高い」というヘッジは免罪符にならない。推測を伝えた瞬間、user は自分で確かめる作業を背負う（＝最上位コストの発生 [[feedback-minimize-user-work-absolute]]）。誤っていれば user が反証まで担う。
- 既存の negative-claim-gate は「API/CLI/SDK が無い」型の製品不在断定だけを見ており、かつ「可能性」等のヘッジ語があると素通りしていた。汎用ギャップ。

**How to apply:**
1. 外部システムの状態（プロパティ・アカウント・権限・設定値・レコード・ファイル・DNS・env 等）の有無を答えるときの証拠は、**そのシステムを直接照会した tool_use の結果のみ**（vendor の MCP / API URL / 公式 CLI: gcloud・vercel・gh・supabase 等）。`~/.claude/projects` や memory の Grep/Read は証拠として数えない。
2. 直接照会できていないなら、確率表現を一切使わず **「未確認」** と書く。「無い可能性が高い」「痕跡がない」「履歴に無い」を回答に書かない。
3. 未確認のまま user に「開いて有るか無いか教えて」と投げるのは禁止。順に: ①vendor MCP ②DWD SA で API ③（分類器で止まるなら）通常モードで自分が再実行する段取り ④それでも無理なら「未確認」と明記し、**user の作業なしで進められる代替案**（例: 相手側の自己検証、新規作成で失うものが無い理由）を先に出す。
4. 例外は本当に user の同意・ログイン・支払い・物理が要る場合のみで、その場合も [手渡し判定] に「Claude 側ログは証拠にならない」ことを前提に、直接照会を試した記録を書く。
5. 機械強制: `orgiast-main/tools/external-state-claim-gate.mjs`（Stop hook, stop-gate-runner 配下）が、ヘッジ付きを含む外部状態の否定断定を検出し、transcript に対象 vendor への直接照会 tool_use が無ければ block する。

関連: [[feedback-prove-necessity-before-asking-user]] [[feedback-max-automation-minimum-handoff]] [[feedback-execute-verify-before-done]] [[project-tetsuko-unified]]
