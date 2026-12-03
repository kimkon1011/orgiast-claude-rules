---
name: project-tldv-followup-dispatch
description: tl;dv 打合せ後フォロー自動ディスパッチ（OrgiastTldvFollowupDispatch）の稼働状態と落とし穴（2026-11-26）
metadata:
  node_type: memory
  type: project
  originSessionId: 885087b0-e171-4da6-b911-5cab7b463242
  modified: 2026-11-26T06:09:45.598Z
---

tools/tldv-followup-dispatch.mjs（PR #2804、2026-11-26 マージ）が kim-PC で15分ごとに動く。学会→作業用018、ブース→014、制作自動化→011、その他→008。
- 各PCの受け入れ承諾（~/.claude/meeting-prep/receivers.json か fleet-mail の meeting-prep-receiver 報告）が未登録のため、全件が kim-PC での代行（local fallback）になる。
- 初回実行は直近72時間の過去分まで拾い、送信待ち台帳に過去会議の下書きを入れた → 4件を status=保留 にした（tldv:6b068f24…, 6b066dda…, 6b0520b7…）。
- 案件一覧に無い取引先は「要確認」で held になる。config/tldv-followup-routing.json の clientKindHints に1行足すと自動で振り分けられる。
**Why:** 次に誤分類・重複下書きの相談が来たときに、原因を最短で特定するため。
**How to apply:** 状態は ~/.claude/state/tldv-followup-dispatch.json、報告は gb-reports/latest-tldv-followup.md を見る。
