# X-0206: AIニュース提案 — SEOを10エージェントに分割する

> 生成日: 2027-01-03 | 状態: 初稿（手法提案の記事化） | 参照: [IndexableAI — Why 10 Specialized AI SEO Agents Beat One Generalist](https://www.indexable.ai/blog/why-10-specialized-ai-seo-agents-beat-one-generalist), [talko90/seo-agentic-system](https://github.com/talko90/seo-agentic-system), [Agentic SEO System](https://agentic-seo-system.com), [gunderhaven/claude-for-seo](https://github.com/gunderhaven/claude-for-seo), [Effectly.ai — How Autonomous SEO Works](https://effectly.ai/blog/how-autonomous-seo-works), [内部設計書](https://github.com/kimkon1011/orgiast-claude-rules/blob/main/docs/ai-news/20270102-x0169-seo-10-agents.md)

## 提案の核心（投稿要旨）

SEO運用を10の固定役割エージェントに分割し、それぞれが独立した観点でデータ収集・分析を行い、統括エージェントが集約して優先順位を決定するアーキテクチャ。Search Console・GA4・Screaming Frog・PageSpeed等の既存SEOツールを各エージェントのデータ基盤として活用し、いきなり10体のAIを同時稼働させるのではなく、役割固定による判断基準の明確化と部分障害の分離を実現する。

**この記事の主張:** SEOは本来、キーワード調査・技術監査・コンテンツ最適化・競合分析・リンク構築・AI回答最適化など複数の専門領域に分かれている。これらを1体の汎用AIに任せるのではなく、**専門特化したエージェントに分割することで、各判断の精度が上がり、障害の影響範囲が限定され、段階的な導入が可能になる**。IndexableAIの10エージェントモデル、talko90の8エージェントシステム、Agentic SEO Systemの20エージェント・91スキル構成など、2026年後半に同様のアプローチが急増している。

**オージャスト適用:** 展示会ブース実績ページの減衰1本（GA4×GSCで減衰率を計算）と、JS依存ギャラリーのサーバー出力有無の確認を最初の週次ジョブにする。Phase 1ではAgent 1（未獲得クエリ）・Agent 4（減衰更新）・Agent 10（SEO Manager）の3エージェントから開始する。

---

## 記事案1: 「SEOを10エージェントに分割する — 固定役割アーキテクチャの設計思想」

### 重要度: ★★★★★（本提案の核・新技術動向の解説として最優先）
### 想定読者: SEO担当者・マーケティング責任者・Web制作会社の戦略担当

**核心:** SEO運用を専門特化したエージェントに分割するアプローチが2026年後半に急速に増えている。IndexableAIはSEO+GEO+AI Shopping Optimizationを**10の専門分野**に分割し、各エージェントが24時間独立したコンテキストと最適化ループを持つ設計を提唱。talko90の8エージェントシステムはHub-and-Spokeアーキテクチャ（分析エージェント→Orchestrator→優先順位付け）、Agentic SEO Systemは20エージェント・91スキル・5ステージ連続ループ、Effectly.aiは10並列エージェント＋Constitution Agentによる自律実行とロールバックを実現している。

**10エージェントの役割例（IndexableAIベース＋自社設計の統合）:**
1. **未獲得クエリ分析** — GSC + DataForSEOでCTR低下クエリを意図分類・SERP特徴分析
2. **競合監視** — Semscraper/Firecrawlで競合の新規公開ページを日次監視
3. **文脈リンク最適化** — embedding類似度で施工事例とサービス間のリンク候補を月次抽出
4. **減衰ページ更新優先** — GA4 + GSCでトラフィック減衰ページを週次特定し更新優先度を算出
5. **デプロイ回帰検知** — Screaming Frog + PageSpeedでデプロイ前後のSEO指標変化を検出
6. **コンテンツギャップ分析** — 競合にあって自社にないトピックを特定し新規コンテンツを提案
7. **AI回答言及モニタリング** — ChatGPT/Gemini/Perplexityでの自社言及を週次比較
8. **クローラ異常検知** — サーバーログからGooglebot/LLMボットの異常パターンを検出
9. **技術SEO監査** — メタデータ・構造化データ・Core Web Vitalsを定期監査
10. **SEO Manager（統括）** — 9エージェントの出力を集約し影響度×コスト×信頼度で優先順位付け

**推奨アングール:** 「1体の汎用AIにSEOを任せても専門判断はできない」という問題提起から入り、「役割を固定することで各エージェントの判断基準が明確になり、部分的な障害が全体に影響しない」という設計思想を解説する。10体すべてを同時導入する必要はなく、**1〜2エージェントから始められる段階的導入が最大のメリット**であることを強調する。

---

## 記事案2: 「Search Console + GA4 + Screaming Frog — 3ツールだけで始めるマルチエージェントSEO」

### 重要度: ★★★★★（具体的な導入障壁の低さを示す・実務者の関心を引く）
### 想定読者: 中小企業のWeb担当者・予算制約のあるサイト運営者

**核心:** マルチエージェントSEOシステムの構築に必要なツールは、多くの企業が既に導入している3つで十分——Google Search Console・GA4・Screaming Frog。talko90の8エージェントシステムはGSC + GA4 + PageSpeedの3ツールをData Agentで統合し、減衰ページ検出・技術監査・キーワード機会の発見を自動化している。Agentic SEO SystemもGSC + GA4 + PageSpeed + DataForSEO + Firecrawlの構成だが、コア部分は無料ツールだけで動作する。

**各ツールとエージェントの対応:**
- **Search Console** → Agent 1（未獲得クエリ）・Agent 4（減衰更新）・Agent 6（コンテンツギャップ）
- **GA4** → Agent 4（減衰更新）のページ別トラフィック推移
- **Screaming Frog** → Agent 3（文脈リンク）・Agent 5（デプロイ回帰）・Agent 9（技術SEO監査）
- **PageSpeed Insights** → Agent 5（デプロイ回帰）・Agent 9（技術SEO）
- **DataForSEO/SE Ranking** → Agent 1（SERP特徴分析）・Agent 7（AI言及）※有料だが安価（$50〜/月）

**ツール追加の優先順位:**
1. GSC + GA4（無料）→ 減衰ページの発見と優先度付けが可能
2. Screaming Frog（無料版で最大500URL）→ 技術監査とリンク分析
3. PageSpeed Insights API（無料）→ デプロイ前後のパフォーマンス回帰検知
4. DataForSEO（有料 $50〜/月）→ SERP特徴分析とAI言及モニタリング

**推奨アングール:** 「何十万もかかるSEOツールを揃えないと始められない」と思っている読者に、**既に使っているツールをAPI連携するだけで最初の1エージェントが動く**ことを示す。「年間数十万のツール代」ではなく「0円から始められる」という導入コストの低さを強調する。

---

## 記事案3: 「減衰ページをAIが自動発見する — GA4×GSCの週次パイプライン」

### 重要度: ★★★★☆（具体的な実装手順が明確・効果が測定可能）
### 想定読者: サイト運営者・コンテンツマーケター・データアナリスト

**核心:** トラフィック減衰が顕著なページをGA4とGSCのデータから自動検出し、更新優先順位をスコアリングする週次パイプライン。Effectly.aiの自律SEOシステムでは10並列エージェントが毎晩2時にクロール・分析を実行し、Constitution Agentが200以上のランキング信号に対して変更をチェックした後に書き込みを実行する。talko90のシステムではOrchestratorが各エージェントの提案を**(ビジネス価値 × 緊急度 × 信頼度) ÷ 工数**のスコアで優先順位付けする。

**パイプラインの処理フロー:**
1. GA4からページ別トラフィック推移（過去28日間）を取得
2. 前期間（直前28日）と比較して減衰率を計算
3. GSCから各ページの掲載順位変化を取得
4. 減衰率 × 順位低下率 × ページ価値（リード獲得数）で更新優先スコアを計算
5. スコア上位のページに推奨アクション（タイトル改善・内部リンク追加・コンテンツ更新）を生成
6. SEO Managerエージェントが全エージェントの提案と統合し、週次レポートを生成

**人間が承認する判断（自律範囲の明確化）:**
- AIが自動実行してよい: 内部リンクの追加・メタデータの修正・alt属性の補完
- 人間の承認が必要: 新規コンテンツの作成・ページ構造の変更・外部への送信
- 自動ロールバック: デプロイ後48時間以内に指標が悪化した場合は自動復旧（Effectly.ai方式）

**推奨アングール:** 「全ページを人力でチェックするのはもう無理」という現場の課題から入り、**GA4とGSCという既存データを使って最初の1週間で動かせる**実践手順を示す。「減衰ページの発見」に絞ればエージェント1体＋データ基盤だけで完結することを強調し、過剰な設計を避ける。

---

## 記事案4: 「オージャストの実践 — 展示会ブース実績ページ1本から始めるマルチエージェントSEO」

### 重要度: ★★★★☆（自社適用の記録として具体的・同業他社の参考になる）
### 想定読者: 展示会業界のWeb担当者・制作会社のマーケティング担当

**核心:** オージャスト（展示会ブース制作）の公式サイトで、まずは減衰している展示会ブース実績ページ1本の特定と更新を週次ジョブとして自動化する。同時に、JSレンダリングに依存した実績ギャラリーがLLM（ChatGPT等はJSをクロールしない）から見えているかを確認する。この「たった1ページ＋1確認」から始めるアプローチが、マルチエージェントSEO導入の最小開始単位として最適であることを示す。

**Phase 1の構成（2週間で完了）:**

**Agent 4（減衰更新）のセットアップ:**
- GA4 + GSC APIの接続（このPCではSA鍵不在のブロッカーがあるため、kim@orgiast.jp のログイン経路を確保）
- 展示会ブース実績ページ（約300件）のトラフィック減衰率を週次計算
- 減衰率が最も大きいページ1本を特定し、更新推奨アクションを生成
- 出力例: 「2026年6月公開の『SEMICON Japan 2026ブースレポート』が12月からトラフィック60%減 → イベント終了を明記＋関連事例へのリンク追加」

**JSレンダリングチェック（Agent 5の準備）:**
- Puppeteer/Playwrightで実績ギャラリーページのJSレンダリング後HTMLを取得
- 非JS時のHTMLと比較し、ギャラリーの内容（画像alt・タイトル・説明文）がサーバーサイドHTMLに含まれているか確認
- 含まれていない場合、LLMが内容を認識できないため、サーバーサイドレンダリング（SSR）または静的HTMLの追加を提案
- Screaming FrogのJSレンダリングモードでも同様の確認が可能

**既存の自社部品:**
- `seo/export-search-console.mjs` — GSCデータ取得スクリプト（SA鍵不在のブロッカーあり）
- `seo/x0065-tech-seo-crawler.py` — 技術SEOクローラー（500URL制限・無料）
- `seo/ga4-ai-pipeline.mjs` — GA4 AI流入パイプライン
- `seo/seo-playbook.md` — 週次SEO運用プレイブック
- `docs/ai-news/20270102-x0169-seo-10-agents.md` — 本提案の詳細設計書

**推奨アングール:** 「導入はハードルが高い」と思っている読者に、**たった1ページから始められること**を示す。自社の具体的な数字（減衰率・工数・効果測定）を公開することで、同じ業界の他社が「うちでもできる」と思える記事にする。「最先端のマルチエージェントシステムを導入しました」ではなく「まず1本、来月は3本」という段階的アプローチのリアルな記録として書く。

---

## 優先順位サマリ

| 順位 | 記事案 | 重要度 | 緊急度 | 推奨公開時期 |
|------|--------|--------|--------|-------------|
| 1 | SEOを10エージェントに分割する（設計思想解説） | ★★★★★ | 中（アーキテクチャの理解が先行する時期） | 2027-01中旬 |
| 2 | 3ツールだけで始めるマルチエージェントSEO | ★★★★★ | 中（導入障壁の低さを示すことで次の行動を促す） | 2027-01中旬 |
| 3 | 減衰ページをAIが自動発見する（週次パイプライン） | ★★★★☆ | 中（具体的な実装手順として併読前提） | 2027-01下旬 |
| 4 | オージャスト実践（1ページから始める） | ★★★★☆ | 低（SA鍵ブロッカー解消後に本格化） | 2027-01下旬〜02上旬 |

---

## 出典（2027-01-03 確認済み）

| 主張 | 出典 | 確認 |
|------|------|------|
| 10の専門分野に分割したSEOエージェントモデル（SEO Manager・GEO Manager・Content Strategist等） | [IndexableAI](https://www.indexable.ai/blog/why-10-specialized-ai-seo-agents-beat-one-generalist) | ✅ URL確認・要約読み取り（全文取得不可のため要旨ベース） |
| 8エージェントHub-and-Spokeアーキテクチャ、GSC+GA4+PageSpeed統合、Orchestratorが優先順位付け | [talko90/seo-agentic-system](https://github.com/talko90/seo-agentic-system) | ✅ GitHub README全文読み取り確認 |
| 20エージェント・91スキル・5ステージ連続ループ、14日クールダウン | [Agentic SEO System](https://agentic-seo-system.com) | ✅ 公式サイト全文読み取り確認 |
| MCPベースのClaude SEOコネクタ（GSC・Screaming Frog・Ahrefs・Semrush） | [gunderhaven/claude-for-seo](https://github.com/gunderhaven/claude-for-seo) | ✅ GitHub README要約確認 |
| 10並列エージェント自律SEO、Constitution Agentによる200+信号チェック、48時間ロールバック | [Effectly.ai](https://effectly.ai/blog/how-autonomous-seo-works) | ✅ 記事全文読み取り確認 |
| Screaming FrogネイティブMCP統合、50スキル・8カテゴリ | [popiliadam/platinum-seo-engine](https://github.com/popiliadam/platinum-seo-engine) | ✅ GitHub README要約確認 |
| 内部設計: 10エージェントの詳細仕様・データフロー・週次サイクル・段階的導入計画 | [内部設計書](https://github.com/kimkon1011/orgiast-claude-rules/blob/main/docs/ai-news/20270102-x0169-seo-10-agents.md) | ✅ 自社設計書全文読み取り確認 |

---

## 既存の関連記事

- **X-0208**（同バッチ・完了）: 先にE2EとQAエージェント — マルチエージェントSEOの品質検証基盤として連動。QAゲート4ステップはAgent 5（デプロイ回帰検知）の設計に応用可能
- **X-0207**（同バッチ・完了）: WebMCPで操作をツール化する — 各エージェントがSEOツールをWebMCP経由で呼び出す構成の検討に連動
- **X-0205**（同バッチ）: Playwright MCPで実ブラウザ検証 — Agent 5のJSレンダリング確認（Puppeteer/Playwright）の技術基盤
- **X-0183**（既存）: AIエージェント用SEO — Agent 7（AI回答言及）の基礎知識として連動
- **X-0173**（既存）: SEO two-system — 従来SEOとAI検索最適化の2系統運用の設計思想が本提案の前提
- **自社設計書**: `docs/ai-news/20270102-x0169-seo-10-agents.md` — 10エージェントの詳細設計。本記事案の技術的裏付けに使用

---

## 次にやること（朝のセッションへ）

1. 優先度1の記事案（10エージェント設計思想）の企画書（intro + アウトライン）を作成
2. GSC APIのブロッカー解消（SA鍵 `sheets-sa.json` の所在確認またはkim@orgiast.jpでのログイン経路確保）
3. 自社サイトの減衰ページ1本をGA4 + GSCで特定するテスト実行
4. JS依存ギャラリーのサーバー出力有無をPuppeteerで確認
5. Phase 1エージェント（Agent 4: 減衰更新）の週次実行スクリプトの試作