# 共有プレフィックスFrameでキャッシュ書き込みコスト削減

> AIニュース提案 X-0171 — 2026-12-24

| 項目 | 内容 |
|------|------|
| 記事ID | X-0171 |
| タイトル | 共有プレフィックスFrameでキャッシュ書き込みコスト削減 |
| メディア | note |
| 状態 | 作成中 |

## パーツ一覧

- [01-intro](parts/01-intro.md) — 導入：キャッシュの「ヒット率」より「回避可能な書き込み」が重要
- [02-problem](parts/02-problem.md) — 問題：キャッシュ書き込み支出の59%が未使用の温かいプレフィックス
- [03-solution](parts/03-solution.md) — 解決：変化する部分の上に共有コンテンツを置くFrame設計
- [04-data](parts/04-data.md) — 実測データ：206,753コール調査の内訳
- [05-action](parts/05-action.md) — アクション：オージャストで試す手順

## スクリプト

- [note投稿](scripts/note/post-note.mjs)
- [viewmodel](viewmodels/note.vm.mjs)
- [fixture](fixtures/note-fixture.json)

## レンダリング

- note用 renders/ 以下

## 進捗