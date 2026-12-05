---
name: project-claude-setup-reorg-202607
description: 2026-07-03 実施の Claude Code セットアップ大再編の内容と、未実施で残っている Phase 5（ディレクトリ大移動）の計画
metadata: 
  node_type: memory
  type: project
  originSessionId: bfadc5a0-45db-470c-af1b-ae30bff26d4e
---

2026-07-03 にセットアップ監査 → 再編を実施済み。旧版はすべて `~/.claude/backups/`（settings.json.bak-20260703 / CLAUDE.md.bak-20260703 / MEMORY.md.bak-20260703）。

**How to apply:** 以下の新配置を前提に動く。旧 CLAUDE.md の長文 GAS/Growi 手順を探さない。

## 新配置
- `~/.claude/CLAUDE.md` = 44行に圧縮（URL規則 + ポインタ + トークン効率のみ）
- `~/.claude/rules/gas.md` = GAS 絶対ルール（.gs/appsscript.json/.clasp.json にパススコープ）
- skills 新設: `gas-project-setup` / `growi-fetch` / `deploy-verify` / `daily-top3`（既存 secretary-* 3本と合わせ7本）
- `~/.claude/output-styles/caveman.md` / `~/.claude/agents/biz-reader.md`（read-only 経営データ用, sonnet）
- settings.json: deny(git push --force系) + ask(vercel env rm / clasp undeploy / git reset --hard / rm -rf / Remove-Item -Recurse) を追加、一時 allow 34件を掃除
- リマインダーフック2本（automation-first / credentials）は短縮版（毎ターン約1,000→約350トークン）
- `~/.claude/secrets/` に orgiast-bridge-token.txt / orgiast-vercel-bypass.txt を移設。**orgiast-discord-bot-token.txt は .claude 直下に据え置き**（secretary-pc のコンパイル済みバンドル・claude-watch-inbox hooks・secretary-ask SKILL が直接参照するため。移すなら consumers 更新+rebuild とセット）
- plugin 配布: orgiast-claude-rules repo に `.claude-plugin/`（marketplace `orgiast` / plugin `orgiast-rules` v1.0.0、skills 3本 + rules/gas.md）。社員は `/plugin marketplace add kimkon1011/orgiast-claude-rules` → `/plugin install orgiast-rules@orgiast`
- git 未管理だった28プロジェクト全部に init + .gitignore + baseline commit 済み（identity はグローバル未設定、コミット時は `-c user.name=kim -c user.email=kim@orgiast.jp` が必要）
- ブース制作アプリ: 状態系は CLAUDE.md から `HANDOFF.md` に分離。主要プロジェクト CLAUDE.md 4本に ONBOARDING 参照行を追加
- 個人金融ファイルは `Documents\finance\` へ隔離。休止6プロジェクトの node_modules 削除で 2.5GB 解放

## 未実施（Phase 5: ディレクトリ大移動）
`C:\Users\uers\dev\{orgiast,toho,nextforward,media,tools,_archive}` への移設計画は据え置き。実施時の注意: (1) `~/.claude/projects/` の memory がパスキー紐付き → 移動ごとに memory フォルダを新パスキーへコピー (2) settings.json hooks の絶対パス（claude-mobile / claude-watch-inbox）書き換え必須 (3) 常駐系（claude-mobile Tailscale, secretary-pc, display-monitor Task Scheduler）は最後 or 据え置き (4) git baseline があるので移動自体は安全。

## classifier の教訓
「read-only で診断して」で始めたセッションでは、後から「すすめて」と言われても classifier が read-only 宣言を優先して ~/.claude 変更を全ブロックする。AskUserQuestion で項目列挙の明示承認を取れば通る（[[feedback-windows-scheduled-task-blocked]] のパターン類縁）。
