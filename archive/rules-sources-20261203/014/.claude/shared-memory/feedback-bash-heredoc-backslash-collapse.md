---
status: PROMOTE
name: feedback-bash-heredoc-backslash-collapse
description: Bash tool のヒアドキュメントでは二重バックスラッシュが1個に潰れる。Windowsパスや正規表現を含むスクリプトが壊れる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 331367fb-b8e7-459b-9df6-4aa385c50193
  modified: 2026-09-01T09:40:00.000Z
  count: 3
---

Claude Code の Bash tool から `cat > f <<'EOF'` でスクリプトを書くと、**クオート付きヒアドキュメントなのにソース中の `\\` が `\` に潰れる**。JS/Python の文字列リテラルでは `\t` がタブ、`\v` が垂直タブに化けるため、**Windows パスを書いたつもりが制御文字入りの別文字列になる**。JSON に書き出すと `"D:Claude<TAB>ools..."` のような壊れた値が静かに混入する。

**How to apply**: ヒアドキュメントで書くスクリプトに `\` を直接書かない。
1. 実行時に組み立てる: `const BS = String.fromCharCode(92)` を使い、パスは `['D:', ...].join(BS)`
2. あるいはプレースホルダ（`@@BS@@`）で書いて `split().join(BS)` で復元する
3. 可能なら **フォワードスラッシュだけで書く**（Windows の Node/curl はほぼ受け付ける）
4. 書いたら必ず読み返して検証する: `JSON.parse` し直して `/[\u0000-\u001f]/` に当たらないか確認

**Why / 実害 (2026-09-01)**: `~/.claude/settings.json` の `permissions.allow` に Vercel CLI のフルパスを足したとき、`Bash(node "[path]" deploy:*)` が `"D:Claude<TAB>ools<VT>ercel..."` になって**マッチしない無効ルールが入った**。同じ原因でドキュメント生成スクリプトが `SyntaxError: Invalid Unicode escape sequence` で2回落ちた。

関連: [[feedback-powershell-51-japanese-pitfalls]]（PowerShell 5.1 側の文字化け・BOM 問題）

## 索引の要約
- Windowsパスは String.fromCharCode(92) で組み立てる。settings.json に無効ルールが入った
