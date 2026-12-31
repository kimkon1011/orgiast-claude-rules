# AIニュース提案 [X-0103]: AEO可視性確認の8ステップ — AI検索における自社引用の出現状況を全方位で測定する

**ChatGPT、Google AI Overviews/AI Mode、Bing Copilot、Perplexity、Gemini、Claude — 主要AI検索エンジンでの自社引用と可視性を8つのステップで体系的に測定する。変更前にベースラインを取り、改善後の効果を比較するための実践的手順を提供。**

観測日: 2026-12-17
出典: ChatGPT Business Dashboard / Google Search Console ヘルプ / Bing Webmaster Tools ドキュメント / Microsoft Clarity ドキュメント / GA4 ヘルプ / 業界プラクティス

---

## 1. 概要

AI検索エンジン（ChatGPT、Gemini、Perplexity、Copilot、Claude）が回答に自社サイトを引用する頻度・文脈を可視化する「AEO（Answer Engine Optimization）」は、2026年現在、まだ統一された測定手法が確立していない。Google・Bing・OpenAI・Microsoftの各社が異なる指標を提供しており、それらを統合して初めて全体像が見える。

本提案では、以下の8ステップでAI検索における自社の可視性を全方位から測定し、改善前のベースラインとして記録する実践手順を提供する。各ステップに所要時間の目安（初回のみ／定期）と必要なアクセス権限を明記する。

---

## 2. 8ステップ詳細

### Step 1: ChatGPT Business Dashboard — リンク頻度の確認（初回30分／月次15分）

**目的**: ChatGPT（Free/Plus/Team/Enterprise）の回答に自社サイトのリンクが何回表示されたかを計測する。

