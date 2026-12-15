# タスク別モデルルーティングの設計

## 基本戦略

「難しいタスクは高性能モデルに、ルーチンタスクは安いモデルに」 — シンプルだが効果が大きい。

### モデル選定基準（実測ベース）

| タスク種別 | 推奨モデル | コスト（1回） | 備考 |
|-----------|-----------|-------------|------|
| ルーチン修正（変数名・コメント・軽微バグ） | Astra high | $2.15 | 速い、十分な精度 |
| 同上（予算重視） | mai 2.1 | $0.52 | 最も安い、単純作業向き |
| テスト生成・簡単なリファクタリング | DeepSeek / Gemini | $0.20〜$0.80 | 費用対効果が高い |
| 難しいPRレビュー・設計 | Copilot Fusion | $4.13 | コンテキスト理解に優れる |
| 同上（品質最重視） | Fable high | $7.51 | 最高品質だがコスト高 |
| アーキテクチャ設計・複雑な新規実装 | Claude Opus (effort=high) | $5〜$15 | 判断が必要な場面に限定 |

### ルーティングの考え方

```
タスク投入
│
├─ ルーチン作業（単純修正・定形作業）
│   → Astra high / mai 2.1
│
├─ 中程度の作業（リファクタリング・テスト追加）
│   → DeepSeek / Gemini / Copilot Fusion
│
└─ 高度な判断が必要な作業（設計・複雑な新規コード）
    → Claude Opus / Fable (effort=high)
```

**「難しいかどうか」の判断は、タスクの説明文から推定するか、事前に軽量モデルに分類させる。**

## 具体設定

Claude Code の場合：

```bash
# ルーチン作業は effort=high で十分
claude -p "変数xをyにリネーム" --effort high

# 設計は effort=max も検討
claude -p "この新機能のアーキテクチャを設計" --effort max
```

Codex の場合：

```javascript
// codex.mjs の設定
const configs = {
  routine: {
    model: "gpt-4o-mini",
    reasoningEffort: "medium"
  },
  complex: {
    model: "gpt-4o",
    reasoningEffort: "high"
  }
};
```