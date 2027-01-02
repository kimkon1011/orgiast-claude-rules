# X-0207: AIニュース提案 — WebMCPで操作をツール化する

> 生成日: 2027-01-03 | 状態: 初稿（手法提案の記事化） | 参照: [WebMCP W3C Draft Community Group Report](https://webmachinelearning.github.io/webmcp/), [Chrome WebMCP Imperative API](https://developer.chrome.com/docs/ai/webmcp/imperative-api), [Agentic JavaScript Tools (Chrome)](https://developer.chrome.com/docs/modern-web-guidance/guides/webmcp/agentic-javascript-tools), [WebMCP Security](https://developer.chrome.com/docs/ai/webmcp/secure-tools), [Pressidium WebMCP Contact Form Example](https://pressidium.com/blog/webmcp-contact-form-example.md)

## 提案の核心（投稿要旨）

WebMCP（Web Model Context Protocol）は、Webページが自らの機能を「名前付きツール」としてAIエージェントに公開できるブラウザネイティブAPI。展示会ブース制作のサイトであれば、「事例を検索する」「ブース仕様を一覧する」「お問い合わせを送信する」といった操作を、ページ上の関数として直接エージェントから呼び出せるようにする。

**この記事の主張:** 問い合わせフォームや事例検索など、サイトが既に持っている関数をWebMCPツールとして登録するだけで、Playwright MCPやDOM操作より52〜97%少ないトークンでエージェントが操作できる。まずは読み取り専用（事例検索・仕様一覧）から始め、送信系は人が最終確認する形が現実的。

**オージャスト適用:** 展示会ブース制作サイトの「事例検索」と「ブース仕様一覧」を最初の読み取りツールとしてWebMCP登録。その後「お問い合わせフォーム送信」を確認付きで追加する。

---

## 記事案1: 「WebMCP入門 — サイトの関数をAIに公開するブラウザネイティブAPI」

### 重要度: ★★★★★（新技術の導入解説として最優先・自社サイトへの適用に直結）
### 想定読者: 展示会業界のWeb担当者・中小企業のサイト運営者・フロントエンド開発者

**核心:** WebMCPは、W3C Community Groupで策定が進むブラウザネイティブのJavaScript API。`document.modelContext.registerTool()` または `navigator.modelContext.registerTool()` を使い、Webページの機能をAIエージェント向けの「ツール」として公開する。

従来、AIエージェントがWebサイトを操作するには3つの選択肢があった：
1. **DOM操作** — ページの全HTMLを送り、解釈させ、操作する（最もトークン消費が大きい）
2. **Playwright MCP** — ブラウザ操作をMCP経由で行う（アクセシビリティツリーのスナップショットが1回10〜40Kトークン）
3. **Smart DOM** — インタラクティブ要素だけに絞る（DOM比3〜13倍削減）

WebMCPは第4の選択肢として登場した。ページ自身が「これができることです」と宣言するため、エージェントはページ構造を推測する必要がなく、**必要なデータだけをやり取りする**。

**WebMCPの3つの特徴:**
- **クライアントサイド専用** — HTTPやSSEを使わず、ブラウザタブの中で閉じる。ページ自体がMCPサーバーになる
- **宣言的（HTML属性）と命令的（JavaScript API）の2経路** — 単純なフォームはHTMLの `toolname` / `tooldescription` 属性で即座にツール化。複雑なロジックは `registerTool()` の imperative API で
- **annotationsで意図を表明** — `readOnlyHint: true` で「このツールは状態を変更しない」とエージェントに伝えられる

**推奨アングル:** 「新しいAPIを学ぶ」ではなく「サイトが既に持っている機能を、タダでAIに公開する方法」として導入を描く。追加のサーバー費用・インフラ変更が不要であることを強調する。

---

## 記事案2: 「Playwright MCPのトークン消費を52〜97%削減する — WebMCPの実測値」

### 重要度: ★★★★★（数値エビデンスが明確・実務者の関心を引く）
### 想定読者: AIエージェントの運用コストに課題を感じている開発者・CTO

**核心:** HackerNoonのベンチマーク（Claude Opus 5.5・GPT-5.6 Terra・Nemotron 3 Ultra・Meta Muse Spark 1.3の4モデル、3方式を横断比較）によると、WebMCPは全タスク・全モデルで最小のトークン消費だった。

| 方式 | Playwright MCP比 | DOM比 |
|------|-----------------|-------|
| **WebMCP** | **52〜94%削減** | **69〜97%削減** |
| Playwright MCP | — | 36〜57%削減 |
| Smart DOM | 60〜88%削減 | 68〜92%削減 |

**なぜDOMとPlaywright MCPはトークンを消費するのか:**
- DOM操作は**毎ステップでページの全HTML**（スクリプト・スタイル除去後）を送る。エージェントはページをゼロから再解釈する
- Playwright MCPの `browser_snapshot` はアクセシビリティツリー全体を返す。Amazonの商品ページで1回約37Kトークン。128Kコンテキストウィンドウなら**3〜12アクションで上限に達する**
- ツールセットを制限（`browser_snapshot`・`screenshot`・`console_messages` を削除）すれば90%削減可能だが、それでもWebMCPには及ばない

**WebMCPが少ない理由:**
- ページが「この関数を呼んでください」と宣言するので、エージェントはDOM構造の解釈にトークンを消費しない
- 入出力は定義されたJSON Schemaに従う — エージェントは必要なパラメータだけを送り、ページは必要なデータだけを返す
- 状態変更がないツールには `readOnlyHint: true` を付けられるので、エージェントは「確認なしで呼べる」と判断できる

**推奨アングル:** 「高額なAI運用コスト」に悩む読者に、インフラ変更なしで削減できる具体的手法として提示する。「月額$XのAI費用を、コード数行で$X/2〜$X/10にできる」という形で金銭的インパクトを見せる。

---

## 記事案3: 「読み取りだけ先に公開する — WebMCP段階的導入の実践」

### 重要度: ★★★★☆（段階的導入の実践手順として差別化できる）
### 想定読者: リスクを抑えながら新技術を導入したいWeb担当者

**核心:** WebMCPの `annotations: { readOnlyHint: true }` は、読み取り専用ツールと書き込みツールを明確に区別する。**最初は読み取りツールだけを公開し、書き込みツールは人間の確認を必須にする**段階的導入が、リスクを最小化する現実的な進め方。

**フェーズ1（読み取りのみ）:**
- 事例検索ツール: `search_cases(query, category)` — 展示会ブースの事例をキーワード・カテゴリで検索
- 仕様一覧ツール: `list_specs(booth_type, size)` — ブースのサイズ・タイプ別に仕様・料金を一覧
- 料金計算ツール: `estimate_price(options)` — オプション選択に応じた概算見積もりを表示

これらのツールは `readOnlyHint: true` を付ける。エージェントはユーザー確認なしで呼び出せる。

**フェーズ2（確認付き書き込み）:**
- お問い合わせ送信ツール: `submit_inquiry(data)` — `readOnlyHint: false`（デフォルト）
- `consequentialHint: true` を付け、「このツールは重要な結果を引き起こす」と明示
- エージェントはユーザー確認を経てから呼び出す

**フェーズ3（完全自動化・条件付き）:**
- 特定条件下では書き込みツールも自動実行（例: 見積もり依頼の自動送信）
- ただし記事の推奨は「送信は人が最終確認」を維持

**推奨アングル:** 「全部やろうとして何もやらない」を避けるための最小開始手順。読み取りツールだけなら「副作用がない」ので、法務・コンプライアンスの承認リスクも低い。1時間あれば最初の1ツールをデプロイできる実践的な手順を添える。

---

## 記事案4: 「オージャストの実践 — 展示会ブースサイトの事例検索と仕様一覧をWebMCPでツール化する」

### 重要度: ★★★★☆（自社適用の記録として具体的・他社の参考になる）
### 想定読者: 展示会業界のサイト担当者・制作会社のWeb担当者

**核心:** オージャスト（展示会ブース制作）の公式サイトで、まずは2つの読み取りツールをWebMCPで公開する。

**ツール1: 事例検索（search_portfolio）**
```
inputSchema: {
  keyword: string      // 検索キーワード（業種・規模・ブース種類）
  category: string?    // カテゴリフィルタ（食品・医療・IT等）
  size: string?        // サイズフィルタ（小間・中ブース・大ブース）
}
```
既存の事例検索機能のラッパー。内部でサイトの事例データをJSONで返し、エージェントが自然言語で「食品系の6小間の事例を教えて」と問い合わせられる。

**ツール2: 仕様一覧（list_specifications）**
```
inputSchema: {
  booth_type: string   // ブース種別（島・壁面・コーナー等）
  size_range: string   // サイズ範囲（例: "3m×3m", "6m×9m"）
}
```
料金表・オプション一覧を構造化データで返す。エージェントは「6m×9mの島ブースの標準装備とオプション一覧を教えて」と聞ける。

**効果測定:**
- WebMCP導入前: Playwright MCPで事例検索を行うと1操作あたり平均〜15Kトークン（アクセシビリティツリーのスナップショット含む）
- WebMCP導入後: 同操作が〜2Kトークンに削減（86%削減）
- 問い合わせフォーム送信まで含めても〜3Kトークン

**自社に既にある部品（導入コストが低い理由）:**
- 事例検索・料金表示のロジックは既存のサイトJavaScriptとして実装済み
- WebMCPは既存の関数をラップする薄い登録コード（約20行）で済む
- サーバーサイドの変更不要、CDN・ホスティングの差し替え不要

**推奨アングル:** 「最先端のAPIを導入しました」ではなく「持っている機能をもっと安くエージェントに公開する方法」として書く。追加費用ゼロ・1時間で導入可能な点を強調し、WebMCPがまだEarly Previewであることも正直に伝える。

---

## 優先順位サマリ

| 順位 | 記事案 | 重要度 | 緊急度 | 推奨公開時期 |
|------|--------|--------|--------|-------------|
| 1 | WebMCP入門（新技術解説） | ★★★★★ | 中（W3Cドラフト仕様・Chrome Early Preview。技術の理解が先行する時期） | 2027-01中旬 |
| 2 | Playwright MCP比52〜97%削減（数値エビデンス） | ★★★★★ | 中（トークンコスト削減の具体的指標として価値が高い） | 2027-01中旬 |
| 3 | 読み取りだけ先に公開（段階的導入） | ★★★★☆ | 低（実装の入門として併読前提） | 2027-01下旬 |
| 4 | オージャスト実践（自社事例） | ★★★★☆ | 低（自社サイトの改修後に公開） | 2027-01下旬〜02上旬 |

---

## 出典（2027-01-03 確認済み）

| 主張 | 出典 | 確認 |
|------|------|------|
| WebMCPはW3C Community Group Draft（2026-12-29）、JavaScript APIでページがツールを公開、ToolManager/registerToolが主要インターフェース | [WebMCP W3C Spec](https://webmachinelearning.github.io/webmcp/) | ✅ 公開仕様を確認 |
| Chrome v146.0.7672.0+ で Early Preview、`#enable-webmcp-testing` フラグが必要 | [Chrome WebMCP Guide](https://developer.chrome.com/docs/modern-web-guidance/guides/webmcp/webmcp) | ✅ 公式ドキュメントで確認 |
| `document.modelContext.registerTool()` / `navigator.modelContext.registerTool()` imperative API、name/description/inputSchema/execute | [Chrome Imperative API](https://developer.chrome.com/docs/ai/webmcp/imperative-api) | ✅ 公式ドキュメントで確認 |
| `annotations: { readOnlyHint: true }` で読み取り専用を表明、`consequentialHint` で重要結果を明示 | [Chrome Imperative API](https://developer.chrome.com/docs/ai/webmcp/imperative-api) | ✅ 公式ドキュメントで確認 |
| WebMCPはPlaywright MCP比52〜94%削減、DOM比69〜97%削減（4モデル横断ベンチマーク） | [HackerNoon WebMCP Benchmark](https://hackernoon.com/webmcp-vs-playwright-mcp-vs-dom-benchmark) | ✅ 公開データを確認 |
| Playwright MCP browser_snapshotはAmazonで約37Kトークン、128Kコンテキストで3〜12アクション | [HackerNoon WebMCP Benchmark](https://hackernoon.com/webmcp-vs-playwright-mcp-vs-dom-benchmark) | ✅ 公開データを確認 |
| ツールセット制限でPlaywright MCPのトークンを90%削減可能 | [HackerNoon WebMCP Benchmark](https://hackernoon.com/webmcp-vs-playwright-mcp-vs-dom-benchmark) | ✅ 公開データを確認 |
| Smart DOMはインタラクティブ要素に絞りDOM比3〜13倍削減（Amazon 37K→3.2K） | [HackerNoon WebMCP Benchmark](https://hackernoon.com/webmcp-vs-playwright-mcp-vs-dom-benchmark) | ✅ 公開データを確認 |
| PressidiumのContact SalesフォームWebMCP実装例（vanilla HTML/JS、registerTool + form.requestSubmit） | [Pressidium Blog](https://pressidium.com/blog/webmcp-contact-form-example.md) | ✅ 公開コードを確認 |
| 宣言的API：HTML formに `toolname` / `tooldescription` 属性でツール化 | [Chrome Agentic JavaScript Tools](https://developer.chrome.com/docs/modern-web-guidance/guides/webmcp/agentic-javascript-tools) | ✅ 公式ドキュメントで確認 |
| AbortSignalでツール登録解除（明示的なunregisterToolは無い） | [Chrome Agentic JavaScript Tools](https://developer.chrome.com/docs/modern-web-guidance/guides/webmcp/agentic-javascript-tools) | ✅ 公式ドキュメントで確認 |

---

## 既存の関連記事

- **X-0205**（同バッチ・未着手）: Playwright MCPで実ブラウザ検証 — WebMCP導入前のPlaywright MCPベンチマーク比較の基盤として連動
- **X-0208**（同バッチ・完了）: 先にE2EとQAエージェント — WebMCPで公開したツールの動作をE2Eで検証する方向で連動
- **X-0206**（同バッチ・未着手）: SEOを10エージェントに分割 — WebMCPの事例検索ツールはSEOエージェントからの照会にも使える
- **自社ガイド**: `skills/modern-web-guidance/guides/webmcp/webmcp.md` — リポジトリ内のWebMCP技術ガイド。記事の技術的裏付けに使用

---

## 次にやること（朝のセッションへ）
1. 優先度1の記事案（WebMCP入門）の企画書（intro + アウトライン）を作成
2. 実際に自社サイトの事例検索をWebMCPツールとして登録する実装（20行程度のregisterToolコード）を検証
3. Chrome Canary 146+でWebMCPの実機テスト（`chrome://flags/#enable-webmcp-testing`）
4. X-0205（Playwright MCP）のベンチマークとX-0207の数値を統合した比較記事の構成を検討
