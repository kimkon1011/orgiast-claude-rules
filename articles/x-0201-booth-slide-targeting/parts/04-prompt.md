# プロンプトテンプレートとbooth-slide-targeting.mjs

## booth-slide-targeting.mjs

`tools/booth-slide-targeting.mjs` は、ペルソナ情報からAIスライド生成用のプロンプトを組み立てるツール。

### 使い方（勉強会シナリオ）

```bash
node tools/booth-slide-targeting.mjs \
  --persona "健康志向の主婦" \
  --topic "おにぎりの作り方" \
  --hesitations "市販品は塩分が気になる、子どもが喜ぶ味付けが知りたい" \
  --show-first "減塩のコツ、子ども向けアレンジ" \
  --slides 6
```

### 使い方（ブース提案）

```bash
node tools/booth-slide-targeting.mjs \
  --booth \
  --industry "製造業（工作機械）" \
  --budget "80〜120万円" \
  --setup-time "入場〜3日" \
  --hesitations "他社と差別化できるか不安" \
  --show-first "同業種の実績写真、概算プラン比較" \
  --slides 8
```

### 出力例

生成されたプロンプトをCodexまたはClaude Codeに貼ると、左右キーでめくれるHTMLスライドが生成される。

### オプション一覧

| オプション | 説明 | 必須 |
|-----------|------|------|
| `--persona` | ターゲットペルソナ名 | 勉強会モードで必須 |
| `--topic` | スライドのテーマ | 勉強会モードで必須 |
| `--hesitations` | 相手の迷い（カンマ区切り） | 必須 |
| `--show-first` | 最初に見せる情報（カンマ区切り） | 必須 |
| `--slides` | スライド枚数 | 任意（既定8） |
| `--booth` | ブース提案モードに切り替え | 任意 |
| `--industry` | クライアントの業種 | ブースモードで推奨 |
| `--budget` | 予算帯 | ブースモードで推奨 |
| `--setup-time` | 設営可能期間 | ブースモードで推奨 |
| `--lang` | 出力言語（ja/en） | 任意（既定ja） |
| `--sample` | サンプル表示（3人の客） | 任意 |
| `--help` | ヘルプ表示 | 任意 |

## 出力されるHTMLスライドの特徴

- 1ファイル完結（CSS・JSインライン）
- ブラウザの左右キーでスライド移動
- スライド番号表示
- プロフェッショナルなデザイン（ダーク/ライト切替対応）
- 外部画像・ライブラリ不要
- 印刷対応（@media print）
