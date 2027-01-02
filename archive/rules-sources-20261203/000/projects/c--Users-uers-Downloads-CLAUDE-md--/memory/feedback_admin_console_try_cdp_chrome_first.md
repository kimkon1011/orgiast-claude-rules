---
name: feedback-admin-console-try-cdp-chrome-first
description: "管理画面（Tailscale 等）の確認・承認を kim に頼む前に、専用 Chrome(9333, chatgpt-kim-chrome)＋DevTools 直結で Claude が開いて操作する。UAC も1回にまとめる"
metadata:
  node_type: memory
  type: feedback
  originSessionId: e7b8487f-9f83-4e61-961c-295a04441544
  modified: 2026-11-15T07:51:47.971Z
---

2026-11-08 Muse VM→claude-pc の SSH 設定で、Tailscale 管理画面の承認確認・デスクトップのファイル4個・返信文コピペを次々 kim に渡し「手間をかけさせすぎ、全部そちらでやって」と叱責された。

**Why:** API キーが無い管理画面でも、専用 Chrome（`--user-data-dir=~/.claude/browser-profiles/chatgpt-kim-chrome --remote-debugging-port=9333`）を開けば Claude が DevTools 直結で読める・押せる。kim に残るのはパスワード入力（初回ログイン）だけ。管理者権限（UAC）が要る処理は、全工程を1つのスクリプトにまとめて「はい」1回にする（今回は4回に分けてしまった）。

**How to apply:**
- Web 管理画面の確認・承認を頼む前に、専用 Chrome で開く → 未ログインのときだけ「開いている Chrome でパスワードを入れて」と1操作だけ頼み、ログイン待ちを背景で回して続きは Claude が行う。
- UAC が要る作業は、導入・設定・安全設定・鍵登録・読み戻しを最初から1本にまとめる。失敗しやすい工程（Windows の機能追加）は代わりの経路（winget の MSI）も同じスクリプトに入れておく。
- 相手 AI（Muse 等）との伝言は、kim が貼る回数が最小になるよう、こちらで直せることを全部直してから1通にまとめる。

- 2026-11-15 実測: Codex（codex-do の WSL 実行）からは 127.0.0.1:9333 に ECONNREFUSED で届かない。専用 Chrome の操作は Windows の node（playwright-core connectOverCDP、nightly-repo の node_modules）で監督が直接実行する。Tailscale 管理画面は console.tailscale.com にリダイレクトされ、tailnet 名 orgiast.jp が表示される。

関連: [[reference-chatgpt-browser-profile-for-dots]] [[feedback-minimize-user-work-absolute]]
