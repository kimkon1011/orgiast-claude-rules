# X-0102: 手順はSKILL.mdに分けて読み込む — AGENTS.mdから手順を分離しMCP Resourcesで共有する設計

> 2026-12-08 調査・設計。自動セッションによる提案。
> 2026-12-03 金さん「ルールは一箇所にするんじゃないの？」（RULES-MASTER.md L14649）を受けての構造改革。

## 概要

オージャストのClaude Code運用では、AGENTS.md・CLAUDE.md・RULES-MASTER.mdの3層で指示が管理されている。しかし実際には、**AGENTS.mdに手順本文が直書きされたまま**の箇所が散在し、正本がどこにあるかが追跡しづらくなっている。

本提案は、**「手順はSKILL.mdに書き、AGENTS.mdにはリンクだけを置く」**という単一の原則でこの問題を解決する。副次効果として、SKILL.mdをMCP Resourcesとして公開すれば複数エージェント（ふわ・グロボ・各PCのClaude Code）から同一の手順を参照でき、更新箇所も1つに集約される。

## 現状の問題

### 1. AGENTS.mdへの手順直書き

2026-12-03 の金さん指示（RULES-MASTER.md L14649）で「ルールの本文は正本の1か所にだけ書く」と定められたが、依然として以下のパターンでAGENTS.mdに手順が埋め込まれている：

| 場所 | 問題 | 正本 |
|------|------|------|
| ふわのAGENTS.md「条件保持ルール（2026-12-01）」 | RULES-MASTER.md L919 が「詳細: rules/condition-retention.md（正本はふわのAGENTS.md…）」と参照している | RULES-MASTER.md L6287 は「正本は RULES-MASTER.md」と言っているが食い違う |
| 000 AGENTS.md（全191行） | 冒頭で「手続き系の詳細は rules/ と skills/ に分離済み」と書く一方、多くの絶対ルールが直書きされている | RULES-MASTER.md §1 |
| 各PCのCLAUDE.md | onboarding-sync がルールを配布するが、配布後に追記されたローカル手順が混在する | なし（追記先が不明確） |

### 2. 「正本はAGENTS.md」の循環参照

RULES-MASTER.md L919 は `rules/condition-retention.md` の正本を「ふわのAGENTS.md」としている。同じルールの別記述（L6287）は「正本は RULES-MASTER.md」としている。正本が2箇所ある状態。

### 3. エージェント間の手順共有がない

ふわ・グロボ・各PCのClaude Codeはそれぞれ別のAGENTS.mdを持ち、同じ手順（例：送信前チェック・デプロイ検証）が各所に重複して書かれている。更新時に全てのコピーを追いきれず、食い違いが生じる。

## 解決策：手順をSKILL.mdに分離する

### 原則

```
AGENTS.md → エージェントの役割・権限・参照先だけ。手順本文を書かない。
SKILL.md → 作業の手順・判断基準・チェックリストを書く。
RULES-MASTER.md → 組織の恒久ルールだけ。手順の詳細はSKILL.mdを参照する。
```

### 差分

| 対象 | 現状 | 変更後 |
|------|------|--------|
| AGENTS.md | 手順が直書きされている | 「手順は skills/estimates/SKILL.md を参照」の1行だけ |
| SKILL.md | 一部のスキルが存在（skills/に40+ディレクトリ） | 全手順スキルをカバー |
| MCP Resources | 未活用 | SKILL.mdをMCP Resourcesとして公開 |
| ふわ | 条件保持ルール本文がAGENTS.mdに直書き | skills/condition-retention/SKILL.mdへの参照に変更 |

### SKILL.mdの構成ルール

各 SKILL.md は以下の枠組みで書く。これにより「進め方と判断基準」と「読み書き・データ検証」が分離される：

```markdown
# Skill名

## 目的
このスキルは何を解決するか（1行）

## 進め方
ステップバイステップの手順

## 判断基準
- 条件A → アクションX
- 条件B → アクションY

## MCP Toolとの連携
- 読み書き: <使うツール名>（呼び出し方）
- 状態確認: <使うツール名>
- データ検証: <使うツール名>

## 確認リスト
- [ ] 項目1
- [ ] 項目2
```

### MCP Resourcesによる共有

