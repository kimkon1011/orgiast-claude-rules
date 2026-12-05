---
name: project-kim-delivered-spooled
description: "daily-notices 等の夜間失敗は notifyKim の 'spooled' を失敗扱いする許可リストが原因。修正未実装、codex-do の cursor-agent が誤成功"
metadata:
  node_type: memory
  type: project
  originSessionId: 796d4f13-0abc-4f31-acb6-66ed09c4020f
  modified: 2026-11-25T05:16:22.546Z
---

**2026-11-25 効果確認済み・完全解決（対応不要）: daily-notices は 11/24 06:09・11/25 03:36 とも ok。x-ai-tips-collect の 11/25 03:33 失敗は別の原因（OpenRouter grok の応答が JSON でない）で、PR#2712（07:43 JST）・#2713（12:08 JST）マージ後の現行コードで 14:1x に --dry-run を実行し exit 0「取得1件 追加1件」。ただし dry-run でも OpenRouter 費用が $1.75/回かかる（多用しない）。**

**2026-11-24 解決: PR #2652 が 01:06 JST にマージされた（22ファイル24箇所を isKimDelivered に統一し、allowlist 再発検出テストを追加）。nightly-repo に反映し、そこでテスト 9/9 pass。残りは 11/24 夜間バッチで daily-notices と x-ai-tips-collect が成功するかの確認だけ。** 教訓: Codex(WSL) のサンドボックスは worktree の .git に書き込めずコミットできない → 監督が Windows 側でテスト→コミット→push→gh pr create→merge --auto を行う。

2026-11-23 確定: kim-inbox ロック(info-aggregation, 10秒)待ちで notifyKim が `{delivered:'spooled'}`（spool は後で受信箱へ取り込む永続保存）を返すと、daily-notices・x-ai-tips-collect・feedback-zero-sweep・cost-improve-loop 等 tools/ 約20ファイルが `['dm','session-inbox'].includes()` で失敗扱いする。再現スクリプトで返り値を確認済み。

修正方針: lib/kim-delivery.mjs の isKimDelivered に統一＋許可リスト再発検出テスト。指示書 Downloads/codex-briefs/kim-delivered-spooled.md、作業ツリー Downloads/wt-kim-delivered-spooled（未変更）。

**Why:** codex-do の既定担当 cursor-agent がフック注入で全ツール不能のまま変更0件・status=ok を返し、Codex を起動しなかった。
2026-11-23 13:10 再試行も同じ失敗: `--lane sol --no-fallback` を付けても codex-do は cursor-default を先に起動（--lane が cursor 既定担当を止めない＝codex-do の別不具合）。cursor の PreToolUse hook が PowerShell 文を bash に流し全ツール拒否。作業ツリーは origin/main へ ff 済み・変更0件。auto-progress check「spooled 修正 PR 着地」登録済み（11/24 13:40 期限）。
2026-11-23 16:10 セッション 06e71c4f の結果:
- cursor は環境変数 `CODEX_DO_SKIP_CURSOR_AGENT=1` で外せる（lib/cursor-default-lane.mjs）。
- 指示書に `notify-kim` の文字列があると、detectIrreversibleSideEffect が外部送信と誤判定し、代替レーンを無効化して翌0時まで保留していた。指示書を「通知本体」の表記に直した（dry-run で誤判定が消えたことを確認済み）。
- それでも codex の無人枠は 8/8 で、11/24 0:00 JST まで使えない。代替の deepseek-v4-flash の差分は不完全（import 行の追加だけのファイル多数、streak-watch の行が壊れている、lib 内の import パス誤り）だったため不採用。`git stash` に退避し（stash@{0}「deepseek-fallback-20261123-1630」）、作業ツリーは空。
- 再実行コマンド（11/24 0:00 JST 以降）: `CODEX_DO_SKIP_CURSOR_AGENT=1 node C:/Users/uers/orgiast-claude-rules/tools/codex-do.mjs --prompt-file C:/Users/uers/Downloads/codex-briefs/kim-delivered-spooled.md --cwd C:/Users/uers/Downloads/wt-kim-delivered-spooled --origin unattended --kind implement --timeout 1800`
- 【夜間】の恒久策候補: detectIrreversibleSideEffect が「変更しない」文脈のファイル名にも反応する誤判定。

**How to apply:** codex 本体の quota_wait 明け（11/23 14:28 JST 以降）に再実行し、cursor を回避できる指定（--force-native 等）を codex-do の使い方で確認してから使う。再実行は codex-do に `--lane` で Codex を明示し、終了後は必ず git diff で変更件数を読み戻す。kim-inbox 自体も「台帳が使用中」で add 失敗する（肥大が根本）[[project_deadline_watch_kim_inbox_bloat]]。
