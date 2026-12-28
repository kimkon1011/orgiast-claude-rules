---
name: code-review-diagram
description: エビデンスベース図解を使ったコードレビュー。発見を型で記録し、横展開まで行う。トリガー語：「エビデンスベースレビュー」「コードレビュー図解」「/code-review-diagram」
---

# code-review-diagram スキル

## レビュー手順
1. 変更差分を全ファイル読む
2. 各変更を「型」に分類する（incident-types.md の型を参照）
3. ルーブリックでスコアを付ける
4. 発見を型で記録
5. 同型の横展開候補を調べる
6. PRコメントに図解レビューを残す

## レビュー記録の型（例）
- `correctness`: 論理バグ・境界条件ミス
- `simplification`: より簡潔に書ける
- `efficiency`: パフォーマンス問題
- `test-coverage`: テスト漏れ
- `consistency`: 既存コードとの不整合
- `constraint-violation`: 制約違反
- `evidence-missing`: 検証不足

## スコア形式
```json
{
  "phase": "Review",
  "findings": [
    {
      "type": "correctness",
      "file": "src/example.ts",
      "line": 42,
      "summary": "境界条件が未処理",
      "severity": "high",
      "evidence": "入力が空の場合にクラッシュする"
    }
  ],
  "passed": true,
  "score": { "evidence": 4, "typeRecord": 5 }
}
```
