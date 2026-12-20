---
name: feedback-human-login-never-autoclose
description: 人にログインさせるブラウザ自動化は、ツール側で閉じない・正規Chrome・閉じた後にCookieで成否判定。ログインは1回で済ませる
metadata:
  node_type: memory
  type: feedback
  originSessionId: e92f7cf6-122e-4b6d-b6e8-d43ce096956a
  modified: 2026-10-10T13:33:02.795Z
---

人（kim）にログインさせるブラウザ（Playwright persistent context の headless:false）は、**ツール側から絶対に閉じない**。人が × で閉じるまで待ち、閉じた後に headless で開き直して必須 Cookie（Facebook: c_user/xs、Google: SID）で成否を判定し、OK/ERROR をその場で表示する。ブラウザは **正規版 Google Chrome を優先**（Playwright 同梱 Chromium は playwright-core と revision がずれると遷移で落ちる）。共通部品 `tools/lib/human-login.mjs` の `runHumanLogin` を使い、`tools/human-login-guard.test.mjs` が未使用を CI で落とす。

**Why:** 2026-10-10 messenger-watch の --login が 2段階認証の途中 URL を「ログイン済み」と誤判定して自分で閉じ、さらに同梱 Chromium が落ち、kim はログインを3回やらされた（「こちらでは閉じていないのに勝手に閉じる」）。gpage-fetch も同型だった。

**How to apply:** ログインを人に頼む前に、Claude 側で起動→ログイン画面表示→（閉じずに待つ）までを実機で確認する。手渡しは「1回で済む」ことを確証してから。関連: [[feedback-handoff-regret-root-cause-every-time]] [[feedback-minimize-user-work-absolute]]
