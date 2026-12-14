---
name: security-audit
description: 差分ベースのコード再点検（X-0111）。変更ごとに差分のみを点検し、既出弱点を再報告しない。夜間は古くなった部分だけ再点検、週次またはリリース前に全体点検。イベントLP・申込サイト等の自社コードが対象（ブース図面制作には使わない）。トリガー語：「セキュリティ監査」「コード監査」「security audit」「差分監査」「/security-audit」
---

ルールはGitHubの kimkon1011/orgiast-claude-rules（RULES-MASTER）だけを見る。作業の前に毎回読む。
ルールを足すときも直すときも、書くのは正本だけ。CLAUDE.md・メモリー・スキル・AGENTS.md・指示欄など、正本以外には書き込まない。

# security-audit スキル — 差分ベースコード再点検

## 概要

X-0111 の差分再点検アプローチを実装する。自社のイベントLP・申込サイト等のコードがある場合にのみ使用する（ブース図面制作そのものには使わない）。

実測値（Cloudflare 投稿より）：丸ごと点検に対し差分範囲は約13%、トークンは16〜20%。

## 3段階の点検フロー

### フェーズ1: 変更差分点検（毎回）
```
node tools/diff-review.mjs diff-check --diff <(git diff HEAD~1)
```
- 1体のエージェントが変更差分だけを点検
- `diff-review.mjs` が既出の弱点と重複するものを除外
- 既出の open 状態の弱点は再報告しない（close 済みなら再点検）

### フェーズ2: 古くなった弱点の再点検（夜間 or メイン投入時）
```
node tools/diff-review.mjs stale --days 7
```
- 最終確認から7日以上経過した open 弱点だけを再点検
- 範囲は丸ごとではなく、stale なファイル／箇所のみ

### フェーズ3: 全体点検（週次 or リリース前）
```
node tools/diff-review.mjs fresh-or-full
```
- 最終全体点検から7日以上経過、またはリリース前なら全体点検
- effort medium の場合の参考費用: 47単位〜約$17（1〜1.7時間）

## 結果の扱い

- **結果は手がかりであり証明ではない**
- **high 指摘** — ほぼ本物。即座に対応を検討する
- **medium/low** — 約半分が的外れ。レビューアが選別する
- **報告ファイル**は未修正弱点一覧を含むので公開しない（`.diff-review-state.json` は `.gitignore` に追加済み）
- 報告は `node tools/diff-review.mjs status` で確認する

## 既存のコードレビュースキルとの違い

- `code-review-diagram` は PR ごとの図解レビュー（発見を型で記録し横展開）
- `security-audit` は差分ベースの継続的監査（状態を追跡し重複を避ける）

両者は補完関係にある。code-review-diagram で発見した型を security-audit が記録・追跡する。