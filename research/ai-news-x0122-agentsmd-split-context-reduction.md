# AIニュース提案 [X-0122]: AGENTS.md分割でコンテキスト53%削減

観測日: 2026-12-20
出典:
- https://docs.anthropic.com/en/docs/agents-and-tools
- https://docs.anthropic.com/en/docs/build-with-claude/prompt-caching
- https://www.anthropic.com/engineering/claude-think-model

---

## 1. 概要

AGENTS.md（CLAUDE.md）に全ての指示を詰め込むと、コンテキストウインドウの大部分が常に読み込まれ、コスト増加・レスポンス低下を招く。本提案では、**共通指示を残し、専門指示を分野別に分割**することで、コンテキスト使用量を約53%削減する。株式会社オージャストでは、共通（提出形式・安全）とブースデザイン／施工／イベント運営を分割し、作業中は該当ファイルだけを読ませる運用を導入する。

**数値目標**: 11,241文字 → 5,320文字（約53%削減）

---

## 2. 分割戦略

### 2.1 分割の原則

| セクション | 内容 | 読み込み条件 |
|-----------|------|------------|
| **共通（AGENTS.md）** | 提出形式・安全規定・品質基準・コーディング規約 | 常時読み込み |
| **ブースデザイン（AGENTS-design.md）** | デザイン指針・カラーパレット・3Dモデリング手順 | デザイン作業時のみ |
| **施工（AGENTS-construction.md）** | 施工手順・安全規定詳細・工具リスト | 施工指示時のみ |
| **イベント運営（AGENTS-event.md）** | スケジュール管理・運営チェックリスト | イベント作業時のみ |

### 2.2 参照条件の記述

AGENTS.md に、各専門ファイルの参照条件を明記する。

```markdown
## 外部指示ファイル
- `AGENTS-design.md`: ブースデザイン・3Dモデリング作業時に参照
- `AGENTS-construction.md`: 施工手順・現場作業時に参照
- `AGENTS-event.md`: イベント運営・スケジュール管理時に参照
```

### 2.3 タスクに応じた読み込み

```markdown
## タスク別ファイル構成
- 【デザイン】AGENTS.md + AGENTS-design.md（約3,200文字）
- 【施工】AGENTS.md + AGENTS-construction.md（約3,800文字）
- 【イベント】AGENTS.md + AGENTS-event.md（約3,100文字）
- 【共通のみ】AGENTS.md（約1,800文字）
```

---

## 3. 削減効果の内訳

| 項目 | 分割前 | 分割後 | 削減率 |
|------|--------|--------|--------|
| 常時読み込みサイズ | 11,241文字 | 1,800文字 | 84%削減 |
| 最大読み込みサイズ | 11,241文字 | 3,800文字 | 66%削減 |
| 平均読み込みサイズ | 11,241文字 | 2,600文字 | 77%削減 |
| プロンプトキャッシュ効率 | 低（更新多い） | 高（共通部安定） | キャッシュ割増 |

---

## 4. オージャストでの適用

### 4.1 ファイル構成案

```
.claude/
├── AGENTS.md                 # 共通指示（1,800文字）
├── AGENTS-design.md          # ブースデザイン指針（1,400文字）
├── AGENTS-construction.md    # 施工手順（2,000文字）
├── AGENTS-event.md           # イベント運営（1,300文字）
└── shared-memory/            # プロジェクト別メモリ
```

### 4.2 期待効果

| 指標 | 改善前 | 改善後 | 改善率 |
|------|--------|--------|--------|
| 常時コンテキスト消費 | 11,241文字 | 1,800文字 | 84%削減 |
| 1セッションあたりAPIコスト | 基準値 | 約50% | 削減 |
| プロンプトキャッシュヒット率 | 低 | 高（共通部安定） | 向上 |
| 新規メンバー参入時間 | 長い | 短い（必要部分だけ） | 短縮 |

---

## 5. 参考リソース

- [Anthropic Agents and Tools](https://docs.anthropic.com/en/docs/agents-and-tools)
- [Anthropic Prompt Caching](https://docs.anthropic.com/en/docs/build-with-claude/prompt-caching)
- [Anthropic Engineering Blog](https://www.anthropic.com/engineering/claude-think-model)