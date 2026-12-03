---
name: feedback-exit-zero-hides-nightly-batch-failure
description: 全失敗パスで exit 0 を返すスクリプトは「LastTaskResult 0＝正常」という誤診断を各PCで再生産する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 47977a87-67e8-43b1-954e-1e1242d3a3c3
  modified: 2026-08-28T03:54:10.174Z
---

無人スクリプトが**全失敗パスで `exit 0`** を返していると、タスクスケジューラの LastTaskResult が常に 0 になり、
別々のPCのClaudeが独立に「3件とも正常です」と誤報告する。人間側は複数台の一致を根拠に安心してしまう。

2026-08-28 実例（`tools/nightly-batch.ps1`）: node不在・batch-run.mjs不在・キュー空・catch のすべてで `exit 0`。
ログ出力もゼロ。3台のうち1台が「LastTaskResult 0 なので正常」と報告したが、実際は毎晩空振りしていた。
2週間近く誰も気付かなかった。

**Why:** 「成功」と「起動はした」が区別できないと、監視が機能しているという錯覚だけが残る。
複数台からの一致した報告も、全台が同じ壊れ方をしていれば裏付けにならない。

**How to apply:**
- スキップ（対象0件・時間帯外）は exit 0 だが**理由をログに残す**。異常（依存物不在・子プロセス非0・例外）は **exit 1**。
- 毎回サマリ1行を日次ログへ。`~/.claude/logs/<name>-<yyyy-MM-dd>.log`。
- 日本語ログを書く .ps1 は **UTF-8 BOM 付きで保存**（PS 5.1 は BOM無しを CP932 と誤読して化ける。
  検証用にコピーを作るときも `UTF8Encoding $true` で書くこと）。[[feedback_powershell_jp_script_pitfalls]]
- 検証は「異常を注入して exit 1 が出るところまで」やる。正常系だけ見ても、この型のバグは絶対に出てこない。
- 関連: [[feedback_notifications_must_carry_new_information]] [[feedback_delegation_paths_fail_silently]]

## 索引の要約
- LastTaskResult 0 は「起動した」以上の意味を持たない
