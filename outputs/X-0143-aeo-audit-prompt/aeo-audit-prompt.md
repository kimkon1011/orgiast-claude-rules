# AEO監査プロンプト（LLM最適化用）

> **出典:** InternetMonkeez AEO Page Audit / ObserviX AI検索最適化プロンプト / OpenAEO の手法を統合  
> **対象:** 株式会社オージャスト公式サイト + Re:ブース  
> **更新:** 2026-12-15

---

## プロンプト全文（コピペ用）

以下のプロンプトをChatGPT、Claude、Gemini、Perplexityなどに貼り付け、`{URL}` を監査対象のページURLに置き換えて実行する。

### プロンプト：AEO Page Audit — LLM視点の10シグナル評価

```
You are an Answer Engine Optimization auditor. Read the page at {URL} and grade it 0-10 on each of these signals from an LLM's perspective — whether the page would be extracted, quoted, and cited by AI answer engines.

For each score below 8, give a one-sentence fix.

1. **Direct answer in first 200 words** — Does the page state a direct, self-contained answer to the searcher's question within the first ~200 words of visible text? (Not navigation, not intro fluff.)

2. **Question-based H1/H2s** — Are the headings framed as questions a buyer would ask? (e.g. "How much does it cost?" not "Pricing")

3. **FAQPage or HowTo schema present** — Is structured data (JSON-LD) with FAQPage or HowTo type present on the page?

4. **Article/BlogPosting schema with author + dates** — For content pages, is Article or BlogPosting schema present with author name and published/modified dates?

5. **Speakable markup** — Is Speakable structured data present (schema.org/Speakable) to mark sections that can be read aloud?

6. **Extractable stats and numbers** — Are concrete statistics, prices, percentages, or data points present in plain text that an LLM can extract and cite?

7. **Entity signals (Organization, Person, sameAs)** — Are entity schemas (Organization, Person) present with sameAs references to authoritative external profiles?

8. **Internal links to related answers** — Does the page link internally to other pages that answer related follow-up questions?

9. **External citations to authoritative sources** — Does the page cite external authoritative sources (research, government data, industry standards)?

10. **Freshness / dateModified** — Is the last modified date visible on the page or in schema markup?

Return the results as a markdown table with columns: Signal (1-10), Score (0-10), Fix (if <8).
```

### プロンプト2：AEO Site Check — 技術的アクセス性監査

```
You are an AEO technical auditor. Check {URL} for the following technical signals and report pass/fail for each:

1. **robots.txt AI crawler permissions** — Are OAI-SearchBot, ChatGPT-User, PerplexityBot, ClaudeBot, Google-Extended explicitly allowed?
2. **llms.txt presence** — Does the site serve a /llms.txt file?
3. **SSR HTML content** — Is key content (pricing, services, contact) present in the initial HTML, not loaded by JavaScript?
4. **Viewport meta tag** — Is the viewport set correctly for mobile?
5. **Canonical URL** — Is a canonical tag present and correct?
6. **Sitemap reference** — Is a sitemap referenced in robots.txt?
7. **HTTP status** — Does the page return 200 OK?
8. **Page speed (perceived)** — Is the page reasonably lightweight?

Return as a markdown table with: Check, Pass/Fail, Notes.
```

### プロンプト3：AEO Content Coverage — AI引用可能性分析

```
You are an AEO content strategist. For the website at {DOMAIN}, analyze:

1. **Buyer prompt coverage** — List 10 prompts a potential buyer might ask an AI about this company's services. For each, assess whether the site's content would be cited (Yes/Partial/No).
2. **Direct answer readiness** — Does the homepage's first 2-4 sentences directly answer "what does this company do?"
3. **Comparison readiness** — Does the site have content that helps an AI compare this company against competitors?
4. **Price transparency** — Are prices or price ranges mentioned in crawlable text?
5. **Unique data** — Does the site contain proprietary data, case studies, or original research that an AI would want to cite?

Return findings as a markdown table with: Question, Coverage, Gap, Priority (High/Medium/Low).
```

---

## 使用方法

1. 監査したいページのURLを `{URL}` に代入
2. プロンプトをLLM（ChatGPT / Claude / Gemini / Perplexity）に貼り付け
3. 出力されたスコアと改善案を確認
4. スコア8未満の項目を優先的に修正
5. 月次で再実行し、改善を追跡

## 対象サイト

| サイト | URL | 用途 |
|--------|-----|------|
| 株式会社オージャスト 公式 | https://www.orgiast.jp | コーポレート・展示会ブース制作・社内イベント |
| Re:ブース | https://rebooth.co.jp | 再利用型展示会ブース特化サイト |
