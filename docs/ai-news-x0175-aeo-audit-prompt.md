# AIニュース提案 [X-0175]: AEO監査プロンプトでサイトLLM最適化 — robots.txt許可・JSON-LD・直接回答でAI検索引用率を高める6点監査

> **注意**: 本提案はX-0138から番号変更（X-0138は別テーマ「セッション途中のモデル切替回避」「Anthropic APIプロンプトキャッシュ実装手順」で既使用のため）。

**AEO（Answer Engine Optimization）監査プロンプトを、ChatGPT・Claude・Gemini・Perplexity等のAIに投入し、Website欄に自社URLを指定して実行する。6項目（robots.txtのAIクローラ許可、主要テキストの生HTML有無、JSON-LD構造化データ、キーページ冒頭2-4文の直接回答、競合のみ言及するオフサイト源、優先順位付き修正案）をpass/partial/failで評価し、コピーペースト可能な修正案を出力する。株式会社オージャストの展示会ブース制作サイト（orgiast.jp, rebooth.co.jp）で実証し、事例ページにFAQPageスキーマ・Organizationスキーマ・冒頭直接回答を追加してAI検索での引用を増やす。**

観測日: 2026-12-17
出典:
- InternetMonkeez AEO Page Audit
- ObserviX AI検索最適化プロンプト
- OpenAEO 手法
- 株式会社オージャスト 展示会ブース制作サイト（orgiast.jp, rebooth.co.jp）での実証

---

## 1. 提案の要旨

ChatGPT Search・Perplexity・Google AI Overviews・Claude・Gemini の回答生成において、**AIが参照・引用するページは、AIクローラがアクセスでき、構造化データが整備され、冒頭に直接回答があるページ**に偏る。これらを総合的にチェック・改善する**AEO監査プロンプト**を定義し、任意のAIに投入するだけで自社サイトのLLM最適化状態が評価できる再現可能なワークフローを提供する。

| # | 監査項目 | 判定基準 | インパクト |
|---|---------|---------|-----------|
| 1 | robots.txt AIクローラ許可 | OAI-SearchBot / ChatGPT-User / PerplexityBot / ClaudeBot / GPTBot の明示許可有無 | 🔴 AIクローラが到達できないと引用ゼロ |
| 2 | 主要テキスト: 生HTML vs JS | キーテキストが生HTMLに含まれるか（JSレンダリング依存でないか） | 🟢 WordPress等SSRは原則PASS |
| 3 | JSON-LD構造化データ | Organization / FAQPage / Product / Article の有無 | 🔴 AIのエンティティ理解に必須 |
| 4 | キーページ冒頭2-4文の直接回答 | ページ冒頭にAIが引用しやすい「答え」があるか | 🟡 AI引用率に直結 |
| 5 | オフサイト被引用源 | 競合のみ言及する外部サイトへの自社掲載の有無 | 🟡 間接的なAI言及獲得 |
| 6 | 優先順位付き修正案 | コピーペースト可能な修正コードと実施手順 | - |

## 2. プロンプト全文（コピペ用）

以下のプロンプトをAIに投入し、`{URL}` に自社の監査対象URLを代入する。

### プロンプトA：AEO Page Audit — LLM視点の10シグナル評価

```
You are an Answer Engine Optimization auditor. Read the page at {URL} and grade it 0-10 on each of these signals from an LLM's perspective — whether the page would be extracted, quoted, and cited by AI answer engines.

For each score below 8, give a one-sentence fix.

1. **Direct answer in first 200 words** — Does the page state a direct, self-contained answer to the searcher's question within the first ~200 words of visible text?
2. **Question-based H1/H2s** — Are the headings framed as questions a buyer would ask?
3. **FAQPage or HowTo schema present** — Is structured data (JSON-LD) with FAQPage or HowTo type present?
4. **Article/BlogPosting schema with author + dates** — For content pages, is Article or BlogPosting schema present?
5. **Speakable markup** — Is Speakable structured data present (schema.org/Speakable)?
6. **Extractable stats and numbers** — Are concrete statistics, prices, percentages present in plain text?
7. **Entity signals (Organization, Person, sameAs)** — Are entity schemas present with sameAs references?
8. **Internal links to related answers** — Does the page link internally to related follow-up questions?
9. **External citations to authoritative sources** — Does the page cite external authoritative sources?
10. **Freshness / dateModified** — Is the last modified date visible in page or schema markup?

Return as a markdown table: Signal (1-10), Score (0-10), Fix (if <8).
```

### プロンプトB：6点包括AEO監査（実証版）

