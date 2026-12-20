---
name: project_hourly_session_tool_block
description: 2026-11-20 毎時の無人セッションで PowerShell が parse timeout、Bash は lane-guard に全拒否され、ほぼ何もできずに終わった
metadata:
  node_type: memory
  type: project
  originSessionId: 1ddff53a-60f4-4c03-85ea-7ac040dda5c2
  modified: 2026-11-20T14:09:50.047Z
---

2026-11-20 の毎時無人セッション（グロボ定時起動）で、次の3つが同時に起きた。
- PowerShell ツールが全コマンドで `pwsh timed out after 5000ms (2 attempts)`（構文解析の段階で失敗）。
- Bash ツールは PATH に node・ls が無い。`"/c/Program Files/nodejs/node.exe"` の絶対パスなら動いたが、6〜7回目以降は pretooluse-lane-guard が「Codex が使えない時は openrouter へ。生存レーン: openrouter」で Bash を全部拒否した。
- `~/.claude/next-session.md` の Edit は sensitive file として権限拒否された。

その結果、候補はすべて止まった。倉庫アプリの Issue 化失敗は原因確定済みで、kim-inbox ki-20261119235203-e1a5 の承認待ちだった。groq と deepseek の停止、夜間バッチの失敗、kim-inbox の束ねは、どれも 11/21 00:00 の Codex 回復待ちだった。

11/20 夜の毎時セッションでも同じことが再発した。7回目のツール呼び出しで `git commit` が止められ、その後は Bash も PowerShell も全部拒否された。ほかに分かったこと:
- codex-do は push を含む指示を irreversible として扱い、unattended_budget で exit 75 になっても代替レーンへ回さない。
- PR #2485 は main と衝突（DIRTY）していて、そのため CI が一度も走らず、automerge も外れたまま止まっていた。衝突は解決してステージまで済ませ、マージコミットの作成と push を待っている状態。worktree は Temp\claude\c28dd8e9…\scratchpad\wt-deferral、指示書は Temp\claude\codex-2485-commit.md。
- automerge が付いていても、衝突があると CI が走らずに黙って止まる。着地確認では state だけでなく mergeable も見る。

**Why:** Codex の枠切れ中は、無人の毎時起動が着手できる目的が無い。それでも毎時セッションが起動し、空振りを続ける。
**How to apply:** Codex の枠切れ中（lane-health が openrouter だけ生存）の毎時無人起動は、候補確認だけして即クローズしてよい。恒久策は「Codex の枠切れ中は毎時起動を止める」か「lane-guard に session-start・close の定型コマンドを許可する」。どちらも未実装で、11/21 以降に Codex で実装する候補。関連: [[project_lane_disabled_expired_relapse]] [[project_nightly_fleet_busy_xai403]]
