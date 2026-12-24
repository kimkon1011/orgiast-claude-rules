# X-0107 出力ディレクトリ解説

AIニュース提案 X-0107「薄いCLAUDE.mdとStop Hookで再現」の提案書。2026-12-08 の自動セッションで作成。

## 提案の核

CLAUDE.mdを致命的な注意だけ（5〜20行）に削り、専門作業はパス限定Skillsへ分離する設計パターン。Stop Hookでセッション終了時にCLAUDE.md更新案を自動提案し、3〜6ヶ月ごとに使っていないSkillを刈る持続可能な構成。

## 成果物

| ファイル | 内容 |
|---------|------|
| `research/ai-news-x0107-thin-claude-md-stop-hook.md` | 提案全文（5層スタック・オージャスト適用・実装手順） |
| `pr-body.md` | PR説明文 |
| `../../tools/event-claude-md-review.mjs` | SessionStop Hookスクリプト |
| `../../.claude/settings.json` | SessionStop Hook設定を追加 |

## 参考リンク

- CLAUDE.md.template（既存テンプレート：2行。本提案はこれを維持する仕組み）
- X-0102（手順はSKILL.mdに分けて読み込む — 本提案と補完関係）
- RULES-MASTER.md（全AI共通ルールの唯一の正本）
