# 対話から余分なsubagentを増やさない — キャッシュ書き料金の無駄を防ぐ

> AIニュース提案 X-0246 — 2026-12-25

| 項目 | 内容 |
|------|------|
| 記事ID | X-0246 |
| タイトル | 対話から余分なsubagentを増やさない |
| メディア | note |
| 状態 | 作成中 |

## パーツ一覧

- [01-intro](parts/01-intro.md) — 導入：subagentを増やすと何が起きるか
- [02-problem](parts/02-problem.md) — 問題：ランダムIDがキャッシュプレフィックスを壊す
- [03-data](parts/03-data.md) — 実測データ：毎回37k〜39kトークンの再書き込み
- [04-solution](parts/04-solution.md) — 解決：対話で増やさず1本のセッションで処理
- [05-action](parts/05-action.md) — アクション：オージャストで実践する手順
