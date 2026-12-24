---
name: feedback-growi-export-rule
description: Growi マニュアルの取り込みは tools/growi-manual.mjs の search→get が正規手順。Part の直読みは 1.7MB でトークン上限超過。個別エクスポート依頼は一次ソース不足時のみ
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 420b0120-34f5-4c45-9231-450dc24f3ee5
  modified: 2026-08-28T10:55:51.918Z
---

Growi マニュアル（`https://orgiast-manual.com/`）の本文を Claude のコンテキストに取り込む必要が生じたときの標準手順。

**権威は `~/.claude/CLAUDE.md`（user-global）にも記載済み**。ここでは詳細な背景を保持する。

### 取り込み優先順位（現役版）

1. **`tools/growi-manual.mjs` で search → get**（2026-08-28 以降の正規手順。[[project-growi-manual-cli]]）
   - Folder ID `1LMRI2jFpVG3WnDYlepgbOuyJ6ZBYzI8B`、所有 seisaku-team@orgiast.jp
   - **Part を丸ごと読もうとしないこと。1 Part = 約90万文字/1.7MB でトークン上限を超える**
   - Part 数は増える（2026-08-28 時点 14、全 6,867 ページ）。決め打ち禁止
   - 内蔵 description に「最終更新: YYYY/MM/DD」あり
   - 関連 GAS: `社内マニュアル-NotebookLM連携` (Script ID `1BVhALp3knyh4PaXGIre3v_ut6sOfWDMlAr_5S4yQM7-NGUzW-I5iLhIW`)
2. **個別ページ Markdown エクスポート** — 一次ソース不足時。ユーザーに依頼。配置 `docs/_source/growi/` 直下、ファイル名は元タイトルそのまま
3. **チャット貼り付け / PDF** — 最終手段

### 廃止された旧経路（記録のため残す）

- 旧フォルダ `growi-rag` (ID `1jVubtQMQ0zS5GlTYFjs9c5yrOZfVroV3`、所有 seisaku-team@orgiast.jp)
- 旧構成: 単一 20MB Markdown (`growi_manual_data_latest_notebooklm.md`) + 日次 JSON スナップショット
- `auto_update_log.txt` の最終行 `2025/10/30 2:26:14` で自動更新が停止
- 緊急で旧版データが必要な場合のみ参照

### 必ず最初にやること: 鮮度チェック

- Part 群（または使うファイル）の `modifiedTime` を見る
- description の「最終更新: YYYY/MM/DD」も見る（元 Growi 側更新日）
- 3ヶ月以上古ければユーザーに報告

### 目的のページを効率的に取り出すアプローチ

- `growi-manual.mjs status` → `search <キーワード>` → `get <id>` の3手。search は本文を返さないので何度でも安全
- 当たらないときは `--path /13:人事部` で階層を絞るか `--body` で本文検索

**Why:**
- 2026-05-15 確認: 旧 `growi-rag` フォルダ単一 .md (20MB) は 2025-10-30 で更新停止。代わりに新フォルダ `社内マニュアル_NotebookLM連携` に 13 分割で運用中。
- NotebookLM 連携を念頭にした分割。Claude にとってもPart 単位で読めるので扱いやすい。
- 「個別エクスポート無条件第一選択」にすると、すでに新鮮な一次ソースがある場合でも毎回ユーザーに手作業を依頼してしまう。

**How to apply:**
- Growi 本文が必要だと判明した瞬間に、まず `社内マニュアル_NotebookLM連携` フォルダを `search_files` で確認 → 鮮度確認 → 関連 Part を `read_file_content` で取得
- 一次ソースで賄えるなら個別エクスポート依頼は行わない
- 一次が古い／不足するときに限り個別 .md エクスポートをユーザーに依頼
