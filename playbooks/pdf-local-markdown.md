# PDFをローカルでMarkdown化し、必要ページだけAIへ渡す

オージャストのブース図面・見積・施工要領PDFは、PDF本体をAIやhosted OCRへ送らない。手元で検査・Markdown化し、必要なページのMarkdownだけをClaude CodeまたはCodexへ渡す。

## 導入

前提はNode.js/npm。anydoc公式READMEは、CLIを `npx @firecrawl/anydoc` で実行でき、常設コマンドは `npm install -g @firecrawl/anydoc`、Claude Code/Codex対応Agent Skillは `npx skills add firecrawl/anydoc` で導入できるとしている。

- Windows（x64）: PowerShellで `npm install -g @firecrawl/anydoc`
- macOS（Intel/Apple Silicon）: Terminalで `npm install -g @firecrawl/anydoc`
- Linux（x64/ARM64、glibc/musl）: shellで `npm install -g @firecrawl/anydoc`
- Claude Code/Codex: 任意で `npx skills add firecrawl/anydoc`。このリポジトリのCLI自体はSkillなしでも使える。

確認:

```sh
anydoc --version
node tools/pdf-page-check.mjs --install
```

anydocは各OS向けのビルド済みバイナリをnpm経由で取得するため、Rust toolchainは不要。公式情報: [firecrawl/anydoc README](https://github.com/firecrawl/anydoc#quick-start)、[firecrawl/pdf-inspector Node/CLI README](https://github.com/firecrawl/pdf-inspector/blob/main/napi/README.md)。

## 使い方

最初に全ページを検査する。

```sh
node tools/pdf-inspector.mjs "資料.pdf"
```

警告のない全文を変換する場合はanydocを優先する。

```sh
node tools/pdf-local-convert.mjs "資料.pdf" --strict --out "資料.md"
```

必要ページだけを変換する。`--pages` は1基点で、カンマと範囲を使える。この場合はページ選択非対応のanydocを避け、ローカルのpymupdf4llmまたはmupdfを使う。

```sh
node tools/pdf-local-convert.mjs "施工要領.pdf" --pages 3,7-9 --strict --out "施工要領_必要ページ.md"
```

`pdf-inspector` はページ単位で次を警告する。

- 狭い2段組: 読み順が左右で混ざる恐れがある。該当ページのMarkdownだけを原本表示と照合する。
- スキャン画像: ローカルの文字抽出対象外。CLIはページ番号を示し、`--strict` なら変換を止める。
- 白紙または広い2段組: 情報警告として残す。

範囲外ページは黙って無視せずエラーにする。出力Markdownには変換元、対象ページ、エンジン、ページ境界、検査警告を残す。AIへ渡すのは、この出力から案件に必要なページだけとする。

## 外部送信禁止

`--ocr hosted`、Nodeの `ocr: 'hosted'`、Pythonの `ocr="hosted"` は使わない。anydoc公式READMEによると、この指定はOCRが必要な場合にPDF全体をFirecrawl Parseへ送る。APIキーの有無にかかわらず禁止する。本リポジトリのCLIはこれらの引数を生成せず、外部APIも呼ばない。

## 実測と採用理由

計測記録は [X-0151 PDFローカル変換](../outputs/X-0151-pdf-local-conversion.md) に保存されている。

| 対象 | anydoc | pymupdf4llm | 結果 |
|---|---:|---:|---|
| 日本語5ページ | 0.009秒 | 約2.6秒 | 生の計測値では約274倍。表示値だけの単純除算は丸めのため約289倍になる |
| 日本語1ページ | 0.003秒 | - | anydocで変換成功 |
| 英語50ページ、約29MB | 0.19秒 | - | anydocで変換成功 |
| 表3つ、合計19行 | - | - | 数字のずれなし |

速度だけでなく、狭い2段組では両エンジンとも列混在があり、スキャン画像はanydocが `NeedsOcr` で止まる。このため「anydoc優先 + ページ単位の事前検査 + 必要ページだけ変換」を標準にする。計測は特定資料・環境の実測で、一般性能保証ではない。

