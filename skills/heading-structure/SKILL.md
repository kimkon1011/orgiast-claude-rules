---
name: heading-structure
description: H1-H6の階層構造を監査し、SEO的に適切な見出し構成に修正する。重複・欠落・スキップを検出。
---

# 見出し構造（H1-H6）監査

カテゴリ: コンテンツ・オンページSEO（#2/52）

## 目的
H1-H6の階層構造を監査し、SEO的に適切な見出し構成に修正する。重複・欠落・スキップを検出。

## 使い方
このスキルは Claude Code の SEO スキルセットの一部です。

```bash
node tools/x0085-seo-team-skill.mjs run heading-structure --url <対象URL>
```

または全スキルを順次実行:
```bash
node tools/x0085-seo-team-skill.mjs pipeline --url <対象URL>
```

## 確認事項
1. 対象ページの現状を分析する
2. SEO改善案を具体化する
3. 変更前後の差分を確認する
4. 公開前にHTTP 200・自己canonical・noindexなしを確認する
5. 公開後に本番反映を確認する

## 注意事項
- 直近14日以内に編集したページは触らない
- 変更は段階的に行い、1度に多数のページを変更しない
- 変更後はGSCデータで効果を検証する（最低2週間のデータ）
- 確かめずに断定しない（ルール: portable-knowhow/24）
- 人の手間を残さない（最上位ルール）
