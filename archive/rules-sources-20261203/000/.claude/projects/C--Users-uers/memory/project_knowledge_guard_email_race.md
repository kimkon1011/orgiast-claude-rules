---
name: project_knowledge_guard_email_race
description: knowledge-guard が ~/.claude.json 書き込み途中の読み取りで email 空→蓄積読み出しを誤拒否。原因確定・修正は委譲先全滅で 12/2 05:27 以降 Codex
metadata:
  node_type: memory
  type: project
  originSessionId: c482c85d-16f0-4239-9d97-441f8ede64a4
  modified: 2026-11-29T06:40:04.568Z
---

2026-11-29 確定: knowledge-guard.mjs の accountDecision は ~/.claude.json を read()（parse失敗で null）して email を取る。複数 Claude プロセスが 175KB の同ファイルを書き換えるため、90秒実測で読み取り 14,195回中 1,021回（約7%）が SyntaxError。email='' だと署名キャッシュも台帳フォールバックも効かず deny（11/21〜11/29 で18件、全件 email 空）。症状は Read/Grep が「アカウントを確認できないため…保留」で止まり、数分後に再試行すると通る。

**Why:** 無人セッションが next-session.md / memory を読めず空振りする。
**How to apply:** 修正指示書 C:\Users\uers\Downloads\codex-briefs\knowledge-guard-email-transient.md、作業ツリー C:\Users\uers\.claude\wt-knowledge-guard-email（ブランチ fix/knowledge-guard-email-transient、差分0）。11/29 は deepseek timeout・openrouter qwen empty_diff・codex usage_limit で全滅。12/2 05:27 以降に CODEX_DO_SKIP_CURSOR_AGENT=1 で codex-do 再実行→Windows で node --test（修正前 13/13 合格）→PR。マージは承認後。応急: 拒否されたら数十秒後に再試行で通る。
