---
name: feedback-curama-use-chrome
description: user-PC のブラウザ自動操作は Edge でなく Chrome。くらしのマーケット用10本は chrome-profile-curama に統一済み（2026-11-05 kim）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 8f28d26a-8be6-4fd0-b7c7-ea228ad3cc3a
  modified: 2026-11-05T08:22:58.672Z
---

ブラウザを開く自動操作は Chrome で行う（kim 2026-11-05「CHROMEでぜんぶひらくようにして」）。くらしのマーケット用の browser-tools/curama-*.mjs 10本は Chrome 実行ファイル＋ browser-tools/chrome-profile-curama に統一済みで、旧 Edge 版は .bak-20261105。

**Why:** kim は Edge の画面を見ておらず、2日間「人間確認」待ちが止まっていた。Chrome で開き直したら 17:19 に人の確認なしで LOGGED_IN できた。

**How to apply:** 新しい Playwright スクリプトも channel:'msedge' を使わず Chrome を指定する。ログイン情報は 11/3 の起動経路（子プロセスの環境変数）で渡す。関連: [[reference-curama-account-saiyo]]

## 索引の要約
- Edge 禁止。curama 10本は chrome-profile-curama に統一（2026-11-05 kim）
