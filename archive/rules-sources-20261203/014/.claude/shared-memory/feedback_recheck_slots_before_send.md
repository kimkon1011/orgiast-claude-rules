---
name: feedback-recheck-slots-before-send
description: 承認済みメールの候補日時は送信直前にカレンダーで再確認し、埋まっていれば送らず差し替え版で再承認
metadata:
  node_type: memory
  type: feedback
  originSessionId: 2f274672-f419-4507-9021-41d37ab259f7
  modified: 2026-11-12T05:59:47.844Z
---

日程候補入りの社外メールは、kim の「送って」が数日後に来ることがある。送信直前に kim カレンダーの空きを再取得し、承認版の枠が埋まっていたら送信せず、空き枠に差し替えた全文で再承認を取る。

**Why:** 2026-11-12 JACE 尼子さん宛。11/9 承認待ちの候補4枠のうち3枠が 11/12 時点で埋まっていた。そのまま送ると先方が選んだ枠に出られない。
**How to apply:** 送信前チェック（send-context-check）の前に suggest_time で再確認する。まだ社外に出していない候補の差し替えは、send-context-check の --intended-change に入れない（社外向けの変更扱いになり不合格になる）。[[feedback-show-sent-content-in-chat]]
