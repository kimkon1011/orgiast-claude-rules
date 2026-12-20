---
name: reference-makimono-draft-recovery
description: マキモノに出した記事の本文原稿はローカルの makimono-drafts に残っており submissions.json から題名で辿れる
metadata:
  node_type: memory
  type: reference
  originSessionId: 3a45361d-8bb1-47e6-86b4-8e4409a06342
  modified: 2026-10-01T10:13:11.665Z
---

**マキモノ出品の「本文全文」はローカルに残っている**（2026-10-01 実測で確定）。マキモノ本体API／管理画面にアクセスできないPCでも、出品済み・却下済みの原稿を自力で復元できる。

- 原稿本体: `~/.claude/makimono-drafts/YYYY-MM-DD-<slug>-<submissionId>.md`
- 出品ログ: `~/.claude/makimono-submissions.json`（`title` / `summary` / `submissionId` を保持）
- 退避先の規約は `tools/makimono-publish.mjs`（キューは `~/.claude/makimono-queue/`）

**辿り方:** submissionId か題名で `makimono-submissions.json` を grep → 同じ submissionId を含むファイル名を `makimono-drafts/` で探す。ファイル名の slug は題名と一致しないことがあるので、**submissionId で突き合わせる**のが確実。

**注意1:** 下書きの H1 は出品時の `--title` と別物のことがある（出品時にタイトルを差し替えるため）。題名だけで grep すると空振りする。

**注意2（2026-10-01 追加・重要）:** `makimono-drafts/` に**無い**出品がある。`--file` にセッション scratchpad（`%TEMP%\claude\<project>\<sessionId>\scratchpad\*.md`）を渡した出品は、本文がどこにも退避されない。`makimono-submissions.json` のエントリにも `body` / `sourcePath` フィールドは無く、メタデータだけ。
その場合の復元経路: `~/.claude/projects/**/subagents/*.jsonl`（`_deleted-backup/_closed/` 配下も含む）を**本文のキーワード**で検索 → 出品時刻の直前の行に、原稿を書いた指示と保存先パスが残っている → その temp パスにファイルが生存していることがある。復元したら必ず `makimono-drafts/` へコピーして恒久化する。Grep ツールは20秒で打ち切られるので、PowerShell で `Select-String -Encoding UTF8` を回す。

**実例:** sub_b242e70f（「同期が『更新しました』と嘘をつく — 配布が届かない2つの欠陥を潰す」）は、却下時点で156行しか届いていなかったが、原稿は284行・全7章そろっていた。drafts には無く、`.../caf271cd-.../subagents/agent-a2e0929f8ad1b513e.jsonl` から temp パスを辿って回収し、`2026-09-11-sync-false-success-sub_b242e70f.md` として保存した。関連: [[feedback_sync_reports_success_while_frozen]] / [[project_makimono_kpi_submissions_dup]]
