# RULES-MASTER.md 最適化読込計画

## 現状
```
CLAUDE.md（5KB）→ RULES-MASTER.md（5.4MB）全文読込
```

## 改善後
```
CLAUDE.md（5KB） + rules/.summary.json（5KB）
  → 必要な節だけ Read rules/<該当>.md（各~30KB）
  → RULES-MASTER.md は全文読込しない
```

## 分割案

| カテゴリ | ファイル | サイズ推定 | 読込頻度 |
|----------|---------|-----------|---------|
| 絶対ルール（手間・スピード・バッファ） | `rules/absolute-rules.md` | 現行のまま | 毎回 |
| 手続き代行ルール | `rules/代行.md` | 分割 | 案件開始時 |
| 送信前チェック | `rules/send-check.md` | 分割 | 送信前 |
| 訪問集約 | `rules/visit-consolidation.md` | 分割 | 訪問前 |
| PC担当ルール | `rules/pc-roles.md` | 分割 | PC別 |
| 期限管理 | `rules/deadline.md` | 分割 | 期限関連 |
| ルール更新手順 | `rules/rule-update.md` | 分割 | 更新時のみ |

## RULES-MASTER.md の扱い
- **正本として維持**（全ルールの単一ファイルとして集約・検証用）
- CIで自動生成（分割ファイルからの集約）
- 人間のレビューアや新メンバーのオンボーディング用
- AIの起動時読込は禁止
