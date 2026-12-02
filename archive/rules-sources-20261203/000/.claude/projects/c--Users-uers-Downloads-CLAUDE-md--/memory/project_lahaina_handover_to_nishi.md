---
name: project-lahaina-handover-to-nishi
description: ラハイナ(犬と泊まる宿の事業譲渡・再生案件)を nishi@orgiast.jp の Claude Code へ引継ぎ＋作業用番号で fleet-mail 宛先指定（2026-10-07 kim 依頼・夜間実行）
metadata:
  node_type: memory
  type: project
  originSessionId: 98206450-4af0-4ede-947d-13b4a158cb8a
  modified: 2026-10-08T14:20:15.852Z
---

kim 2026-10-07 依頼: ラハイナ関連を全部 nishi@orgiast.jp の Claude Code へ引継ぐ。Claude Code 同士は Chrome リモートデスクトップ名（作業用019 等）で宛先指定して直接やり取りさせる。夜間（リミットリセット後）に実行。

- 指示書の正本: `~/.claude/handoff-lahaina/NIGHT-PLAN.md`（A 引継ぎパッケージ / B PC名簿＋fleet-mail `--to 作業用0xx` / C 作業用019 へ note 送信）。kim 向け Drive 版 Doc ID `1NLt8Wh33H7S9uS4j0OkQ9YMyzWEIqp0VZ6HQvLfiucM`。
- 実行経路は next-session.md 残TODO → OrgiastAutoSession 0:30。**10-07 登録分は 10-08 0:30 前に他セッションの next-session.md 書き直しで消え、archive にも残らず未実行**（manifest で確認）。10-08 に再登録。
- 作業用019 = nishi@ ログイン（[[feedback_fleet_pc_login_per_assigned_account]]）と nishi-PC = DESKTOP-04U31RG（git seisaku-team@）の同一性は未確定。
- kim-PC の OrgiastFleetMail タスクは Disabled と報告あり（返信受信不可）。

**Why:** 残TODO は他セッションの close で黙って落ちる。**How to apply:** 翌朝 `auto-session/runs/<日付>-manifest.json` の selectedTodos にラハイナ A/B/C があるかで実行有無を判定する。関連: [[project-fleet-mail-cross-pc-messaging]] [[project-kobaibu-handover-to-nishi]]
