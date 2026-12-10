## 内容

AIニュース提案 [X-0107]: 薄いCLAUDE.mdとStop Hookで再現 — CLAUDE.mdを致命的な注意だけに削り、専門作業はパス限定Skillsへ分離する設計パターン。Stop Hookでセッション終了時にCLAUDE.md更新案を自動提案し、3〜6ヶ月ごとに使っていないSkillを刈る持続可能な構成を実装。

## 既存ナレッジとの差別化

- X-0102（手順はSKILL.mdに分けて読み込む）→ AGENTS.mdの手順分離が焦点。X-0107 はCLAUDE.mdの薄さを維持する設計パターンとStop Hookによる自動巡回が焦点
- X-0060（Claude 5レイヤー再現ワークフロー）→ モデル再現。X-0107 はプロジェクト構成の維持管理パターン
- 既存のCLAUDE.md.template（2行のテンプレート）→ テンプレートは既に薄い。本提案はそれを維持する仕組み（Stop Hook + 定期刈り取り）を追加

## 検証

- 実装: Stop Hookスクリプト tools/event-claude-md-review.mjs を作成し、.claude/settings.json に SessionStop 設定を追加
- 5層スタック: (1)grep+Glob走査 (2)サブディレクトリ着手 (3)薄いCLAUDE.md (4)Stop Hook (5)LSP+サブエージェント要約
- オージャスト適用: 既存サイト/ブース案件フォルダのルートCLAUDE.mdを3項目だけに削る手順を提示
- 新規Claude APIは追加しない（既存Hooksの再構成のみ）

🤖 Generated with [Claude Code](https://claude.com/claude-code)
