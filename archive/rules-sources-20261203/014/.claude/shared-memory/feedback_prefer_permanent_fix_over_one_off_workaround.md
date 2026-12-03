---
name: feedback_prefer_permanent_fix_over_one_off_workaround
description: "kim 2026-10-12 厳命: 回避策と恒久策が並ぶときは常に「長期的に user の工数が減る方」を主案にする（例: Google 広告のパスキー問題で「スマホで1回だけ回避」ではなく「Workspace 管理コンソールでパスキー許可」を選んだ）"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 6eb8991e-3451-4266-bac4-b794cfc05aa9
  modified: 2026-10-12T06:22:34.951Z
---

kim の指示（2026-10-12）: 「常に長期的に見てユーザーの工数を減らす方向をメインで進めて」。

**Why**: その場しのぎの回避策（別端末でやる、1回だけ手で通す）は、同じ壁が次回も出て user の手作業が繰り返し発生する。設定・権限・仕組みを直す恒久策は初回だけ少し手間でも、以後ゼロになる。

**How to apply**:
- 選択肢を出すときは「恒久策（設定・権限・自動化を直す）」を主案（A）にし、回避策は「今日どうしても急ぐ場合」の副案に落とす。
- 恒久策が user の管理者操作を伴うときも、手順を完全に用意して 1 回で終わるようにする（画面名・メニュー名・チェック項目名・保存位置まで）。
- 実例: Google 広告のユーザー追加はパスキー必須（2026-08-19〜）。kim@orgiast.jp の Workspace は「管理者がログインでのパスキーの使用を有効にしていません」で PC のパスキー作成が失敗。回避策（Galaxy 上で招待）ではなく、管理コンソール「セキュリティ → 認証 → パスワードレス」の許可を採用。
- 関連: [[feedback_minimize_user_work_absolute]] [[feedback_handoff_regret_root_cause_every_time]]
