---
name: feedback-external-state-evidence-expires-across-sessions
description: 外部システムの照会結果は日をまたいだ時点で証拠として無効。断定する前に必ず再照会する
metadata:
  node_type: memory
  type: feedback
  originSessionId: a8106b73-bea0-4e95-818c-246ea6f46ca0
  modified: 2026-10-02T10:52:34.811Z
---

外部システム（GitHub / Vercel / Google / X API 等）の状態を根拠に何かを断定するときは、**その照会が同一セッション・同一日のものか**を先に確認する。日付をまたいでいたら、書く前に必ず再照会する。過去の tool 結果は「その時点のスナップショット」であって現在の証拠ではない。

特に危険なのは、**相手の報告を「事実誤り」と否定する側に回るとき**。否定は強い主張なので、根拠の鮮度が落ちていると被害が大きい。

**Why:** 2026-09-14 に `kimkon1011/makimono-sns-poster` を調査し「Secrets 0件・cron が5回連続 401 failure」と実測した。2026-10-02 のセッション再開時、この18日前の結果を再照会せずに西さんへの返信に使い、「cron は存在しないという西さんの報告は事実誤り」「X API のキーを再発行してください」と断定した。実際は 9/16 06:10 UTC に Secrets 4本が登録されて解決済みで、直近14回すべて success だった。西さんが「鍵を再発行しないでください、本番が止まります」と止めたので事故にならなかった。こちらの指示どおり再発行していれば、稼働中の自動投稿が停止していた。

**How to apply:**
- 応答に外部システムの状態を書く前に、その照会コマンドを**今このターンで**実行したか自問する。していなければ実行する。
- セッション再開（`/session-start`、`--resume`、日付変更の system-reminder）の直後は、前セッションの調査結果を結論の根拠に使わない。再実行コストは数秒で、誤りのコストは本番停止。
- 相手（人・他AI）の報告と自分の記録が食い違ったら、**自分の記録のほうを疑って再照会する**。相手はたいてい現在を見ている。
- 「○○は存在しない」「○○は失敗している」と書くときは、照会した日時を併記する（例: `gh secret list → 0件（2026-09-14 実測）`）。日時を書けないなら断定しない。

関連: [[feedback-prove-necessity-before-asking-user]] / [[feedback-handoff-regret-root-cause-every-time]] / [[feedback-credentials-never-reask-universal]]