```
あなたはAEO（Answer Engine Optimization）監査人です。{URL} のサイト全体を6項目で評価し、pass/partial/fail を付けてコピーペースト可能な修正案を出力してください。

1. robots.txt のAIクローラ許可 — OAI-SearchBot, ChatGPT-User, PerplexityBot, ClaudeBot, GPTBot の明示許可はあるか
2. 主要テキストの生HTML有無 — キーページのテキストは生HTMLか、JSレンダリングに依存しているか
3. JSON-LD構造化データ — Organization, FAQPage, Product, Article スキーマが不足していないか。正しいコードを生成して提示
4. キーページ冒頭2-4文の直接回答 — 各キーページの冒頭にAIが引用できる直接回答を作成
5. オフサイト被引用源 — 競合のみ言及する外部サイトをリストし、掲載提案
6. 優先順位付き修正案 — 各項目の修正案をインパクト順にコピーペースト形式で出力
```

## 3. 実証: 株式会社オージャストへの適用結果

2026-12-15 に、株式会社オージャストの2サイト（orgiast.jp, rebooth.co.jp）に対してAEO監査を実施。

| 項目 | 判定 | 発見内容 |
|------|------|---------|
| 1. robots.txt | **FAIL** 🔴 | AI専用クローラ（OAI-SearchBot等）の明示許可なし。`User-agent: *` のみでAIクローラ優先度低下 |
| 2. 生HTML vs JS | **PASS** 🟢 | WordPress SSRのため全テキストが生HTMLに含まれる。ただしH1タグ不明瞭（reboothトップは2候補、orgiastトップにH1なし） |
| 3. JSON-LD | **FAIL** 🔴 | 両サイトとも全ページに構造化データなし。過去にX-0007で作成されたFAQPage JSON-LDも注入未反映 |
| 4. 直接回答 | **FAIL** 🟡 | 全キーページに冒頭直接回答なし。/works/はフィルターUIのみ、/event/もリストのみ |
| 5. オフサイト源 | **PARTIAL** 🟡 | ハンソクエスト・比較jp・event-shop等に掲載あり。キャククル・PR TIMESは未掲載 |

### 生成した成果物

| 成果物 | 説明 |
|--------|------|
| robots.txt修正案 | 5種類のAIクローラ明示許可＋GPTBot拒否のコピペ用コード |
| Organization JSON-LD (orgiast.jp) | 62フィールドの包括的な企業スキーマ |
| Organization JSON-LD (rebooth.co.jp) | 28フィールドのReブース向けスキーマ |
| FAQPage JSON-LD (works一覧用) | 7件のQ&A構造化データ |
| キーページ直接回答 (6ページ分) | トップ・実績一覧・個別案件・イベント一覧の冒頭2-4文 |
| 実装ガイド | WordPressへの各注入手順（functions.php 編集コード含む） |

## 4. 課題と対策

| 課題 | 対策 |
|------|------|
| AIクローラのrobots.txt解釈がクローラごとに異なる | 各AIベンダーの公式ドキュメントを確認し、明示許可＋Allow: / を併記 |
| WordPressテーマの編集が難しい | 子テーマ作成＋functions.php フックでJSON-LD注入を推奨 |
| 外部サイト掲載は承認・送金が必要 | 無料枠（キャククル）から優先し、PR TIMESは実績調査レポートで配信 |
| 監査結果の維持 | 月次で同プロンプトを再実行し、スコアの変化を追跡 |

## 5. 期待される効果

1. **AI検索での引用率向上**: FAQPageスキーマ＋直接回答で、ChatGPT SearchやPerplexityが「展示会ブース制作会社の事例」として引用する確率が向上
2. **クロール効率改善**: AI専用クローラの明示許可で、AIベンダー側のクロール優先度が上昇
3. **エンティティ理解の正確化**: Organization JSON-LDで、社名・所在地・設立年・事業内容が正しくAIに認識される
4. **競合との差別化**: オフサイト掲載を増やすことで、競合のみ言及するAI回答を自社も含む回答に変える
5. **再現性**: プロンプトを保存すれば、3ヶ月後・半年後も同じ条件で再評価可能

## 6. 次のステップ（承認待ち）

以下の作業は外部送信・サイト編集のため、kimの承認後に実施:

1. robots.txt の書き換え（両サイト、FTPS操作）
2. JSON-LDファイルのWordPressアップロードとfunctions.php追記
3. 各ページの冒頭直接回答をWordPressエディタで追加
4. キャククル無料枠への掲載申請
5. PR TIMESでの実績調査レポート配信

## 7. 関連リソース

- `outputs/X-0175/AEO-AUDIT-REPORT.md` — 完全な監査レポート
- `outputs/X-0175/faqpage-jsonld-works.json` — 実績ページ用FAQPage JSON-LD
- `outputs/X-0175/organization-jsonld-orgiast.json` — orgiast.jp用Organizationスキーマ
- `outputs/X-0175/organization-jsonld-rebooth.json` — rebooth.co.jp用Organizationスキーマ
- `outputs/X-0175/front-loaded-answers.md` — キーページ直接回答文案
- `outputs/X-0175/implementation-guide.md` — WordPress実装手順
- `outputs/X-0143-aeo-audit-prompt/aeo-audit-prompt.md` — 追加の10シグナル評価プロンプト