SKILL.mdをMCP Resourcesとして公開すると、同一のファイルを複数エージェントが参照できる：

```
# 各エージェントのAGENTS.md
## 見積チェック
手順は MCP Resource `skills/estimates/SKILL.md` を読んで進める。
状態確認は MCP Tool `estimates/check-status` を使う。
```

**効果**:
- 手順を更新したら1箇所の編集で全エージェントに反映される
- AGENTS.mdが肥大化しない
- どのエージェントでも同じ品質基準で作業できる

## オージャストでの適用対象

以下の手順はAGENTS.mdから分離し、専用のSKILL.mdに移す候補：

| 手順 | 現在の置き場所 | 移行先SKILL.md | 優先度 |
|------|---------------|----------------|--------|
| 見積チェック | 各PCのAGENTS.mdに散在 | `skills/estimates/SKILL.md` | 高 |
| 図面確認 | 案件ごとに口頭伝承 | `skills/drawing-review/SKILL.md` | 高 |
| 施工事例FAQ | knowledge/ にテキスト | `skills/construction-faq/SKILL.md` | 中 |
| 条件保持ルール | ふわのAGENTS.md | `skills/condition-retention/SKILL.md` | 高 |
| 送信前チェック | RULES-MASTER.md＋各AGENTS.md | `skills/pre-send-check/SKILL.md` | 高 |
| デプロイ検証 | /deploy-verify skill は既存 | 改善対象外（既にSKILL.md化済み） | - |

## 期待効果

| 指標 | 現状 | 改善後 |
|------|------|--------|
| AGENTS.mdの行数（000） | 191行 | 30行以下（手順を除去） |
| AGENTS.mdの行数（ふわ） | 240行 | 50行以下 |
| 手順の重複箇所数 | 3〜5箇所/手順 | 1箇所（SKILL.mdのみ） |
| 手順の正本追跡 | 循環参照あり | 一意（SKILL.mdまたはRULES-MASTER.md） |
| エージェント間の手順共有 | なし（コピー前提） | MCP Resourcesで同一ファイル参照 |

## 実装手順

1. **移行候補の洗い出し**: 各AGENTS.mdから手順本文を特定
2. **SKILL.mdの作成**: 上記構成ルールに従い、1手順1ファイル
3. **AGENTS.mdの置換**: 手順本文をSKILL.mdへの参照に書き換え
4. **MCP Resources登録**: SKILL.mdをMCP Resourcesとして公開
5. **読み戻し検証**: 全エージェントで手順が正しく参照できることを確認
6. **古いコピーの削除**: 重複していた手順の削除（AGENTS.mdのスリム化）

## 制約と注意点

1. **過度な分割の禁止**: SKILL.mdを細かくしすぎると「どのSKILL.mdを読むか」の管理コストが増える。目安は1ファイル100〜300行、1タスク1ファイル
2. **Agents.mdの役割は維持**: エージェントの権限・生存条件・接続先はAGENTS.mdに残す。手順だけを分離する
3. **MCP Toolsとの線引き**: 「進め方」はSKILL.md、「データの読み書き・状態確認・検証」はMCP Toolsに任せる。ツールの制御をSKILL.mdに書かない
4. **過渡期の二重管理**: 既存のAGENTS.md手順をいきなり消さず、SKILL.mdへの移行期間は両方を維持し、実績を積んでから古い方を削除する

## 参考

- RULES-MASTER.md L14649「ルールの本文は正本の1か所にだけ書く」（2026-12-03 金さん）
- rules/condition-retention.md（正本の所在が未確定）
- skills/ ディレクトリ（既存40+ SKILL.mdの集合）
- [MCP Resources 公式ドキュメント](https://modelcontextprotocol.io/)（リソース公開の仕様）

## 関連タスク

| タスク | 関係 |
|--------|------|
| X-0011 | 4エージェント学習ループ — 本提案は学習結果をSKILL.mdへ反映するチャネルとして補完的 |
| X-0012 | 製品デザイン用スキル — 外部スキルの導入。本提案は内部手順のSKILL.md化が焦点 |
| X-0049 | Agent Skills — エージェントへのスキル割り当て。本提案は手順のソース構造を改善 |
| X-0126 | sortObjectKeys — ツール定義のキー順整備。本提案が生成するSKILL.mdの品質管理に寄与 |
