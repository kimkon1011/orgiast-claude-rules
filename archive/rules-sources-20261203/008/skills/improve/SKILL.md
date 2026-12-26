---
name: improve
description: コードをレビューし改善計画をJSONで立案。Plan（高コストAI・思考限定）→ Execute（安いAI・実装限定）の2Phaseで、高コストモデルの使用を計画作成フェーズに限定する。「点検して」「レビューして」「改善計画」「リファクタ提案」がトリガー。
---

# improve — コード改善計画策定スキル

## 目的
高コストAI（Opus/Fable等）はコードの「計画策定（思考）」だけに使い、実際の改善実装は安いAI（codex-do / llm-ask）に委譲することで、費用対効果を最大化する。

## 使用方法
```
/improve [対象パス] [--flags]
```

### 引数
| 引数 | 説明 |
|------|------|
| `<対象パス>` | レビュー対象のファイル/ディレクトリ。省略時はカレントリポジトリの未コミット差分全体 |
| `--output <ファイル>` | 計画JSONの出力先（既定: `improve-plan.json`） |
| `--execute` | 計画策定後、直ちに改善を実行する |
| `--plan-only` | 計画JSONの生成で停止する（既定） |
| `--diff` | git diff ベースでレビューする（未コミット変更のみ対象） |
| `--strict` | 重要度 P0 かつ estimate_minutes <= 5 の項目だけを選択的に実行 |

### 出力
`improve-plan.json` — 改善計画の構造化JSON
```json
{
  "meta": {
    "target": "tools/booth-perse-gen.mjs",
    "analyzedAt": "2026-11-14T12:00:00.000Z",
    "model": "claude-opus-5.5",
    "totalFiles": 1,
    "estimatedMinutes": 45
  },
  "items": [
    {
      "id": "IMP-001",
      "file": "tools/booth-perse-gen.mjs",
      "line": 42,
      "summary": "エラーハンドリング不足: fetch結果のstatus確認がない",
      "category": "correctness",
      "priority": "P0",
      "estimateMinutes": 5,
      "description": "fetch呼び出し後に response.ok の確認がなく、ネットワークエラーが握りつぶされる",
      "suggestion": "```javascript\nconst res = await fetch(url);\nif (!res.ok) throw new Error(`fetch failed: ${res.status}`);\n```",
      "files": ["tools/booth-perse-gen.mjs"]
    }
  ]
}
```

### 優先度定義
| 優先度 | 意味 | 目標対応 |
|--------|------|---------|
| P0 | バグ・セキュリティ・誤った出力 | 即時 |
| P1 | パフォーマンス・未テスト・エッジケース | 計画的 |
| P2 | リファクタ・可読性・保守性 | 余裕時 |
| P3 | スタイル・命名・コメント | 任意 |

## ワークフロー

### Phase 1: Plan（現在のセッションで実行）
現在の Claude セッションがコードを読み、改善計画をJSONとして出力する。
- 対象のコード全体を読む（ファイルが大きい場合は戦略的な部分に絞る）
- 以下の観点でレビューする: ①バグ/エラーハンドリング ②パフォーマンス ③セキュリティ ④テスト不足 ⑤保守性/可読性 ⑥重複/非効率
- 各発見を `improve-plan.json` に構造化して出力する
- このフェーズではコードを一切変更しない

### Phase 2: Execute（安いAIに委譲）
`improve.mjs` を使用して改善計画を実行する：
```bash
# 計画JSONからP0+P1の改善を順次実行
node tools/improve.mjs --plan improve-plan.json --cwd <リポジトリ>

# 特定の項目だけ実行
node tools/improve.mjs --plan improve-plan.json --ids IMP-001,IMP-003

# 計画のみ生成（現在のClaudeセッションから呼ぶ）
node tools/improve.mjs --target <パス> --plan-only --cwd <リポジトリ>
```

## 実装詳細

### プランニングの品質基準
- 各 item は具体的な修正コードのスニペットを含む
- `estimateMinutes` は実際の作業時間の見積もり（楽観的でなく妥当な値）
- 同じ発見を複数の item に分割しない
- 実際のバグや問題のない「提案だけ」の item は P2 以下にする
- ファイル内の検索可能な行番号を指定する

### 実行時の制約
- 1 item ずつ順次実行する（依存関係の考慮）
- 実行前に git diff を確認し、実行後も検証する
- 変更が既存テストを壊していないか確認する
- 失敗した item はスキップしログに記録する
- すべての変更は proof ファイルに記録する

## 関連
- `code-review` スキル: レビューのみ（修正は行わない）
- `simplify` スキル: 簡略化・リファクタのみ（バグ発見は行わない）
- `tools/improve.mjs`: オーケストレーションスクリプト