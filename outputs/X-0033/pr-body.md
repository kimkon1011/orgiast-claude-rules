# X-0033: GSCでカニバリ確認してから書く — 新規記事プリフライト

## 概要
新規記事の執筆前に Google Search Console データでカニバリを確認し、「既存ページを直すべきか／新規記事を書くべきか」を自動判定する手法を提案。ツールは `gsc-preflight.mjs`（X-0101）として既に実装済み。

## 提案内容
1. **GSCプリフライト**: GSCデータを正規化・ボット除外し、主クエリの語をすべて含む既存ページが1〜30位なら REWRITE（既存更新推奨）を返す
2. **内部リンクのGSC根拠**: 内部リンクには GSC の query / position / impressions の根拠があるURLのみを使う
3. **H1直下の直接回答**: H1の直後500文字以内に本題への直接回答を置く

## 実測結果（サンプルデータ22行）
| 主クエリ | 判定 | 該当ページ | 順位 | 表示回数 |
|---------|------|-----------|------|---------|
| 展示会ブース 制作 | REWRITE | /service/booth-construction | 11.2 | 3,200 |
| イベント ブース デザイン | NEW_OK | —（一致なし） | — | — |
| ブース レンタル | REWRITE | /rental | 18.1 | 4,100 |
| ブース制作 会社 おすすめ | REWRITE | /service/booth-construction | 8.4 | 2,800 |

6/7 クエリで REWRITE — カニバリリスクの事前特定に成功。

## 作成したもの
- `docs/ai-news-x0033-gsc-cannibalization-preflight.md` — 提案書
- `outputs/X-0033/` — 実測レポート・結果JSON・サンプルデータ

## 既存ツール
- `tools/gsc-preflight.mjs` (X-0101) — カニバリ判定 + 内部リンク候補 (実装済み・テスト22件 PASS)
- `tools/gsc-preflight.test.mjs` — 単体テスト

## 残タスク
- [ ] GSC API用SA鍵の設定（手動CSVエクスポートで代替可）
- [ ] ai-content-pdca の記事生成フローへの組み込み
- [ ] 執筆ルール（H1直下直接回答）の自動チェック仕組み化

🤖 Generated with [Claude Code](https://claude.com/claude-code)