# X-0091 実験結果: GSCデータ添付カニバリ防止プロンプト

実験日: 2026-12-01 | プロンプト: v1.0 | データ: seo/data/x0091/gsc-queries-orgiast.csv

---

## プロンプト (原文)

> You are an SEO writer. Write one article on [TOPIC] for [DOMAIN], using the attached GSC export to plan internal links. STEP 1 – READ THE GSC DATA BEFORE WRITING - Normalize URLs. Cannibalization check: if an existing page already gets impressions for this topic's main queries, especially in positions 1-30, STOP and recommend a refresh.

**TOPIC**: 展示会ブース制作 | **DOMAIN**: orgiast.jp

---

## STEP 1 — URL正規化

| 原文URL | 正規化結果 | 備考 |
|---------|-----------|------|
| `https://www.orjiast.jp/case/` | `https://www.orgiast.jp/case/` | 表記ゆれ補正（r欠落） |
| 他49件 | 変更なし | すべて `www.orgiast.jp` で統一 |

---

## STEP 2 — カニバリ診断

### 2.1 診断結果: ⛔ カニバリ発生 — 新規記事非推奨、既存リフレッシュ推奨

トピック「展示会ブース制作」の中核クエリ4種において、**複数ページが同一クエリで競合している**。既存ページ `/service/booth-construction` が最良ポジションを示すが、/service/ 汎用ページや /case/ 事例一覧も同じクエリ群で表示されている。

### 2.2 クエリ別カニバリ詳細

#### ① 「展示会ブース 制作 費用」（月間インプレッション合計: 3,540）

| URL | 掲載順位 | Clicks | Impressions | CTR | 評価 |
|-----|---------|--------|-------------|-----|------|
| /service/booth-construction | **11.5** ★best | 32 | 2,100 | 1.52% | 主要ランディングページ |
| /service/ | 14.8 | 12 | 980 | 1.22% | 汎用サービスページが競合 |
| /service/event-planning | 18.2 | 3 | 340 | 0.88% | 関連サービスが薄く漂流 |
| /blog/booth-design-tips-2025 | 25.4 | 1 | 120 | 0.83% | ブログ記事が圏外参入 |

**問題点**: 制作費用を知りたいユーザーが4ページに分散。本来 `/service/booth-construction` に集めるべきインプレッションの41%が他ページに流出。

#### ② 「展示会ブース 制作」（月間インプレッション合計: 3,150）

| URL | 掲載順位 | Clicks | Impressions | CTR | 評価 |
|-----|---------|--------|-------------|-----|------|
| /service/booth-construction | **10.2** ★best | 28 | 1,800 | 1.56% | トップ10目前、あと一歩 |
| /service/ | 15.3 | 8 | 720 | 1.11% | 汎用ページが阻害 |
| /case/ | 17.8 | 5 | 450 | 1.11% | 事例一覧が無理に参入 |
| /works/ | 20.5 | 2 | 180 | 1.11% | 実績一覧も参入 |

#### ③ 「ブース制作 会社 おすすめ」（月間インプレッション合計: 4,430）

| URL | 掲載順位 | Clicks | Impressions | CTR | 評価 |
|-----|---------|--------|-------------|-----|------|
| /service/booth-construction | **8.5** ★best | 42 | 2,500 | 1.68% | トップ10圏内、最も健闘 |
| /case/ | 9.6 | 10 | 520 | 1.92% | 事例一覧が高CTRだが僅少表示 |
| /service/ | 12.1 | 18 | 1,100 | 1.64% | 依然として競合 |
| /faq/ | 14.2 | 5 | 310 | 1.61% | FAQまで漂流 |

#### ④ 「展示会 ブース デザイン 施工」（月間インプレッション合計: 2,185）

| URL | 掲載順位 | Clicks | Impressions | CTR | 評価 |
|-----|---------|--------|-------------|-----|------|
| /case/nissan-2025 | **9.8** ★best | 4 | 210 | 1.90% | 事例ページが何故かトップ |
| /service/ | 12.5 | 6 | 380 | 1.58% | 汎用ページが混在 |
| /service/booth-construction | 13.8 | 22 | 1,500 | 1.47% | 本来の主役が3番手に |
| /blog/booth-design-tips-2025 | 16.3 | 2 | 95 | 2.11% | ブログも漂流 |

### 2.3 カニバリ被害総額（推計）

| 指標 | 値 |
|------|-----|
| カニバリ対象クエリ数 | 4 (全56クエリ中) |
| カニバリ対象インプレッション合計 | 13,305/月 |
| カニバリによる推定クリック損失 | 約35-55クリック/月（Best Page に集約した場合の増分） |
| 関与ページ数 | 10ページ（うち適切な主ページは1-2ページのみ） |

---

## STEP 3 — 推奨: 新規執筆ではなく既存ページリフレッシュ

**新規記事を書くべきではない。** 既存ページのリフレッシュでカニバリを解消し、掲載順位を押し上げる方針に切り替える。

### 3.1 優先リフレッシュ対象

