# AIニュース提案 [X-0253]: 重複記録 — 同一記事は X-0183 として文書化済み

**X-0253「検索結果: AI Claude Codex Gemini Grok キャッシュ 委譲 コスト削減 手順 実測」の参照先は、X-0183 として既に文書化・マージ済みのZenn記事と同一のため、新規記事は作成せず重複としてクローズした記録。**

観測日: 2026-12-27
台帳: `~/.claude/ai-news-proposals.jsonl` X-0253（2026-12-25T18:19:24Z 作成 / status: done / verdict: confirmed / adopt: true / source: fallback:openrouter）
参照記事: 「Claude Codeのコスト分析：キャッシュ有効期限が料金に与える影響を実測」Studist Tech Blog（Zenn）— https://zenn.dev/studist/articles/claude-code-prompt-cache-cost-analysis

---

## 1. 重複の確認

| 項目 | X-0253 | X-0183（既存・マージ済み） |
|------|--------|--------------------------|
| 参照記事 | 上記Zenn URL | 同一URL |
| 成果物 | なし（重複のため新規作成しない） | `research/ai-news-x0183-claude-code-prompt-cache-cost-analysis.md` |
| PR | — | PR #4630（2026-12-26T16:23Z マージ・main反映済み） |

X-0183の文書は参照記事の内容を網羅している:

- 料金体系（Sonnet 4.5基準: 基本入力$3 / 出力$15 / キャッシュ読み込み$0.30=0.1x / 5分キャッシュ作成$3.75=1.25x / 1時間キャッシュ作成$6=2x）
- `/fork` による同一条件実測（Notion書き出しフェーズ $0.49 vs $3.65 = 7.5倍 / セッション合計 $3.64 vs $6.80 / キャッシュ再利用率 97.4% → 64.5% / 差額$3.16は全額キャッシュ関連コスト）
- 5分・1時間の2種TTLと、期限切れ時に全コンテキスト再キャッシュ化が発生する挙動
- UserPromptSubmit警告フックの実装（約70行・osascriptアラートでトークン消費ゼロ・exit 2で送信ブロック・`timing-check:ignore` バイパス）
- オージャスト適用場面と推奨対策（連続実行・1時間以内完了・スキル化・専用ツール活用）

よって X-0253 は新規文書化ではなく**重複クローズ**とする（R-426: 外部台帳由来のTODOは着手前に台帳ステータスと既存成果物を先に確認する）。

## 2. 台帳サマリの誤読の補正

X-0253 の台帳 title / summary には「Claude Code・Gemini・Grok 間で同一のプロンプト前方一致を利用するキャッシュ委譲」という文言があるが、これは検索クエリ由来の混入で、参照記事にも Anthropic API の仕様にも存在しない:

- 参照記事は Claude Code 単体のプロンプトキャッシュの話題で、Codex・Gemini・Grok には触れていない（title の「Codex Gemini Grok 委譲」は検索語の残滓）
- プロンプトキャッシュは**モデル単位・ワークスペース単位で分離**されており、LLM間でキャッシュを共有・委譲する仕組みはない（Anthropic Prompt Caching ドキュメント — https://docs.anthropic.com/en/docs/build-with-claude/prompt-caching）

この補正により、今後この台帳行を読んだセッションが「LLM間キャッシュ委譲」という存在しない技術を記事化するのを防ぐ。

## 3. 補足: 現行モデルのキャッシュ読み込み単価（2026-12-27時点）

記事の数値は Sonnet 4.5 前提。現行の Claude Opus 5.6 / Sonnet 5.6 ではキャッシュ読み込みが基本入力の **0.05倍**（$0.20 / $0.10 per 100万トークン）まで下がっており、「キャッシュを切らさない」価値は記事の実測時よりさらに大きくなっている（キャッシュ書き込みは従来どおり5分TTL 1.25x / 1時間TTL 2x）。

## 4. 検証

- [x] 台帳 X-0253 の status / verdict / adopt を着手前に確認（着手前の台帳確認）
- [x] 参照記事（Zenn/Studist）を全文読み、X-0183 文書の網羅性を確認
- [x] 同一URLを参照する台帳行が X-0253 の1件のみであることを確認
- [x] PR #4630 のマージと main 反映（`git show origin/main:research/ai-news-x0183-...`）を実物確認
- [x] キャッシュ仕様（TTL・倍率・モデル分離）を Anthropic 公式ドキュメント由来の資料で裏付け
