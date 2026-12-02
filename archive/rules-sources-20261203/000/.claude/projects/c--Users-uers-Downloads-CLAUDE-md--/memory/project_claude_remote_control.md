---
name: project-claude-remote-control
description: 公式 Remote Control(claude rc)を全セッション自動ONにした構成。org トグル + remoteControlAtStartup の2段
metadata:
  type: project
---

スマホ(Galaxy)から PC の Claude Code セッションを操作する**公式**経路。2026-09-05 に有効化完了。自前 PWA [[project-claude-mobile]] とは別系統で、こちらが本線。

## 有効化に必要な2段（片方だけでは動かない）

1. **組織トグル（サーバー側 / Owner のみ）**: https://claude.ai/admin-settings/claude-code の「Remote Control」を ON。
   - OFF の間は `claude rc` が `Remote Control is disabled by your organization's policy.` で即死する。**ローカル設定の問題と誤診しやすい**（`managed-settings.json` は存在しないので、このメッセージが出たら org 側が未ONと断定していい）
2. **全セッション自動ON（ローカル）**: `~/.claude/settings.json` に `"remoteControlAtStartup": true`
   - UI ラベルは "Enable Remote Control for all sessions"（値は true/false/default）
   - これを入れないと毎セッション `/remote-control` を手打ちする必要がある
   - 既存セッションには効かない（次回起動から）

## 検証方法（セッションを起動せずに確認できる）

`claude rc --help` を叩く。org トグルが OFF ならポリシーエラー、ON なら usage が出る。
`ListAgents` の一覧に `· Remote Control ·` 行が出れば接続済み。

## 押さえておくこと

- **セッション数の上限はない**。RC はセッション単位で、スマホの claude.ai/code には一覧で全部並ぶ。制約は「1セッションにRC接続は1本」「作成時にProjectが固定（変えるには切断して再接続）」だけ
- **トークン消費は0**。RC は通信ブリッジで、繋がっているだけではモデルを呼ばない。課金はスマホから指示を送った分だけ
- **RC 有効セッションの会話履歴は Anthropic 側にアップロードされる**（スマホで読むための必然）。全セッション自動ON = 全作業内容が常にクラウドに上がる。嫌なら `remoteControlAtStartup` を消して都度 `/remote-control`
- Trusted Devices を別途 ON にした場合のみデバイス enrollment が必要（既定では不要）
- `claude rc` は `claude remote-control` の別名。`-c` で再アタッチ、`--name` でスマホ側の表示名を指定

関連: [[project-claude-mobile]] / [[user-smartphone]] / [[feedback-claude-settings-edit-authorized]]
