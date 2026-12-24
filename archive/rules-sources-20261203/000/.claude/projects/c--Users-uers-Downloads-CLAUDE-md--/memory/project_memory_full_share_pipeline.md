---
name: project-memory-full-share-pipeline
description: "kim-PC の memory 全件（約870件）を orgiast-memoryserve 経由で全社PC（cr@/nishi@ 等）へ毎日自動配布する仕組み（2026-10-15 稼働開始、PR #798）。配信口は keyserve と分離、受け側は ~/.claude/shared-memory/ に cwd 非依存で配置"
metadata:
  node_type: memory
  type: project
  originSessionId: b4680fbb-e29d-4ab6-87c3-b1894534706d
  modified: 2026-10-15T10:40:24.819Z
---

**kim-PC の memory は 2026-10-15 から全社PCへ毎日自動配布されている**（それ以前は「memory は伝播しない」が真因で、cr@/nishi@ のPCで同じ試行錯誤が再発していた。旧 `memory-share --install` は配信口が無く 10/11〜15 毎日 HTTP 404 で installed=0 だった）。

構成（正本: `docs/memory-share.md`、ONBOARDING「memory（試行錯誤の実測）は毎日自動で配られる」節）:
- 発信: kim-PC の夜間バッチ `memory-publish --deploy --verify`（fleet ラベルが kim-PC の時だけ）。feedback/project/reference 全件＋`MEMORY.md`＋`index/*.md`。`type: user` と `share: false` は除外、資格情報パターンも除外（Drive ID 等の 40 桁 hex が誤検知で 4 件落ちている → 要調整）。内容が変わった夜だけ `vercel deploy --prod --yes`。状態は `~/.claude/memory-publish-state.json`
- 配信口: **`orgiast-memoryserve`**（`~/Downloads/orgiast-memoryserve`、GitHub kimkon1011/orgiast-memoryserve private、Vercel プロジェクト kimkon-s-projects/orgiast-memoryserve、`https://orgiast-memoryserve.vercel.app/api/memory`）。認証は keyserve `/api/keys` へヘッダ転送で委譲（秘密を持たない）。manifest（sha256 付き）＋ `?part=k`（3MB 分割）。**keyserve と分離した理由**: 毎晩のデプロイで鍵配布の認証面を上げ直すと過去の全PC締め出し事故（08-21/25、09-14/16）と同型になるため
- 受信: 各PCの `onboarding-sync` が毎日 `~/.claude/shared-memory/` へ差分受信（cwd 非依存・新規PCでも置ける）。`~/.claude/CLAUDE.md` の管理ブロックに `@~/.claude/shared-memory/MEMORY.md` の参照行が入る。発信元PCはスキップ。受け手で編集禁止、戻しは `/share-knowledge`
- 初回受信: fleet-command `rules-resync-2026-10-15-memory-share`（各PC 03:15）＋ fleet 指令 `prompt-20261015-103145-8901`（オプトイン済みPCは15分以内）

**How to apply:** 「他PCに知見が届いていない」と言われたら、まずそのPCの `~/.claude/hooks/onboarding-sync.log` の `memory-share install:` 行（generatedAt / installed / HTTP コード）を見る。401=keyserve.env 未受領、502=keyserve 側障害、503=バンドル未生成、404=旧デプロイ。会話の生ログ（transcript）は配らない設計（配るのは蒸留済み memory）。

関連: [[feedback_cross_account_needs_own_control_plane]] [[feedback_keyserve_git_is_stale_vs_production]] [[feedback_enroll_must_accept_derived_pc_key]] [[feedback_public_repo_needs_customer_info_gate]]
