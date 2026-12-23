# human-ask / cost-improve CI 修正報告（2026-12-20）

## 結論

- `human-ask-ticket.test.mjs` 13番の403は、チケット検証の退行ではなくテスト前提の期限切れだった。
- `UNBACKED_CLAIM_GATE` は 2026-12-19 21:00 JST 以降、証跡のない進行・完了表現を `UNBACKED_CLAIM` で止める設計である。テストの成功ケースは有効なチケットと承認を付けていたが、本文に証跡が無かったため403になった。
- ゲートやアサーションは緩めず、成功ケースの承認済み全文へ `[証跡: order-018#human-ask-gateway-test]` を加えた。チケットの `kimApproval.approvedText` と実送信本文は同一のままなので、チケット・承認・証跡の全条件を検証する。
- `cost-improve-loop.test.mjs:1306` の `Error: run failed` は、`runEntry` が本体例外時に終了コード1を設定することを確認するテストが意図的に投げる例外で、現行 `origin/main` ではテスト75件すべて pass した。実装不具合ではないため変更していない。

## 変更

- `tools/human-ask-ticket.test.mjs`: gateway 成功ケースを、時限有効化後の全ゲートを満たす有効な本文へ更新。
- 実スプレッドシート・実メール・実Beeperへの送信は行っていない。

## 検証

- `node --test tools/human-ask-ticket.test.mjs` → 31 pass / 0 fail
- `node --test tools/cost-improve-loop.test.mjs` → 75 pass / 0 fail
- `node --test tools/beeper-gateway.test.mjs` → 12 pass / 0 fail

---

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
