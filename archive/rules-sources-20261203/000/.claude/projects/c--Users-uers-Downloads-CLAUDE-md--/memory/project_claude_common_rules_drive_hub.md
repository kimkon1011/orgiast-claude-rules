---
name: project-claude-common-rules-drive-hub
description: 全アカウント共通ナレッジの Drive ハブ claude-common-rules（正本）。フォルダID・同期CLI・latest-by-title規約・read_file_content禁止の要点
metadata: 
  node_type: memory
  type: project
  originSessionId: bfadc5a0-45db-470c-af1b-ae30bff26d4e
---

2026-07-06 稼働開始。kim/seisaku-team/他アカウントの Claude Code ノウハウを共通適用する仕組み。**正本 = Drive、ローカル = キャッシュ、GitHub orgiast-claude-rules = ミラー**。設計全文は ONBOARDING §2.10。

**How to apply:** ルール変更・ノウハウ確立時は /share-knowledge で投稿、配布は /rules-sync。正本の直接編集は kim 環境のみ。

## ID（フォルダのみ固定、ファイルIDはハードコード禁止）
- ハブ `claude-common-rules`: `1RLYbK6CKyPWRJsG6LY0WB9OzlbFYSFvw`（作業ファイル配下、orgiast.jp **ドメイン writer 共有済み** 2026-07-06 kim 承認）
- rules: `1cNOSlo8pcrhXiRMRK_WD3O5IW-K9lYX4` / skills: `1oSlYjJdlIy5GRYa3-AasAeybARKh4v-E` / knowledge-inbox: `1AyZcrlK9JCNPUkhKCBOezet9a2QoSwK2`
- 配布物: manifest.json(v1) / ONBOARDING.md / CLAUDE.md.template / rules: gas.md / skills: gas-project-setup, growi-fetch, deploy-verify, rules-sync, share-knowledge（skills はフラット `<name>.md` 形式）

## 同期経路
- kim 環境: `node <orgiast-claude-rules>/scripts/drive-hub-sync.mjs list|push|pull|share-domain`。SA `aujust-sheets-reader`（key: aujust-sales-automation/.gcp/sheets-sa.json、DWD で kim impersonate、drive full scope）。push は同タイトル既存に **in-place PATCH（fileId 保持）**
- 他アカウント: Drive MCP のみで pull（/rules-sync）。ローカル版番号 `~/.claude/orgiast-rules-version.txt` と manifest.version 比較

## 罠（実測済み）
- **`read_file_content` で同期ファイルを取ると壊れる**: 自然言語表現化で `_`→`\_`、`[`→`\[` にエスケープされる。本文取得は必ず `download_file_content`（base64）
- Drive MCP に update/delete/move が無い → MCP 側更新は latest-by-title 規約、inbox 処理済みは knowledge-merged.json 台帳
- classifier: ドメイン共有付与・git 直 main push は要明示承認（AskUserQuestion で通した。repo 更新は branch + PR + gh pr merge --squash 経路）

関連: [[project-orgiast-onboarding-guide]] [[project-claude-setup-reorg-202607]] [[feedback-drive-default-folder]] [[feedback-sa-drive-dwd-pattern]]