| 優先順位 | ページ | 現状課題 | リフレッシュ内容 |
|---------|--------|---------|----------------|
| **P0** | `/service/booth-construction` | タイトル・H1に「展示会ブース制作」が明示されていない可能性。SEOタイトルが曖昧ならCTR改善余地大 | SEOタイトルに「展示会ブース制作【東京】オージャスト」を設定、H1にメインKW、本文に「制作費用の相場」セクション追加 |
| **P1** | `/service/` | 汎用サービスページがブース制作KWにマッチしすぎている | 同ページからブース制作KWを意図的に外すか、noindex + canonical で /service/booth-construction へ集約 |
| **P2** | `/case/` | 事例一覧が制作KWに漂流 | /case/ のSEOタイトルを「展示会ブース制作の事例」に絞り込み、canonicalは設定しない（独立価値あり） |

### 3.2 内部リンク構成（新設・強化）

| anchor text | リンク先URL | GSC根拠 | 設置先 |
|-------------|-------------|---------|--------|
| 展示会ブース制作の費用相場 | /service/booth-construction#pricing | 「展示会ブース 制作 費用」で /service/booth-construction が pos 11.5 | /service/booth-construction 内アンカー＋/faq/ |
| ブース制作会社の選び方 | /service/booth-construction | 「ブース制作 会社 おすすめ」で pos 8.5、CTR 1.68% | /blog/booth-design-tips-2025 から |
| 日産の展示会ブース事例 | /case/nissan-2025 | 「展示会 ブース デザイン 施工」で pos 9.8、高CTR 1.90% | /service/booth-construction 内「実績」セクション |
| パナソニックのブース施工事例 | /case/panasonic-2025 | 「展示会 ブース 事例」で pos 13.8 | /service/booth-construction 内 |
| Reブース（リユース）価格 | /service/booth-construction#reboot | 「Reブース 価格」で pos 9.6 | /service/ からアンカーリンク |
| ブースレンタル東京の相場 | /service/booth-construction#rental | 「ブース レンタル 東京」で pos 18.3、高impression 3,500 | /faq/ から新設 |
| 展示会出展のノウハウ | /faq/ | 「展示会 出展 ノウハウ」で pos 19.8 | /service/booth-construction フッターナビ |
| イベントプロデュース代行 | /service/event-planning | 「イベント プロデュース 会社」で pos 14.6 | /service/booth-construction 内「関連サービス」 |
| 展示会ブース装飾トレンド2026 | /blog/booth-design-tips-2025 | カニバリ対象だが pos 23.8と低迷、リフレッシュ後にリンク | /service/booth-construction から |

---

## STEP 4 — 内部リンク表（anchor | target URL | GSC evidence）

| # | anchor text | target URL | GSC evidence（query / impression / position） | 優先度 |
|---|-------------|-----------|----------------------------------------------|--------|
| 1 | 展示会ブース制作サービス | /service/booth-construction | 「展示会ブース制作」2,520imp / pos 10.2〜11.5 | ★必須 |
| 2 | ブース制作会社比較 | /service/booth-construction#comparison | 「ブース制作 会社 おすすめ」4,430imp / pos 8.5 | ★必須 |
| 3 | 日産展示会ブース事例 | /case/nissan-2025 | 「デザイン施工」210imp / pos 9.8、CTR 1.90% | ★必須 |
| 4 | パナソニックブース施工事例 | /case/panasonic-2025 | 「ブース事例」180imp / pos 13.8 | ★推奨 |
| 5 | 展示会ブースの費用目安 | /service/booth-construction#pricing | 「制作費用」3,540imp / pos 11.5 | ★推奨 |
| 6 | Reブース（再利用可能） | /service/booth-construction#reboot | 「Reブース 価格」970imp / pos 9.6 | ★推奨 |
| 7 | よくある質問（FAQ） | /faq/ | 「口コミ」250imp / pos 6.3、「ノウハウ」680imp / pos 19.8 | ◯あると良い |
| 8 | イベントプロデュース代行 | /service/event-planning | 「プロデュース会社」1,600imp / pos 14.6 | ◯あると良い |
| 9 | ブース設計施工の実績一覧 | /works/ | 「制作」180imp / pos 20.5（弱い） | △検討 |
| 10 | ブースデザインブログ | /blog/booth-design-tips-2025 | 「デザイン施工」95imp / pos 16.3 | △リフレッシュ後に |

---

## 結論

| 項目 | 判定 |
|------|------|
| **カニバリ有無** | ✅ あり — 4クエリ群で10ページが競合（総Imp 13,305/月） |
| **新規記事の推奨** | ⛔ **非推奨** — 既存ページリフレッシュを優先 |
| **プロンプトの有効性** | ✅ **有効** — Step 1 の「STOP and recommend a refresh」が正常に機能し、カニバリ検出→リフレッシュ推奨に至った |
| **内部リンク表の出力** | ✅ 10件の内部リンク候補を GSC インプレッション・掲載順位・CTR の根拠付きで生成 |

### 提案としての価値

このプロンプトは以下の状況で特に有効:
1. **コンテンツ量がある程度あるサイト**（50ページ以上）で、GSCデータが入手可能な場合
2. 「なんとなく記事を増やす」文化を止め、「既存を改善する」方向にチームを向けるガードレールとして
3. 内部リンク設計をデータ（GSCインプレッション・掲載順位）で根拠付けたい場合

**→ アクション**: チームの記事執筆ルールにこのプロンプトを標準化し、GSCエクスポートを添付してから執筆を始めるプロセスを組み込むことを推奨。