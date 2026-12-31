---
name: title-meta-optimizer
description: ページタイトルとメタディスクリプションをSEO観点で分析・改善する。文字数・キーワード配置・クリック率向上を重視。
---

# タイトル・メタディスクリプション最適化

カテゴリ: コンテンツ・オンページSEO（#1/52）

## 目的
ページタイトルとメタディスクリプションをSEO観点で分析・改善する。文字数・キーワード配置・クリック率向上を重視。

## 使い方
このスキルは Claude Code の SEO スキルセットの一部です。

```bash
node tools/x0085-seo-team-skill.mjs run title-meta-optimizer --url <対象URL>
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
