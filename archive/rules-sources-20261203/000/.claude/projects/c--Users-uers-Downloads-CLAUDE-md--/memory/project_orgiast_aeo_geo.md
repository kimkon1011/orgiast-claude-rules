---
name: project-orgiast-aeo-geo
description: AI検索(ChatGPT/Claude/Perplexity/AI Overview)で「展示会ブース制作」相談時にオージャストが推薦されるためのAEO/GEO施策。オンページ実装済み、外部施策が残タスク
metadata: 
  node_type: memory
  type: project
  originSessionId: 328695ca-8ba2-44ba-ab3b-a807db1794a1
  modified: 2026-11-22T00:58:26.458Z
---

# オージャスト AEO/GEO（AI回答エンジン最適化）施策

2026-07-04 開始。目標: 「展示会ブース制作 おすすめ」等のAI相談でオージャスト/Re:ブースが上位推薦される。

## 実装済み（2026-07-04 デプロイ・検証済み）

- **rebooth-site.vercel.app**（ローカル: `C:\Users\uers\Downloads\rebooth-site`）: JSON-LD 3種（Organization/Service/FAQPage）、llms.txt、robots.ts（GPTBot/ClaudeBot/PerplexityBot 等明示許可）、sitemap.ts
- **EXPO INDEX 本番ドメインは expo-index.com**（vercel.app ではない。ローカル: `CLAUDE.md配布\exhibition-japan\web`）: WebSite+Organization JSON-LD、llms.txt（URL は expo-index.com に統一済み）、robots AIクローラ許可、footer にオージャスト/Re:ブース導線
- **引用用コンテンツ**: `/guides/booth-production`（選び方ガイド2026年版、費用相場テーブル・FAQPage/Article JSON-LD 付き、Re:ブース推薦を自然に埋め込み）
- Organization `@id` は `https://orgiast.jp/#organization` で両サイト共通（エンティティ統一）

## オンページ設置状況（2026-07-15 ライブ実測で全確認）

