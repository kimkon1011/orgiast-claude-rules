---
name: feedback-claude-mobile-headless-env-required
description: claude-mobile ミラーに秘書等の headless セッションが溜まる真因＝launcher が CLAUDE_HEADLESS=1 を立てていない。--no-session-persistence だけでは不十分
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 35dafea5-c08e-463a-b878-e15b079597e3
  modified: 2026-08-16T04:35:19.732Z
---

claude-mobile のスマホ「セッション一覧」に「あなたはオージャスト代表 kim の秘書。1セッションで3フェーズ」「Google カレンダー MCP」等の headless セッションが毎時積み上がり、kim が削除しても別 ID の同名が再出現する問題。

**真因**: 秘書系の headless `claude -p` launcher が `--no-session-persistence` は付けていたが `CLAUDE_HEADLESS=1` を**立てていなかった**。`--no-session-persistence` は `~/.claude/projects` への保存を止めるだけで、**Stop/UserPromptSubmit フックの発火は止めない**。フックは `hooks/_lib.ps1` の `Test-HeadlessSkip`（`CLAUDE_HEADLESS=1` で true）でのみスキップするため、env が無いと毎回ミラー `/api/relay` に投稿→毎回**別 session_id**で新セッション生成→「消しても戻る」に見える（実際は新IDの別物）。

**削除の挙動は正常**: UI 通常削除 = `hideSession`（`hidden[]` tombstone、`appendMessage` が `wasHidden` を保持）で durable。戻って見えたのは新ID大量発生のせい。

**恒久対策（2026-08-16 実施）**:
1. 全 local `claude -p` launcher で spawn 直前に `$env:CLAUDE_HEADLESS = '1'`（cmd 経由なら `set "CLAUDE_HEADLESS=1"&&`）。対象: secretary-pc/scripts/{inbox-fetch,inbox-learn,meal-search}-wrapper.ps1、~/.claude/hooks/secretary-pc-ensure-running.ps1（カレンダー refresh）。今後 `claude -p` を足す時も必須。
2. 保険として `_lib.ps1 Test-HeadlessSkip` に entrypoint allowlist を追加: `CLAUDE_CODE_ENTRYPOINT` が `claude-vscode`/`claude-desktop` 以外なら skip（空は fail-open）。interactive VSCode は `claude-vscode`。
3. 既存ゴミ掃除の確実な判別: mirror session id が `~/.claude/projects/*/{id}.jsonl` を持つ=本物、無い=headless。351→36 に掃除（backup: sessions/_mirror.bak-2026-08-16-clean.json）。

判別信号: 本物 interactive の transcript は `"entrypoint":"claude-vscode"`（実測 107k件）/`claude-desktop`（58件）のみ。headless は `--no-session-persistence` で projects に残らない。

関連: [[project_claude_mobile]] [[feedback_vscode_hidden_session_restore]] [[project_secretary_pc]]
