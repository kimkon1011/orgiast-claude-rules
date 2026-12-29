# X-0102 出力ディレクトリ解説

AIニュース提案 X-0102「手順はSKILL.mdに分けて読み込む」の提案書。2026-12-08 の自動セッションで作成。

## 提案の核

AGENTS.mdに直書きされた手順本文を、専用のSKILL.mdに分離する。SKILL.mdをMCP Resourcesとして公開すれば複数エージェント（ふわ・グロボ・各PCのClaude Code）から同一の手順を共有でき、更新箇所が1つに集約される。正本の所在がAGENTS.mdかRULES-MASTER.mdかで食い違う循環参照も解消される。

## 成果物

| ファイル | 内容 |
|---------|------|
| `research/ai-news-x0102-skills-procedures.md` | 提案全文（現状分析・解決策・オージャスト適用・実装手順） |
| `pr-body.md` | PR説明文 |

## 参考リンク

- RULES-MASTER.md L14649「ルールの本文は正本の1か所にだけ書く」（2026-12-03 金さん）
- docs/ai-news-x0102-skills-procedures.md — 提案全文（docs/ 版）
- skills/ ディレクトリ（既存SKILL.md一覧）
