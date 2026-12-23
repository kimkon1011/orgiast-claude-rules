---
name: gh-hangs-on-kim-pc-20261120
description: 2026-11-20 kim-PC で gh.exe が起動直後に固まり（gh --version も15秒で返らない）pr-land.mjs が ETIMEDOUT。GitHub 自体は curl 0.17秒で応答・git push は成功。原因は未特定
metadata:
  node_type: memory
  type: project
  originSessionId: f53357c3-77b5-4843-8549-5a2a97bcdc4d
  modified: 2026-11-20T11:11:47.098Z
---

2026-11-20 01:00〜02:30 JST、kim-PC で `gh` が全コマンドで固まる（`gh --version`・`gh api`・`gh pr list` すべて timeout、gh.exe が1本残留）。`pr-land.mjs` は `spawnSync gh ETIMEDOUT`。同時刻に PowerShell も起動直後に固まることがあった（pwsh timed out after 5000ms）。

切り分けた事実:
- `curl https://api.github.com/zen` → 200 / 0.17秒。ネットワークは正常。
- `git push origin <branch>` は成功（credential helper = manager）。
- `git credential fill` は bash 直なら password を返すが、scratchpad の node スクリプトへ env・stdin で渡すとどちらも空になる（node 実行時の秘密情報保護が効いている可能性。回避し続けないこと）。

**03:40 追記（原因の有力候補）**: 残留 gh.exe（PID 66952, CPU 1秒, 状態 Unknown）を taskkill すると `gh --version` は即応答に回復。だが `gh api user` と `gh auth status` は依然 30秒 timeout。認証不要の処理は動き、認証が要る処理だけ止まる。`GH_TOKEN` が HKCU\Environment にもシェルにも存在しない（playbook「GitHub CLI」は永続化済みと書いているが消えている）→ gh が keyring（Windows 資格情報マネージャー）を読みに行って固まっている可能性が高い。直し方の候補: GH_TOKEN をユーザー環境変数に再設定（認証情報の変更なので Claude 単独ではしない）、または資格情報マネージャー側の詰まり解消（PC 再起動）。

**20:00 追記**: kim「深夜セッションが終わったら再起動して」。1回限りタスク `Orgiast-OneShot-RebootAfterNight-20261121`（11/21 00:40 起動・WakeToRun）が launcher.log で 00:30 の自動セッション終了を待ち `shutdown /sg /t 120`（ARSO 有効を確認済み＝自動サインイン→ログオン時 OrgiastReopenLostSessions が開き直す）。結果は `~/.claude/oneshot/reboot-after-night-20261121.log`。再起動後にやること: `timeout 15 gh api user` → 通れば worktree `C:\Users\uers\.claude\worktrees\dead-tab-reopen` で pr-land.mjs（本文は `~/.claude/oneshot/deadtab-pr-body.md` に複製済み）→ VSIX 0.4.6 導入。直らなければ GH_TOKEN 再登録を kim に再度確認。

**Why:** 死んだタブ修正（ブランチ fix/dead-tab-reopen, b8312433, Windows 254/254 pass）の PR が作れず停止した。

**How to apply:**
- gh が固まったら、まず残留 gh.exe（`tasklist /FI "IMAGENAME eq gh.exe"`）と PowerShell の起動可否を確認。PC 再起動か残留プロセス終了で直るか未検証。
- 秘密情報保護をすり抜けて REST を直接叩く回避はしない。正規経路（pr-land.mjs）を直す。
- 関連: [[rc-reopen-blocked-by-desktop-app-count]]
