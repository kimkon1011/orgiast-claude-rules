---
name: reference-claude-pc-ssh-for-muse
description: "claude-pc（DESKTOP-2D0R4LI, Tailscale 100.73.174.121）に SSH サーバーがあり、Muse の VM（tailnet 上の muse, 100.104.41.99）が uers に鍵認証でログインして PC の claude を動かせる（2026-11-09 開通）"
metadata:
  node_type: memory
  type: reference
  originSessionId: e7b8487f-9f83-4e61-961c-295a04441544
  modified: 2026-11-09T09:50:20.242Z
---

- 2026-11-09 18:47 開通。Muse（ブラウザで使う外部 AI エージェント）の VM が `ssh uers@100.73.174.121` で鍵（ED25519、コメント hatch）認証ログインできることを sshd ログで確認。PC の Claude Code は `C:\Users\uers\.local\bin\claude.exe`。
- SSH サーバーは winget の Microsoft.OpenSSH.Preview（自動起動）。パスワード認証は停止。鍵は `C:\ProgramData\ssh\administrators_authorized_keys` にあり、ログインは管理者として扱われる。
- 未対応で残っているもの: `KbdInteractiveAuthentication no` と、公式版のファイアウォール規則（RemoteAddress=Any）を Tailscale 限定にする設定。スクリプトは `C:\Users\uers\.claude\logs\muse-sshd-harden.ps1`。Muse は管理者で SSH できるので、Muse にこのスクリプトを実行させれば UAC 無しで済む。
- Muse との間に API は無く、ブラウザ経由で kim がやり取りを中継する。
- 手順の実測は `~/.claude/playbooks/tailscale.md`。

関連: [[feedback-admin-console-try-cdp-chrome-first]] [[reference-tailscale-funnel-setup]]
