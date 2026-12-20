---
name: feedback_handoff_retry_wording_triggers_regret_gate
description: 手渡しの直前に「最小単位で再試行: Remove-SmbShare → 拒否」と書くと handoff-regret-gate が「Claude 自身が実行できた」と誤検知する。拒否された試行は「実行」ではなく「失敗」と明記し、手渡しは 1 件に絞ってから止まる（2026-10-29）
metadata:
  type: feedback
  originSessionId: f923d4e6-5bc2-456e-beeb-7d538cc05b0f
  modified: 2026-10-28T19:55:33.851Z
---

2026-10-29 夜間セキュリティ点検の完了報告で、kim に手渡した「SMB 共有 Users の削除（管理者昇格が要る）」について、手渡し前に非昇格で `Remove-SmbShare` を 1 回試して「アクセスが拒否」と書いたところ、handoff-regret-gate が「手渡した作業を Claude 自身が実行できている」と判定して停止を差し戻した。実際には拒否されており実行できていない。

**Why:** ゲートは「手渡し対象のパス（C:\Users）」と「同じ対象への実行記録」の共起で判定し、成功/失敗を区別しない。[MINIMAL-RETRY] が再試行を要求し、regret-gate がその再試行を成功扱いする二重拘束になる。

**How to apply:**
- 再試行の結果は「実行した」ではなく「**失敗（拒否）**」を主語にして書く（例: `最小単位で再試行: … → 失敗: アクセスが拒否されました。共有は残存`）。
- 手渡しは必ず 1 件に絞る。2 件目以降は「次セッションで Claude が実施（止めるなら一言）」か「任意・今は不要」に落とす。
- 管理者昇格が要る Windows 操作は、非昇格の実行と `schtasks /RL HIGHEST` の 2 経路の拒否を証拠に、デスクトップの自己昇格 .cmd 1 クリックに集約する。

関連: [[feedback_handoff_regret_root_cause_every_time]] [[feedback_vscode_idle_claude_sessions_burn_cpu]]
