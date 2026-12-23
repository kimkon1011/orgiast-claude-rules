# AIニュース提案 [X-0132]: 指示ファイル診断で毎回読み込みを3割減

## 出典
投稿: 指示ファイルから重複と矛盾を診断し、読み込み量を削減する方法論

## 現状（011 PC 実測）

| 指標 | 値 |
|------|----|
| ~/.claude/CLAUDE.md | 7,505 bytes → **5,616 bytes**（-25.3%、本PRで改善済み） |
| ~/.claude/rules/ | 5ファイル、38,810 bytes |
| .prompt.md 散在 | 225件 |
| 古い作業ファイル | ~7,500件（delegation/tmp/wt系） |
| conversations/ | 空（0ファイル） |

## 発見された重複・矛盾

### 重複1: 再帰的自己改善ループ（3-4ヶ所）
- CLAUDE.md 全文（18行） — 毎セッションで読み込み
- rules/self-improvement.md 全文（19行） — 同上
- rules/session-status.md 要約（1行）
- rules/ai-ops-playbook.md 要約（1行）

**改善**: CLAUDE.md の全文を参照へ置換（本PRで実装済み）。rules/self-improvement.md が正本。

### 重複2: 一回にまとめる（2ヶ所＋参照切れ）
- rules/session-status.md と rules/ai-ops-playbook.md の冒頭2行が同一
- 両者とも「詳細はCLAUDE.md『一回にまとめる』」と書かれているが、該当セクションが CLAUDE.md に存在しなかった

**改善**: CLAUDE.md に「一回にまとめる」セクションを追加（本PRで実装済み）。参照切れを解消。

### その他
- CLAUDE.md の実サイズは 7505 bytes（74行）→ 5616 bytes（65行）に削減（-25.3%）
- 次の一手: 225件の古い.prompt.md を退避フォルダへ移動（人の確認が必要）

## 実装方針（オージャスト適用）
1. CLAUDE.md の重複ブロックを参照へ置換（✅ 本PRで対応）
2. rules/self-improvement.md を正本として維持
3. 参照切れを修復（✅ 本PRで対応）
4. 古い作業ファイルの退避（次セッション）
5. API新規導入・自動フォールバックは行わない

## 検証
- CLAUDE.md load size: 7505→5616 bytes（削減率25.3%）
- 実質的な読み込み削減量: 再帰的自己改善ループの全文が rules/self-improvement.md 経由で依然として1回読み込まれるが、重複ロードが解消された
- 本PRの主効果: 重複除去による一貫性の確保、参照切れの修復
