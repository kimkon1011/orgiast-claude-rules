---
name: handover-ready-projects
description: 全プロジェクトは「後で cr@orgiast.jp 等の別アカウントへ管理を移す」前提で作る（kim 2026-10-22 厳命・全PC全アカウント）。外部リソース最小・個人依存値は env・HANDOVER.md 必須・移管は招待＋オーナー変更で終わる構成
metadata:
  node_type: memory
  type: feedback
  originSessionId: 6e3e4117-a0c9-47e3-9bae-db47dc18ebb1
  modified: 2026-10-22T05:40:46.976Z
---

今後作る全てのプロジェクトは、完成後に別アカウント（例: cr@orgiast.jp）へ管理を移す前提で設計する。正本は ONBOARDING §1.12.1（🔴 行は各PCの CLAUDE.md 索引に残る）、HANDOVER.md のひな形は rules-extracted/project-launch-playbook.md §1.12.1。デプロイ直前に `tools/handover-doc-gate.mjs` が HANDOVER.md の有無を確認する。

**Why:** kim が 2026-10-22 に「展示会かぶりチェッカー」の依頼時に明示。背景は 2026-10 の古川さん退職アプリ5本の cr@ 移管（[[project-furukawa-app-handover]]）とブース制作アプリの cr-PC 移管（[[project-cr-pc-handover-and-cross-pc-comms-gap]]）で、個人アカウント依存（Vercel Hobby のメンバー不可・個人 Discord ID のハードコード・env の所在不明・引き継ぎ文書なし）が移管コストの大半だったため。

**How to apply:**
- 着手時の所有権宣言（[[account-ownership-per-resource]]）に「移管先候補」と「移管手順の所要（分）」を1行添える
- 外部リソースは原則 GitHub + Cloudflare（§1.10.1）。追加するときは理由1行＋HANDOVER.md に移管手順
- 個人依存値（Discord ID・トークン・Webhook・シート ID）はコードに書かず env/Binding、`.env.example` に全項目
- リポ直下に HANDOVER.md（リソース一覧／現オーナー／移管手順／env 所在／再デプロイ／ローカル起動／定期ジョブ）。非エンジニアが読んで完了できる粒度
- 個人有料プラン前提（Vercel Pro 招待等）や個人 PC ローカルにしか無い秘密・定期ジョブは作らない
- 完了報告の検証表に「HANDOVER.md あり／移管所要（分）」の行を入れる
- 初適用プロジェクト: 展示会かぶりチェッカー（[[project-exhibition-overlap-checker]]）
