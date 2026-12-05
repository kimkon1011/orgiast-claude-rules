---
name: feedback-ime-double-commit-reboot
description: kim-PC で日本語入力の確定が全アプリで二重になる症状は、常駐ソフトではなく TSF(ctfmon) の固着。再起動で直る
metadata:
  node_type: memory
  type: feedback
  originSessionId: ddc958c6-216d-4187-af15-e977b55b5cdd
  modified: 2026-11-05T06:41:50.717Z
---

kim-PC（Win11 Insider 26300）で「確定した文がもう一度入る」二重入力が全アプリ・両IME（Google日本語入力／Microsoft IME）で発生（2026-10-26、8日連続稼働後）。

切り分け実測: Codex computer-use / Charu3 / TabTip / WSLg(msrdc) / TextInputHost 再起動 / Phone Link / Voicemod / G HUB を止めても再現。ctfmon と remoting_host は Access denied で止められず。11/4 再起動後は全常駐が復帰した状態で直っていた → 原因は ctfmon(TSF) の固着。合成入力（keybd_event）では二重は再現しない。

**Why:** 常駐ソフトを1つずつ止める切り分けで kim に5往復させた。
**How to apply:** 同じ症状が来たら、常駐の切り分けはせず、最初に「再起動OKか」だけ聞いて `shutdown /r /t 60` を実行する。[[feedback_minimize_user_work_absolute]]
