---
name: project-commander-protocols-adoption
description: 2026-09-17 ふみちゃん司令塔AI-OSのうち未導入4要素(学び台帳3回ルール/Decision Record/母数照合/HANDOFFテンプレ)を orgiast-claude-rules に差分導入。マキモノ出品は原著者許諾待ち
metadata: 
  node_type: memory
  type: project
  originSessionId: 2a4b3999-f523-4b8a-9527-c3c2c957032c
  modified: 2026-09-17T06:58:21.929Z
---

2026-09-17、AI廃人部 第3回オフ会(09-16)で共有された「司令塔型 AI-OS」一式のうち、当社に**無かった4要素だけ**を orgiast-claude-rules へ後付けした（PR #430 マージ済み・main `ac796fc`、判断は repo の `decisions/DEC-0001-adopt-commander-protocols.md`。ローカル skills は onboarding-sync --force で配布済み）。

- 学び台帳: 正本は新ファイルでなく memory frontmatter の `metadata.count / status / critical / promoted_to`。`tools/learning-ledger.mjs --bump|--list --queue-out ~/.claude/promotion-queue.md`。count>=3 か critical で PROMOTE。session-close が bump、session-start が queue を目的候補に載せる
- Decision Record: `protocols/DECISION-TEMPLATE.md` → `decisions/DEC-XXXX.md`。前提が変わったら上書きせず新DEC+`supersedes:`
- 母数照合: deploy-verify に `母数: N = 成功+失敗+除外+未認識` 行を必須化
- HANDOFF: `protocols/HANDOFF.md`。codex-do は完了条件が無い指示ファイルに警告(ブロックしない)

**追補（同日・PR #431）**: kim 指摘「保守的な話だけ抽出してコスパを落としている」で B 軸を再抽出。(1) `learning-ledger --list` が自動ロード層（MEMORY.md バイト/上限比/常に効くルール行数、実測 3718B・15%・17行）と PROMOTED 残存の「掃除候補」を毎回出す (2) §1.18 に「委譲しない条件」（grep 1発・git 数ステップは監督が直接、hook 閾値は不変） (3) next-session.md ヘッダ `model: sonnet|opus` → terminal 経路 `--model`（fable 禁止） (4) `protocols/INTAKE-TWO-AXES.md` を rules-sync / share-knowledge / ai-news-triage / line-digest の入口に組み込み。**未着手**: 社内コンテキスト基盤（横断全文検索・ふみちゃんの本丸）は次セッションで /requirements-freeze → DEC-0002。過去取り込み（LINE オープンチャット `~/.claude/line-openchat/*.jsonl` 7,047件、AIニュース 277件）の B 軸再監査も次セッション。

**Why:** 司令塔/実行役分離・モデルルーティング・session-close/start は §1.18 等で既に上位互換。一式導入は二重正本になる（当該プロトコル自身が禁じる構造）。

**How to apply:**
- 同じ思想の資料が来ても AI-OS/ ディレクトリを新設しない。差分だけ既存 skill/tools に足す
- マキモノ出品ドラフト（`既存の Claude Code 環境に学び台帳・Decision Record・母数照合・HANDOFF を後付けする手順`）は**原著者ふみちゃんの許諾を kim が取るまで --submit しない**（派生物・対外公開）。ドラフトは scratchpad → 未出品なら `~/.claude/makimono-drafts/` に退避
- Substack は kim の対外発信候補（ふみちゃんが「書き手も読み手も信じるがキーワード」と推奨）。ルール化はしていない。関連: [[reference-fumichan-commander-aios-materials]]
