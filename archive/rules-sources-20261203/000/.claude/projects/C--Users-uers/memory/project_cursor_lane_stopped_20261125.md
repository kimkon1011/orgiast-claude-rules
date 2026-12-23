---
name: project-cursor-lane-stopped-20261125
description: "2026-11-25 kim 指示で Cursor（cursor-agent・Cloud Agent）への委譲を停止。PR #2735 で既定 OFF 化"
metadata:
  node_type: memory
  type: project
  originSessionId: 8596f1fe-9676-471b-9685-2e78f09d5e0d
  modified: 2026-11-26T19:58:00.140Z
---

2026-11-25 kim が Cursor（Cursor Agent・Cursor Cloud Agent）の利用停止を指示した。Cursor の使用量が追加料金に加算されるため。

- PR #2735（chore/disable-cursor-lane）で cursor-agent を codex-do の既定候補から外した。`CODEX_DO_ENABLE_CURSOR_AGENT=1` を明示したときだけ旧経路に入る。setup・定期タスク・修復・ONBOARDING §2.8.7 からも外した。11/25 16:00 時点では OPEN（マージ待ち）。
- kim-PC では、PR #2735 より前から cursor-agent が lanes-disabled.json で無効になっている。
- PR #2735 のマージ前は、codex-do を `CODEX_DO_SKIP_CURSOR_AGENT=1` で起動する。

- **11/27 04:4x 再発**: PR #2735 は test 1件失敗で OPEN のまま。kim-PC の lanes-disabled.json の cursor-agent は「failure_rate」の一時停止で 11/26 11:09 JST に期限切れ → codex-do が cursor-default で起動（監督が約10分で停止）。無人では lanes-disabled.json は sensitive file で編集不可。ki-20261126195540-19e2。#2735 の失敗テスト修正を Codex 復帰後に。

**Why:** Cursor の利用はグロボの追加料金に加算される（kim 指示）。
**How to apply:** 実装は Codex に回す。Codex が使えないときは lane-health の次の安いレーン、または各PCの Claude Code に回す。Cursor を委譲先や修復対象として提案しない。
