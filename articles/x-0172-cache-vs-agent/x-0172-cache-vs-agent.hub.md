# 大規模コンテキストプレフィックスキャッシュ vs エージェントのコスト比較

> AIニュース提案 X-0172 — 2026-12-24

| 項目 | 内容 |
|------|------|
| 記事ID | X-0172 |
| タイトル | 大規模コンテキストプレフィックスキャッシュ vs エージェントのコスト比較 |
| メディア | note |
| 状態 | 作成中 |

## パーツ一覧

- [01-intro](parts/01-intro.md) — 導入：コンテキストが大きいほどコストが跳ね上がる問題
- [02-problem](parts/02-problem.md) — 問題：エージェントのツールコールが積み重なるコスト
- [03-solution](parts/03-solution.md) — 解決：プレフィックスキャッシュで3.7倍安く
- [04-data](parts/04-data.md) — 実測データ：898K vs 128K vs エージェントのコスト比較
- [05-action](parts/05-action.md) — アクション：オージャストで試す手順

## スクリプト

- [note投稿](scripts/note/post-note.mjs)
- [viewmodel](viewmodels/note.vm.mjs)
- [fixture](fixtures/note-fixture.json)

## レンダリング

- note用 renders/ 以下

## 進捗
