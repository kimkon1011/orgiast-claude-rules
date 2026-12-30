# X-0123: 再翻訳パイプライン — 指示書

## 概要
Node.js CLIツール `tools/x0123-retranslate.mjs` を作成する。
日本語テキストを中国語に翻訳し、さらに日本語に再翻訳することで、
自然な口語表現のSEO・LLMO向けコンテンツを生成する。

## 背景
日本語→中国語→日本語の再翻訳は、中国語経由で原文の硬い表現が分解され、
自然な口語表現になりやすい。韓国語は原文構造が残り、英語は理路整然、
フランス語は中立的な表現になる。

## 機能要件

### CLI
```
node tools/x0123-retranslate.mjs --file <path> [--route zh|en|ko|fr] [--langflow] [--dry-run] [--compare] [--output <path>]
```

### オプション
- `--file <path>`: 日本語テキストファイル
- `--route <lang>`: 再翻訳経路（zh=中国語/既定, en=英語, ko=韓国語, fr=フランス語）
- `--compare`: 全経路（zh/en/ko/fr）を比較表示
- `--dry-run`: LLM呼び出しなしでパイプラインの流れだけ表示
- `--output <path>`: 結果をJSONで保存
- `--stdin`: 標準入力から読む
- `--sample`: 組み込みサンプルで実行

### パイプライン
1. 入力: 日本語テキスト（ファイル/stdin/サンプル）
2. 翻訳: 日本語→指定言語（LLM API呼び出し）
3. 再翻訳: 指定言語→日本語（LLM API呼び出し）
4. 比較: 原文と再翻訳結果を diff 表示
5. 出力: JSON/マークダウン

### 内部構造
- `translate(text, sourceLang, targetLang)`: LLM APIで翻訳
- `retranslate(text, pivotLang)`: textをpivotLang経由で日本語に再翻訳
- `compareAll(text)`: 4経路すべてで再翻訳し比較表を生成
- LLM APIは環境変数 `LLM_API_KEY` と `LLM_API_URL` で設定（未設定→Gemini API）
- Gemini API フォールバック: `GEMINI_API_KEY` → `seisaku-team@orgiast.jp` の AI Studio キー

### サンプルデータ（組み込み）
オージャストのブース制作紹介文3種:
1. 会社概要・サービス説明
2. Re:ブース（リユースブース）説明
3. 制作実績紹介

### DONE_CRITERIA
- `node tools/x0123-retranslate.mjs --sample --dry-run` がエラーなくパイプラインの流れを表示する
- `node --test tools/x0123-retranslate.test.mjs` が全件パスする
- `--help` が使い方を表示する
- 各関数が単体でテスト可能（translateはモック可能）
- ファイルは `tools/x0123-retranslate.mjs` と `tools/x0123-retranslate.test.mjs` の2つ
- この指示ファイル自体は編集しない