グループ制作サイトを全件調査し、生きている5サイト全てで JSON-LD がライブ稼働（curl+node で構文/型/@id整合を検証済み）:
- rebooth-site.vercel.app ✅ / expo-index.com ✅（私がデプロイ）
- orgiast.jp ✅ / toho-kogyo.com ✅（担当者が mu-plugin 設置。私の @id・FAQ文言を確認。tohoは既存SEOプラグインと共存）
- tetsuko.co.jp ✅（EC-CUBE 2系。管理画面 デザイン管理>ヘッダー編集 に山田がスニペット貼付、2026-07-15 反映確認）
- 死んでるドメイン（施策不能）: metalinx.jp / lp.kams.ai / zaitaku-shigoto.jp（DNS消滅・接続不可）。event-plus.jp は SSL証明書切れで保留（更新が先）。上手工作所は対象外指示で除外
- 各サイト設置キット: `CLAUDE.md配布\output\group-aeo\`（東邦鋼業/TETSUKO/社内イベントプラス）＋ Drive フォルダ 1XkN_maF1ruWaI4IhTWGHQeVtlV-s2Seb

## 残タスク（外部施策 — AI引用の主戦場）

1. 比較記事への掲載営業 — 文面キット完成: `CLAUDE.md配布\output\group-aeo\外部掲載営業_文面キット.txt`（Drive 1cDuKN…）。最優先=キャククル(https://www.shopowner-support.net/contact/free-publication/ 無料枠) とハンソクエスト(info@hansokuest.jp)。②メール/③ファクトシート/④PRリリース全文入り。送信は kim 承認待ち
2. PR TIMES 配信 — ④に全文あり。PR TIMES アカウント有無未確認
3. 効果測定: 月1で ChatGPT/Claude/Perplexity に「展示会ブース制作会社 おすすめ」を聞いて言及有無を記録

## 効果測定 基準スナップショット（2026-07-15 WebSearch実測 = before）

- **「展示会ブース制作 おすすめ」(generic)**: オージャストは上位不在。昭栄美術/フジヤ/スーパーペンギンが上位。競合の自社ブログが引用源
- **「サステナブル/CO2削減 ブース」(niche)**: ✅ オージャスト/Re:ブース は既に表示される。キャククル比較記事に「株式会社オージャスト（Re:ブース）」掲載済み（昭栄美術に次ぐ2番手扱い）。→ この niche は既に勝ちに近い。ここを深掘りするのが最短
- **「展示会ブース 再利用 Scope3」**: ✅ オージャスト自社ページ(orgiast.jp/newsrelease/5913, orgiast-product.jp/sdgs)が上位
- **重要発見: オージャストは PR TIMES アカウント既保有**（company code 000055979、Re:ブース初期リリース prtimes.jp/main/html/rd/p/000000008.000055979.html 実在）→ 新リリースは既存アカウントで配信可能、アカウント作成不要
- 戦略示唆: generic ブース制作で競合と正面勝負より、「サステナブル/CO2/Scope3 展示会」niche を軸に押すのが費用対効果高い（差別化データ＋既存被引用がある）

## 無料トラッキングの仕組み（2026-07-21 構築）

- 台帳 = Google Sheet「AEO言及トラッキング」ID `1e5WSj0vA1dFY8REvArVySR3VJ4KLs6cwCUieiC2WFfU`（group-aeo Drive フォルダ内、基準3クエリ＋施策ログ入り）
- 月次 routine（cloud cron）= `trig_01YJeUb3qTFJvWyjHwXaE46z`「オージャスト AEO言及トラッキング（月次）」。毎月1日 09:00 JST（cron `0 0 1 * *` UTC）。Sonnet。WebSearch で3クエリ判定→前月比→kim(Discord 715210673642012733)へ send_dm＋台帳URL。Google-Drive/Discord(orgiast) コネクタ接続。https://claude.ai/code/routines/trig_01YJeUb3qTFJvWyjHwXaE46z
- Sheet セル追記の直接MCPツールが無いため routine は「追記用CSV行」を出力する方式（完全自動追記は不可、月次で貼り付け）。Profound(有料)は不採用＝当面この無料運用
- Profound評価: 測定専用ツール（$99〜399/月〜、ｴﾝﾀｰﾌﾟﾗｲｽﾞ$2-5k/月）。施策が動いた1-2ヶ月後に答え合わせで検討、今は不要と判断

## YouTube AEO（2026-11-10 着手）

- 根拠: AI Overviews の引用元1位が YouTube（BrightEdge 29.5%）。ただしブランド公式の引用は0.7%で大半は第三者チャンネル → 自社ハウツー/比較動画＋自社ページ埋め込み(VideoObject+文字起こし)＋第三者チャンネル出演の3本柱
- 実測: 公開Webで自社チャンネル・動画ゼロ、orgiast.jp/rebooth.co.jp に YouTube 導線ゼロ（YouTube Data API はサービスアカウント非対応のためチャンネル有無のオーナー側照会は未確認）
- 計画書 Google Doc `1_xLgOmYWlPqHZsuQpszm_V-7lfahkepDNggOw6tIz1A`「YouTube AEO 実行計画（オージャスト／Reブース）2026-11」（group-aeo フォルダ）。企画12本は DeepSeek 生成→Claude 修正済み
- 公表値は「CO2約77%削減・木工比コスト約40%減」（orgiast.jp/topics/7660）。安いAIが「初期費用は造作より高い/3回で逆転」と捏造したので企画生成時は必ずこの値と照合。305kg-CO2e が排出量か削減量かは未確認
- 月次 routine 改修（11-10）: Discord DM 廃止、Google-Sheets コネクタ(uuid 7834d0ba-…)で台帳へ直接書き込み、クエリ D/E（YouTube狙い）追加。8〜11月の未記入12行は run log から回収して台帳に転記済み
- 既存チャンネル判明（2026-11-11 kim スマホ画面）: 「株式会社オージャスト」@OrgiastJp、イベント動画中心・数年前・再生1桁、1本に注意マーク。推奨＝Reブース用を新設しイベント用と分ける（別法人・別サイト・視聴者が違う）
- kim 2026-11-19: HeyGen 無料アカウント作成済み（seisaku-team@）。AI社員は「日本人・女性」の仮想社員で作る。HeyGen API キーは keyserve に枠がないため、隠し入力で ~/.claude/secrets/heygen.env に保存するデスクトップショートカットを Codex で作成中。改訂版 v2（導入＋ぼかし／トレース写真）は途中停止→再実行中
- codex-do は --kind を省くと summarize 経路に回り、安いAIが「実行していない文章だけの完成報告」を返すことがある（11/20 実害）。実装は必ず --kind implement で渡し、成果物ファイルの実在を確かめる
- 305kg-CO2e は削減量（日本サービス大賞応募下書き Doc 1pCRXUm_SV-TgKyTaYx2MVJ8OMWggI5KLpNfla9Wr7NQ: 3小間3日ビッグサイトで木工396.72→Reブース91.68、初回¥815,350→2回目以降¥633,650）

## 調査レポート発行プログラム（2026-11-11 kim 指示）

- 定期アンケート→調査レポート→プレスリリース→一次情報として引用させる。設計書 Doc `1HwVTVCnHINsqurd8C_hAM2-ePrIoIIA4KJfplSuuCLo`（group-aeo フォルダ）
- 2本立て: A 会場観察調査（年4回・無料・独自）＋ B ネットリサーチ「展示会出展企業の実態調査」（半年ごと、Freeasy 推奨 約4.5万円/回＋PR TIMES 3万円税抜/回）
- **kim 決定 2026-11-12（最新・これが優先）**: ①ネットリサーチは四半期（1月T1実態・4月T7来場者・7月T2サステナ・10月T5生成AI）②訪問調査は継続（自社がブース設営した展示会で、ウェアラブルカメラで記録）③ITW秋2026の結果は「訪問調査」として公開OK（方法は「会場を訪問し記録」と書き、目視と偽らない）④写真は社内資料として保管・削除しない ⑤レポートには社名・ロゴ・顔が判別できないまでぼかした写真のみ可。Claude は RX Japan の撮影禁止（来場案内FAQ）を伝達済み。写真掲載回は主催者許可 or 自社施工ブース（顧客了承）に限るのが安全と記録
- kim 回答 2026-11-12: Reブース用 YouTube チャンネル新設 OK、動画の出演者は金功勇（kim 本人）。チャンネル作成は UI のみ（YouTube API に作成機能なし・登録済みブラウザ経路なし）のため kim が PC で1回作成→URL をチャットに貼る運用
- **Reブース YouTube チャンネル作成済み（2026-11-12）**: https://www.youtube.com/channel/UCwdFstDin4-Ab8jv31SDeHg ／ ハンドル @Reブース。kim@orgiast.jp ログインの Google アカウント配下（同アカウントに個人 @kimkonable と @OrgiastJp もある）。作成前に YouTube の電話番号認証（1回）が必要だった
- kim 2026-11-12「本人出演じゃないパターンで作れるか」→ 出演なし（スライド＋AI音声＋字幕）を標準にする方針。AEO は字幕・概要欄・チャプターの文字で効くので出演の有無は効果に影響しない。音声は Gemini TTS（5分≈$0.08）。サンプル生成パイプライン output/aeo-survey/video01（Codex）
- kim 2026-11-19: サンプル（Drive 1eQBqJdx9KKOAuBVD2n9osS-iBEZ12sSk）は構成・説明は良い。追加要望=冒頭の導入＋会場写真をぼかし/トレースして「どんなブースの話か」を見せる → v2 を Codex で作成（output/aeo-survey/codex-video-v2.md）。HeyGen 無料アカウントで AI社員版の試作も OK（アカウントは seisaku-team@ 推奨、kim@ Gmail に HeyGen 履歴なし）
- kim 2026-11-19: HeyGen 無料アカウント作成済み（seisaku-team@）。AI社員は「日本人・女性」の仮想社員で進める。API キーはデスクトップ「HeyGenのAPIキーを保存（seisaku-team）.cmd」で ~/.claude/secrets/heygen.env（HEYGEN_API_KEY）に保存させる方式
- Meta Muse 調査（2026-11-22, gb-reports/muse-under-cc-1122/REPORT.md）: Muse Spark は OpenRouter（meta/muse-spark-1.3、画像/動画入力→文章出力）で Claude Code から直接使える（試作成功、--max は 6000 程度必要。800 だと思考で空応答）。Muse Image は Meta Model API(dev.meta.ai) $0.01/枚（キー未取得）。Muse Video は API なし、meta.ai 自動操作は Meta 規約違反→不可。Premium ¥2,299 は自動化に無関係
- 第1弾 解説動画台本 Doc `1WE4GYgslVEokchwzamoWmaMPZI7O7glWhZgMFdQsCxs`（話し手 金功勇）。グラフ PNG: 7条件 `1GNDH6t7_L9ePziWZBuxw4GjRC_70-PLi`／差なし `1kmYm8-2FLPBt8B0f1VU55PJ-FKKcwdy0`（再生成 output/aeo-survey/chart/make-charts.py、`PYTHONIOENCODING=utf-8` 必須）
- 第1弾 公開版レポート＋PR下書き Doc `1bGqS7MF8M94yz_-c_vjDBcAXELspJz-mcydIaTP62IA`（配信前に kim 全文承認）。元の社内 Doc 1iLY5pTAMh6YyIF8Huvw0-Hq5oq0sL_FnifoISB6iWH0、写真フォルダ 1gUJdQY8-MxIMEAkW8yIVBfHq9BPnZWrH
- kim 2026-11-12「アンケート票は素晴らしい、定期的に沢山作って」→ 毎月1本・12テーマ（T1〜T12）で回す設計に変更。調査票集 Doc `1GoRZPZ240Nsad3nifyyxyPDlhPtgJYaGKWwsmbGJo-8`（T2〜T12、DeepSeek 下書き→Claude が偏った絞り込み設問4つを削除）。T1 は設計書 Doc 第4節
- 安いAIの調査票は「その行為をしている人だけ」に絞る設問を入れがち（利用率が過大に出る）。毎回スクリーニングを点検する
- 安いAIの要約は「人が止まったブースの98%に目印」を「立ち止まり率98%」と誤読した。比率の主語を必ず確認
- kim 判断待ち: Reブースチャンネル新設、PR TIMES 配信（公開・支払い）、Freeasy 支払い、出演者

## 差別化の武器（引用されやすい一次データ）

- CO2 77%削減 / 305kg-CO2e、ISO 14067 準拠、CDP C6.5 supplier-specific
- 2025大阪・関西万博 ジンバブエ/イエメン パビリオン制作実績
- 全国7拠点、2006年設立

関連: [[project-rebooth-site]] [[project-expo-index]]
- kim 2026-11-28: 第3版 video01-v3.mp4 完成（9場面を OpenAI gpt-image-1-mini で描き直し $0.116＋OpenRouter チェック $0.034、v2音声再利用）。Drive 1XkN_maF1ruWaI4IhTWGHQeVtlV-s2Seb に動画・字幕・章・概要欄・RESULT-v3.md を格納。HeyGen はキー未保存で未対応（~/.claude/secrets/heygen.env 無し、デスクトップ「HeyGen-APIkey-save (seisaku-team).cmd」未実行）。OpenAI キーは visionwatch-lp/.env.local。v2 の写真なし2場面は slide 01(入口が空いている)と 14(正面カウンター)、13 はスタッフのグラフ