**手順**:
1. [ChatGPT Business Dashboard](https://business.chatgpt.com/dashboard) にアクセスし、ドメインをClaim（未Claimの場合）
2. 「Citations」または「Linked domain mentions」タブで、自社ドメインのリンク表示回数を確認
3. 名前言及のみ（リンクなし）はカウントしない。**リンクが付いているものだけ**が実際のトラフィックに寄与する
4. 期間（月次・週次）でフィルタリングし、推移を記録
5. 競合ドメインの表示回数と比較できる場合は記録

**必要な権限**: ChatGPT Businessアカウント（Team以上が望ましい。Free/Plusはダッシュボード機能が限定される）

### Step 2: Google Search Console — AI Overviews / AI Mode の出現確認（初回15分／週次5分）

**目的**: Google検索のAI Overviews（旧SGE）とAI Mode（2025年後半登場）で自社リンクが表示されることを確認する。

**手順**:
1. Google Search Console にアクセス → 左メニュー「Performance」→「Search results」
2. 上部フィルターから「Generative AI」タブを選択
3. AI Overviews と AI Mode のインプレッション・クリック・CTR を確認
4. クエリ別の詳細表示で、自社が引用されるクエリのパターンを分析
5. スクリーンショットまたはCSVエクスポートでベースラインを保存

**必要な権限**: Search Consoleのサイトオーナーまたはフル権限ユーザー

### Step 3: Search Console Insights — AI Overviews のシェア確認（初回10分／週次5分）

**目的**: GSC Insights の「生成AI」カードで、AI Overviews での自社インプレッションシェアを確認する。

**手順**:
1. Search Console → 「Insights」タブ
2. 「Generative AI」カード（存在する場合）を開く
3. インプレッションシェア（AI回答に自社リンクが含まれる割合）を確認
4. クエリグループ別のシェア一覧を記録（上位・上昇中・下降中）
5. インプレッションシェア0〜20%（劣位）のグループを特定

**注意**: GSC Insights の生成AIデータは2026年12月現在 API 非対応。UIのみ確認可能。

### Step 4: Bing Webmaster Tools — Copilot 引用の確認（初回20分／週次5分）

**目的**: Bing Copilot（旧Bing Chat）で自社サイトが引用される頻度と実行された検索を確認する。

**手順**:
1. [Bing Webmaster Tools](https://www.bing.com/webmasters) にアクセス
2. 左メニュー「AI Performance」または「Copilot performance」を選択
3. 次の指標を確認：
   - Copilot 引用数（Citations）
   - 実行された検索数（Executed searches）
   - 表示されたリンク数（Links shown）
4. クエリ別の引用率を記録
5. 競合が引用されるクエリを確認

**必要な権限**: Bing Webmaster Tools のサイト所有者。サイト登録・認証が必要。

### Step 5: Bing Topics Portfolio — 競合のみ引用されるクエリの発見（初回15分／月次10分）

**目的**: Bing の AI 回答で競合のみが引用され、自社が引用されていないクエリ（Opportunity Queries）を洗い出す。

**手順**:
1. Bing Webmaster Tools → 「Topics Portfolio」
2. 「Opportunity Queries」タブを開く
3. 競合のみが引用されるクエリをリストアップ
4. ビジネスに関連するクエリに優先順位をつける（P0〜P2）
5. 該当クエリに対応するコンテンツが自社にあるかを確認
6. コンテンツが不足している場合は作成計画を立てる

**注意**: Topics Portfolio は一部のアカウントでのみ利用可能。表示されない場合は通常の Copilot performance で代用。

### Step 6: Microsoft Clarity — AI 引用とシェアの確認（初回15分／週次5分）

**目的**: Microsoft Clarity の AI 分析機能（Clarity Copilot または generative AI insights）で、AI検索からのトラフィック特性を可視化する。

**手順**:
1. [Microsoft Clarity](https://clarity.microsoft.com) にアクセス
2. 該当プロジェクトを選択
3. 「AI Insights」または「AI referral」セクションを探す（存在する場合）
4. AI検索経由の訪問セッション数を確認
5. AI経由と通常検索経由の行動指標を比較（直帰率・滞在時間・コンバージョン率）
6. AIが引用したページの一覧を記録

**必要な権限**: Clarity プロジェクトの管理者権限。トラッキングコードがサイトに設置されていること。

### Step 7: GA4 — AIチャネルの追加と追跡（初回30分／月次15分）

**目的**: Google Analytics 4 に各AIサービスをチャネルとして追加し、AI検索からの訪問数と売上を追跡する。

**手順**:
1. GA4 管理画面 → 「データの収集と修正」→「チャネルルール」→新しいチャネルグループを作成
2. 以下のチャネルを追加（utm_source / utm_medium またはリファラーの条件で分類）：
   - ChatGPT: `session_source / session_medium` の条件で `chatgpt / organic` または `perplexity / referal`
   - Perplexity: `perplexity.ai` リファラー
   - Gemini: `gemini.google.com` リファラー
   - Claude: `claude.ai` リファラー（現状まれだが将来に備える）
3. 各AIチャネルのユーザー数・セッション数・コンバージョン数を記録
4. Eコマースが有効な場合は売上金額も追跡
5. 通常のOrganic Searchとの比較ベンチマークを設定

**注意**: AIチャネルのトラフィック量はまだ少ない（全トラフィックの1%未満のことが多い）ため、統計的有意性に注意。トレンド監視が主目的。

### Step 8: Search Console データの即時エクスポート（初回10分／月次10分）

**目的**: Search Console のパフォーマンスデータをエクスポートし、AI改善前のベースラインとして保存する。16ヶ月以上古いデータは自動削除されるため、定期的な保存が必須。

**手順**:
1. Google Search Console → 「Performance」→「Search results」
2. 期間を最大（16ヶ月）に設定
3. 「EXPORT」ボタンから次の形式でダウンロード:
   - Google Sheets（推奨：自動更新可能）
   - CSV（ローカーバックアップ用）
4. クエリ別・ページ別のデータをそれぞれエクスポート
5. エクスポート日時をファイル名に含める（例: `gsc_performance_20261217.csv`）
6. バックアップを月次で取る習慣をつける（データ損失を防ぐため）

**注意**: 16ヶ月を超えるデータは Google 側で自動削除される。保存漏れを防ぐため、月次のエクスポートをカレンダー予定に入れることを推奨。

---

## 3. 評価表テンプレート

各ステップの結果をま下の表に集約する:

| Step | 指標 | 初回値 | 目標値 | 改善後値 | ステータス |
|-----|------|--------|--------|----------|-----------|
| 1 | ChatGPT リンク表示回数 | | | | □ |
| 2 | GSC AI Overviews インプ回数 | | | | □ |
| 3 | Insights AI Overviews シェア | | | | | □ |
| 4 | Bing Copilot 引用数 | | | | □ |
| 5 | Opportunity Queries 件数 | | | | | □ |
| 6 | Clarity AI 経由セッション数 | | | | □ |
| 7 | GA4 AIチヤネル ユーザ数 | | | | □ |
| 8 | GSC エクスポート完了日 | | | | □ |

---

## 4. 必要なアクセス権限まとめ

| サービス | 必要な権限 | 初期設定の有無 | 備考 |
|----------|-----------|----------------|------|
| ChatGPT Business Dashboard | Businessアカウント | 要Claim | Free/Plusは機能限定 |
| Google Search Console | サイトオーナー or フル権限 | 設設置済の場合あり |
| Bing Webmaster Tools | サイト登録・認証 | ？要設設置 | サイトマップ提出が必要 |
| Microsoft Clarity | トーラッキングコード設置 | 要設設置 | GA4と併用推奨 |
| GA4 | 管理者権限 | 設設置済の場合あり | チヤネルグループの追加設定が必要 |

## 5. 株式会社オージャストへの適用計画

オージャストの展示会ブース制作サイト（www.orgiast.jp）と Re:ブース（rebooth.co.jp）を対象に、上記8ステップを以下の優先順位で実装する:

1. **即日実施**: Step 8（GSCエクスポート）→ Step 2（GSC AI Overviews 確認）
2. **今週中**: Step 4（Bing Webmaster Tools）→ Step 5（Bing Topics Portfolio）
3. **来週まで**: Step 7（GA4チヤネル設定）→ Step 6（Clarity設定）
4. **月内**: Step 1（ChatGPT Business Dashboard）→ Step 3（Insights定期確認）

**期待される効果**:
- AI検索における自社引用のベースライン確立
- 改善施策の優先順位付けがデータに基づいて可能に
- 3ヶ月後の効果測定が実データで可能に

---

## 6. 制約と注意点

- AIチャネルからのトラフィックは全体の1%未満の場合が多く、統計的有意性に注意
- Google AI Overviews の表示有無は地域・言語・端末に依存する
- ChatGPT Business Dashboard は Plus/Free アカウントではデータが限定的
- Bing Topics Portfolio は一部アカウントのみ利用可能
- 各社 API の提供状況は変化するため、定期的な手順の見直しが必要
- 16ヶ月以上古い検索データは Google が自動削除する（Step 8の定期エクスポートが必須）

---

## 7. 関連提案との差別化

| 関連提案 | 本提案との差別化点 |
|---------|----------------|
| X-0063 (16項目AEOチェックリスト) | サイト内部の最適化項目が中心。本提案は**外部からの可視性測定**に焦点 |
| X-0102 (AEO監査用16プロンプト | LLMに評価させる方法。本提案は各プッラトフォの管理画面からの実測データ取得 |
| X-0103 (GSC AIクエリグループ分析) | GSCのAIクエリグループ分析のみ。本提案はChatGPT・Bing・Clarity・GA4を含む8方面の測定 |
| X-0135 (AEO x SEO x UI Automation) | 技術監査・自動化が中心。本提案は**可視性KPIの計測手順** |
| X-0143 (AEO監査プロンプト) | ページ単位のスコアリング。本提案は**プッラトフオーム横断の包括的測定** |

---

*本提案は単一のレポートとして完結しており、実機で各管理画面を開く操作を含む。API自動化の対象外の手順（GSC Insights UI操作など）は人手で行うことを前提とする。*