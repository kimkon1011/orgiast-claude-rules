# AIニュース提案 [X-0118]: seoskill.dev/examples — AIエージェントに最適化例を与えてランディングページを生成・改善

**seoskill.dev/examples は49件の注釈付きページ例（SaaS料金ページ・商品ページなど）を提供し、AIエージェント（Claude Code / Codex / Cursor）が CLI（`npx seo lint --example`、アカウント不要）または MCP サーバ（`seoskill.dev/mcp`、無料アカウント）で接続して、自社ページのSEO/AI検索最適化を指示できる。さらに Programmatic SEO 機能を使えば、1プロンプトからCloudflare上の静的サイトを全自動生成できる。株式会社オージャストでは、展示会ブース制作やイベント特設ページの改善・生成にこのツールを試す。**

観測日: 2026-12-19
出典:
- [seoskill.dev/examples](https://seoskill.dev/examples) — 49件の注釈付きページ例（CC BY 4.0、元: Aleyda Solis の SEOFOMO Optimized Pages Examples）
- [seoskill.dev/features/programmatic-seo](https://seoskill.dev/features/programmatic-seo) — AIエージェントによる Programmatic SEO サイト生成
- [seoskill.dev/features/claude-seo](https://seoskill.dev/features/claude-seo) — Claude SEO スキル（MCP連携・週次ループ）

---

## 1. 概要

seoskill.dev は、AIコーディングエージェントがSEO/AI検索に最適化されたページを**理解・生成・改善**するためのツール群を提供する：

| 機能 | 説明 | アクセス方法 | 料金 |
|------|------|------------|------|
| **ページ例（examples）** | 49件の注釈付きページ例（574ノート）。各ノートは出典種別（Google公式ガイダンス265件／実践知212件／法令46件など）でタグ付け | CLI（`npx seo lint --example`、アカウント不要）／ MCP／Web | 無料 |
| **Programmatic SEO** | AIエージェントが検索クエリ発見→データ収集→1クエリ1ページのAstroサイトをCloudflareに自動構築（10ステップ） | CLI（`npx seo site new`） | 無料（Cloudflare無料枠＋ドメイン~$10/年） |
| **Claude SEO スキル** | Search Console・Google AnalyticsとMCP連携し、週次SEO改善ループを実行 | MCPサーバ（`seoskill.dev/mcp`）／CLI | 無料（$10+/月で週次監査） |

### 既存のX-0107／X-0118（seo-autopilot）との関係

| 比較軸 | X-0107（GSC×Claude Code事例） | X-0118（seo-autopilot） | X-0118（seoskill.dev）←本件 |
|--------|-------------------------------|------------------------|-----------------------------|
| 種類 | Zenn記事＋コード断片 | OSSツール（GitHub） | SaaS＋CLI＋MCP |
| 対応エージェント | Claude Code Action のみ | Claude, Codex, Cursor, Gemini等 | Claude Code, Codex, Cursor |
| レンダリング検証 | なし | curl ↔ Chrome DevTools 2層diff | `seo site check`（ビルド時自動チェック） |
| ページ例の提供 | なし | なし | 49件の注釈付き例（574ノート） |
| サイト生成 | なし | なし | 1プロンプト→Astroサイト自動構築 |
| 定期ループ | GitHub Actions cron | GitHub Actions + local cron | 週次レポート・月次リフレッシュ（ルーチン対応） |

**位置づけ:** seo-autopilot は「既存サイトの修正ループ」、seoskill.dev は「新規サイトの生成＋既存サイトの改善」の両方をカバーする。ページ例の注釈付き提供は seoskill.dev の独自性。

---

## 2. 49件のページ例（examples）の詳細

### 2.1 構造

各ページ例は3層アーキテクチャ：

1. **アウトライン（ページ順）** — AIがセクション名を読み、「各ノートを読まずに何が欠けているか」を把握
2. **セクション別アドバイス** — 各セクションに「何をすべきか」「なぜか」「出典」が記載
3. **HTMLマークアップ** — セクション単位または全体のレイアウトを取得可能

### 2.2 ノートの出典種別（574ノート）

| 出典種別 | 件数 | 意味 |
|---------|------|------|
| Google guidance | 265 | Google公式ガイドラインに基づく推奨 |
| Practice (experience) | 212 | 実践知・経験に基づく推奨 |
| Law or regulation | 46 | 法令・規制に基づく要件 |
| Mixed evidence | 26 | 複数のエビデンスに基づく推奨 |
| Web standard | 24 | Web標準（W3C等）に基づく要件 |
| Google requirement | 1 | Googleの必須要件 |

AIエージェントは出典種別を認識し、「これはGoogle公式ガイダンス／これは実践知」を区別してユーザーに提示できる。

### 2.3 AIエージェントの接続方法

**方法A: CLI（アカウント不要、即時）**
```bash
npx seo lint --example saas/pricing-page
# → アウトラインを表示。`#3` を付けると該当ノートの詳細アドバイスを表示
```

**方法B: MCPサーバ（無料アカウント、GUI連携）**
- エンドポイント: `https://seoskill.dev/mcp`
- Claude Code: `claude.json` に remote HTTP MCP として追加
- claude.ai: カスタムコネクタとして追加
- セットアップ: Googleログイン → `seo login` → `seo skill install`

**方法C: Webブラウザ**
- 注釈付きプレビューをビジュアル参照

### 2.4 使用ワークフロー（ページ改善）

1. AIエージェントにセットアッププロンプトを与える（`npx seo` のインストール・MCP設定・Google認証）
2. `npx seo lint --example saas/pricing-page` で該当するページ例のアウトラインを取得
3. AIエージェントが自社ページと比較し、欠落セクション・改善点を3つ提案
4. 各セクションの詳細ノートを取得し、実装
5. HTML/CSSレイアウトを取得し、自社コンテンツで充填

---

## 3. Programmatic SEO — 1プロンプトからのサイト自動生成

### 3.1 10ステップの流れ

| ステップ | AIが行うこと | 人間の判断 |
|---------|------------|-----------|
| setup | GitHub・Cloudflare・SEO Skill へのサインイン | 無料/有料キーワードデータの選択 |
| market | メイン検索・ランキングサイト・競合強度の発見 | Go/No-go |
| data | データ収集・クリーニング・結合（事実ごとに出典と日付） | 更新頻度 |
| plan | 検索→ページタイプとURLのマッピング | ページ一覧とドメイン |
| build | サイト開始・Cloudflare Access プレビューへデプロイ | なし |
| golden page | 実データで1ページ作成・スクリーンショット表示 | 品質OKか |
| writing | 事実からページテキストをバリエーション生成 | ページセクション |
| scale | ゴールデンページを全ページに展開・サンプルレビュー | 各タイプのサンプル |
| launch | 公開・IndexNow（Bing等）に変更送信 | Search Console+Bing設定 |
| grow | 週次でSearch Console読み取り・データ更新 | アクション判断 |

### 3.2 自動SEOチェック（`seo site check`）

ビルド時に以下を自動検証し、違反があればデプロイをブロック：

**ページ:** 欠落/重複/超過のタイトル・description、H1数、canonical URL、リンク切れ、sitemap欠落、`noindex`タグ、FAQマークアップ不一致、共有画像/Markdownコピー欠落

**コピー:** ダッシュ・セミコロン・誇大表現・「XではなくY」構文・「このガイドでは」書き出し・ツール名や検索語の言及・「coming soon」

**デザイン:** 大文字/文字間隔ラベル、グラデーション、シャドウ、色付き左ボーダー、3列以上のカードグリッド

**データ:** 事実ブロックに出典リンク・確認日付の欠落

### 3.3 必要なアカウントとコスト

| サービス | 目的 | コスト |
|---------|------|-------|
| GitHub | コード保存・データ更新ジョブ | 無料 |
| Cloudflare | ホスティング・ビルド | 無料枠で十分 |
| ドメイン（Cloudflare Registrar） | サイトアドレス | ~$10/年 |
| Search Console + Bing Webmaster | インデックス・検索データ | 無料 |
| SEO Skill | Search Console レポート | 無料 |
| DataForSEO/Ahrefs（任意） | 検索ボリューム・競合キーワード | 従量課金 |

---

## 4. 株式会社オージャストへの適用

### 4.1 適用シナリオ

#### シナリオA: 既存ページの改善（即時適用可能）

**対象:** orgiast.jp のブース制作実績ページ、rebooth.co.jp のサービスページ
**手順:**
1. Claude Code で seoskill MCP をセットアップ（無料・約10分）
2. 該当ページの種別に合う example（例: `saas/pricing-page` または `product-page`）を `npx seo lint` で取得
3. AIエージェントに自社ページの現状を読み込ませ、example とのギャップを分析させる
4. 改善案（不足セクション・メタ情報・構造化データ）を実装
5. `seo site check` 相当の検証を通過させる

**期待効果:**
- メタディスクリプション・タイトルの最適化
- 構造化データ（JSON-LD）の整備
- AI検索（ChatGPT/Perplexity/Claude/Gemini）での引用率向上

#### シナリオB: 展示会用LPの生成（中〜長期）

**対象:** 個別展示会・イベントの特設ページ
**手順:**
1. Programmatic SEO で新規サイトを立ち上げ（10ステップ）
2. 展示会のキーワード（「大阪 展示会ブース制作 2027」「東京ビッグサイト 出展 ブース」等）を market ステップで発見
3. 各キーワードに対して1ページずつ生成
4. golden page で品質確認後、scale で全展開
5. launch 後に Search Console で効果測定

**期待効果:**
- 展示会関連キーワードでの網羅的なインデックス
- AI検索での展示会ブース制作に関する引用獲得
- 比較クエリでの可視性向上（現状は競合比較サイトに未掲載）

#### シナリオC: 週次SEO改善ループ

**対象:** 全サイト
**手順:**
1. Claude SEO スキルをインストール（`seo skill install`）
2. 週次レポートを自動生成
3. issues list に基づく改善を毎週実施
4. 28日後の効果測定で改善確認

### 4.2 優先順位

| 優先度 | シナリオ | 所要時間 | 効果の見込み | 着手条件 |
|--------|---------|---------|------------|---------|
| P0 | A: 既存ページ改善（実績ページ） | セットアップ10分＋改善1〜2h | 中〜高（現状未最適化の余地大） | MCP設定（無料） |
| P1 | C: 週次ループ（orgiast.jp） | セットアップ10分＋週1h | 高（継続的な改善） | MCP設定＋Search Console連携 |
| P2 | B: 展示会用LP生成 | 初回2〜3h | 中（新規サイトのため効果測定に時間） | ドメイン~$10/年 |

### 4.3 制約・リスク

- **AI検索データの制限:** generativeAi scope は query/position 非対応（既存の X-0118 GSC AI 調査と同様の制約）
- **WordPress との相性:** seoskill.dev の Programmatic SEO は Astro + Cloudflare が前提。既存 WordPress サイトへの適用は「example を参考にした手動改善」に限定される
- **auto-merge / 外部送信:** サイト公開・PRの自動マージは kim の承認が必要
- **日本語対応:** example ページは英語。日本語サイトへの適用時は翻訳・ローカライズが必要
- **データの鮮度:** DataForSEO/Ahrefs キーがない場合、検索ボリューム・難易度は推定値になる

---

## 5. 結論

seoskill.dev/examples は、AIエージェントにSEO/AI検索最適化のベストプラクティスを「例示」する手段としてユニーク。574ノートの注釈が出典種別付きで提供され、AIが「これはGoogle公式」「これは実践知」を区別して助言できる点が実用的。

オージャストへの即時適用としては、**既存の実績ページ・サービスページの改善（シナリオA）** が最も導入障壁が低く、効果が見込みやすい。MCPセットアップ（無料・10分）後、最初の改善案を1時間程度で得られる。

中期的には、**週次SEO改善ループ（シナリオC）** の導入と、**展示会用LPの Programmatic SEO 生成（シナリオB）** を検討する価値がある。特に、X-0118-brand-exposure で指摘された「比較クエリでの非表示」問題の対策として、展示会関連キーワードを網羅したサイト生成は有効な選択肢となる。

---

## 6. 参考リンク

- [seoskill.dev/examples](https://seoskill.dev/examples) — 49件の注釈付きページ例
- [seoskill.dev/features/programmatic-seo](https://seoskill.dev/features/programmatic-seo) — Programmatic SEO サイト生成
- [seoskill.dev/features/claude-seo](https://seoskill.dev/features/claude-seo) — Claude SEO スキル
- [SEOFOMO Optimized Pages Examples](https://examples.seofomo.co/) — 元データ（Aleyda Solis, CC BY 4.0）
- [windyinwind/seo-autopilot](https://github.com/windyinwind/seo-autopilot) — 既存X-0118調査対象のOSS

関連: X-0118-brand-exposure（ブランド露出調査）, X-0118-gsc-ai（GSC生成AIデータ取得）, X-0107（GSC×Claude Code改善ループ）, X-0024（一次情報・画像最適化）

---

## 7. 適用試行の結果（2026-12-21・CLI／アカウント不要）

### 7.1 接続

| 項目 | 結果 |
|------|------|
| パッケージ | npm `seo@0.99.0`（homepage=seoskill.dev、repo=github.com/iannuttall/seo）を一時フォルダに `--ignore-scripts` で導入 |
| 初回起動 | **失敗**: `@libsql/win32-x64-msvc/index.node` の読み込みで `ERR_DLOPEN_FAILED`。原因はこのPCに VC++ 2015-2022 ランタイム（`msvcp140.dll` / `vcruntime140.dll`）が無いこと |
| 回避 | 既存アプリ同梱の x64 版 DLL 3個を一時フォルダの libsql 横に複製し、`PATH` に追加して起動 → **成功**（システムへのインストールなし） |
| テレメトリ | 初回に匿名テレメトリの告知が出る。2回目以降は `DO_NOT_TRACK=1` で停止 |
| MCP（無料アカウント） | 未実施。Google ログインが要るため無人セッションでは行わない |

恒久的に使うなら、Microsoft の VC++ 再頒布可能パッケージ（x64、winget ID `Microsoft.VCRedist.2015+.x64`。管理者権限が必要）を入れるのが正攻法。

### 7.2 examples の取得（`seo lint --example`）

- `--example list` で **49件** を取得（ecommerce 8 / saas 9 / publisher 7 / marketplace 8 / service 9 / local 8）。展示会ブース制作・イベント制作に近いのは `service/*` と `saas/case-study`。
- `service/service-page` の構成（13項目）: 1サービス1URL／パンくずマークアップ／サービスと顧客を示すH1／含まれる内容の要約／含む・含まない／対象・対象外の顧客／流れと期限／担当者／価格の明記／結果の慎重な記述／Q&A／類似顧客の実績／関連サービス・ガイドへのリンク
- `saas/case-study` の構成（9項目）: 説明的なURL／インデックス可能かつ内部リンク／見出しに成果・顧客・期間／顧客名（許諾あり）／課題・取り組み・結果／成果の測定方法／発言の引用（出典付き）／使った機能へのリンク／インセンティブ開示

### 7.3 orgiast.jp の公開ページに当てた結果

対象: `https://www.orgiast.jp/services/flow`（サービス・料金案内）と `https://www.orgiast.jp/creative/5429`（制作実績）。`seo lint --url <URL> --preset landing` と HTML の直接計測を併用。

| 観点 | /services/flow | /creative/5429 |
|------|---------------|----------------|
| `seo lint` 判定 | 0 errors / 0 warnings（**24語**として判定） | 1 warning `heading-skip`（「関連ページ」が H2 の後の H4）（**51語**として判定） |
| title | 「お申し込みの流れ \| 社内イベント・クリエイティブ制作のオージャスト」 | 「【クリエイティブ制作実績】C3様蒼山コラボ動画 \| …」 |
| meta description | サービスとご予算例の案内（適切） | 本文の箇条書きをそのまま流用（「■タイトル ：…」で始まる） |
| H1 | 1個（中身はサイト名ロゴ。サービス名ではない） | **2個**（ロゴとページ見出し） |
| 価格の明記（service #8） | あり（社員総会50名・3時間で約100万円 など） | — |
| 構造化データ | Organization / WebSite / FAQPage（3問）。**BreadcrumbList なし** | 同一の JSON-LD（サイト共通の FAQPage がそのまま載っている） |
| alt なし画像 | 5 | 31 |

### 7.4 わかったこと

1. **日本語ページには `lint` の文章チェックがほぼ効かない。** 語数を空白区切りで数えるため、7,000字超のページが「24語」扱いになり、文章系ルール（AIっぽい文・誇大表現など）は実質空振り。見出し階層など構造系だけが有効。
2. **価値があるのは examples の構成チェックリスト。** `service/service-page` と `saas/case-study` の項目を orgiast.jp に当てると、次の改善候補がすぐ出た:
   - 全ページ: BreadcrumbList の追加（service #13）、H1 をページ固有の内容にする（ロゴの H1 をやめる）、サイト共通 FAQPage を該当ページだけに絞る
   - /services/flow: 「含む／含まない」「対象／対象外」「流れと期限」の節を追加（service #4〜#6）
   - /creative/*: 見出しに成果・顧客・期間を入れる、課題→取り組み→結果の構成、meta description を要約文に書き直す、alt の付与、H4→H3（case-study #2, #4）
3. **ブース制作・イベントLPへの使い方:** AIエージェント（Codex 等）に `seo lint --example service/service-page` と `seo lint --example saas/case-study --detail html` の出力を渡し、日本語の自社事実で埋めさせる「構成テンプレート」として使うのが現実的。lint の合否で品質を判断しない。

### 7.5 次の一手（未実施・承認が要るもの）

- orgiast.jp（WordPress）への実反映は本番サイト変更のため kim の承認後。候補は 7.4-2 の順（BreadcrumbList → H1 → creative の見出し・description）。
- 反映後28日で Search Console の該当URLの表示回数・CTR を比較して効果を判定する（X-0107 の手順）。
