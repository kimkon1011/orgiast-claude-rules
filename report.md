# X-0059 自律型サイト改善ループ 監査CLI — 作業報告（2026-12-12）

## 変更内容
- `tools/autonomous-site-dev.mjs`（ESM・外部依存ゼロ・Node標準のみ。実装は Codex、apply_patch で編集）
  - CLI: `--site <dir|.html> [--out] [--json] [--suggest] [--provider]`
  - HTML を再帰監査（node_modules / .git 除外）。検査ルール: lang・viewport・title（欠落/10〜60字）・description（欠落/50〜160字）・h1 個数・img alt・og:title・og:image・CTA
  - スコア: high15 / medium8 / low3 を減点（下限0）、全体はページ平均
  - 出力: Markdown（既定）／JSON `{score, pages:[{page,score,findings}], suggestions}`
  - `--suggest`: `tools/llm-ask.mjs` を `process.execPath` + shell:false で呼出。既定 gemini、失敗時 groq→deepseek、全滅でも exit 0（「LLM提案: 全プロバイダ失敗」）
  - provider は許可リスト gemini/groq/deepseek/kimi/openrouter のみ。それ以外は exit 2
  - 禁止された検査語・禁止モデル接頭辞はソースに一切含まない
  - export: auditHtml, scorePage, collectHtmlFiles, buildSuggestPrompt, requestSuggestions, renderMarkdown, main。直接実行判定は既存慣例の `isEntry(import.meta.url)`、main は終了コードを返す
- `tools/autonomous-site-dev.test.mjs`: 仕様のテスト項目をすべて含む 13 件

## テスト
`node --test tools/autonomous-site-dev.test.mjs`（Windows で実行）→ **tests 13 / pass 13 / fail 0**

## CLI 検証（os.tmpdir の一時サイト: 良いページ・悪いページ・node_modules 内ダミー）
| 検証 | 結果 |
|---|---|
| `--site <一時サイト> --json` | exit 0、JSON 解析成功、score=52.5 |
| 良いページ index.html | score 100、指摘 0 |
| 悪いページ sub/bad.html | score 5、9 ルールすべて検出 |
| node_modules 除外 | 対象 2 ページのみ（node_modules は除外） |
| `--provider foo` | exit 2 |
| 存在しない `--site` | exit 2 |
| ソース中の禁止語 | 0 件 |

## 変更ファイルが2つだけであることの確認
`git status --short` / `git diff --stat` で変更 (M) は `tools/autonomous-site-dev.mjs` と `tools/autonomous-site-dev.test.mjs` の 2 件のみ（222 行追加 / 840 行削除）。既存の未追跡ファイル（??）は一切触っていない。git commit / push はしていない。
※ REPORT.md と DONE.txt は依頼で指定された報告用ファイル。
