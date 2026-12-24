---
name: project_kim_inbox_rollout
description: "kim 宛 Discord 報告の全面停止 → kim-inbox（セッション回収台帳）への切り替え。PR #1279（feat/kim-inbox）の進行状態と残作業（2026-11-02 時点）"
metadata:
  node_type: memory
  type: project
  originSessionId: ad752651-eaad-40ee-b764-2ab83417ab4c
  modified: 2026-11-02T11:32:38.646Z
---

**目的**: kim への Discord 報告（DM・claude-code チャンネル・webhook）を全PC全アカウントで止め、セッション内で提示して返答を回収しきる（kim 2026-10-27 厳命）。設計・経緯は [[feedback_kim_reports_in_session_not_discord]]。

**PR**: #1279 `feat/kim-inbox`（kimkon1011/orgiast-claude-rules、**kimkon1011** で開く）。作業ツリー `C:\Users\uers\Downloads\orgiast-claude-rules\.wt\kim-inbox`。
- 10/27: Codex が実装（kim-inbox.mjs / 許可リスト / notify-kim・notify-owner・discord-dm・fleet-mail 到着通知・GAS fleetMailSweep の付け替え / PreToolUse ゲート / register-hooks・setup-manifest・fleet-scope / docs）。
- 10/29: import 循環（notify-kim→kim-inbox→notify-owner）を `tools/lib/fleet-owner.mjs` へ切り出して解消。fleet-mail 取込は fleet-mail.mjs を import せず受信ファイルを直接 ack。kim 席判定に `lib/kim-operated.mjs` を追加。旧 claude-watch-inbox の Stop hook（応答末尾を毎回 kim メンション付きで投稿＝洪水の主因）を converge で外す `removeKimDiscordReportHooks` を追加。
- 10/30: 別セッションが main を再マージして push（c31aa0e）。CI 赤 1 件（ONBOARDING 索引の余裕不足）。上記 removeKimDiscordReportHooks のコミット 9d8524db がリモートから漏れた。
- 11/02: Codex に「衝突解消・9d8524db 復元・CI 修正・next-action-gate の抜け穴修正・push」を委譲。並行して auto-progress 台帳の nextClaude から起動した自動セッションが同じ修正をリモートに push（同じブランチで競合し push が 2 回拒否された。教訓: 台帳登録した作業は自動セッションも拾うので、対話セッション側は push 競合前提でリモートを正とする）。
- **11/02 19:35 マージ完了**（squash、main 58cd5e6、CI 全緑）。
- 11/02 20:30 kim-PC 配布完了: nightly-repo は途中で止まった onboarding-sync の残骸（index.lock と部分更新で dirty）で hook 登録が [NG] になっていたため、`git reset --hard origin/main` で復旧 → `register-hooks --hooks-only` → 実機: notify-kim --kind ask → `delivered:'session-inbox'`、`--context` で注入、`--drop` で消去、ゲートは kim 宛 send_dm を deny。注意: 復旧前に旧 notify-kim で 1 件テスト DM が Discord に送られた（「kim-inbox 実機確認」）。
- 残: 他PCは各 PC の SessionStart の onboarding-sync / setup --converge で自動配布される（kim-only ではなく全PC）。codex-do の trusted directory 拒否（--skip-git-repo-check を常時付ける修正）は別件。

**マージ後に kim-PC でやること**（scratchpad/post-merge-verify.mjs にスクリプト化済み。sync / converge / live の 3 段）:
1. `node ~/.claude/nightly-repo/tools/onboarding-sync.mjs --force` → nightly-repo に kim-inbox.mjs が入る
2. `node ~/.claude/nightly-repo/tools/setup.mjs --converge` → settings.json に kim-inbox hook と kim-discord-report-gate が入り、claude-watch-inbox の Stop hook が外れる
3. 実機: notify-kim --kind ask → 台帳 → `--context` で注入 → `--drop`、ゲートに kim 宛 send_dm を流して deny
4. `gas/fleet-status-sheet` を `clasp push -f`（fleetMailSweep の webhook 投稿停止を本番へ。handover-doc-gate が HANDOVER.md 不在で clasp push を止めたら、その場で HANDOVER.md を作ってから押す）
5. memory の [[feedback_kim_reports_in_session_not_discord]] から「kim-inbox.mjs は存在せず」の注記を消す

**既存赤（この PC 固有、main でも落ちる）**: stall-sweeper「既定の確認先: ホーム配下から導き…」、gate-readonly の readonly corpus 系（gh 呼び出しのタイムアウト）。
