---
name: reference-local-apps-directory
description: このPC(uers)で開発中のアプリ一覧と、各アプリを指示するときの呼び出し文言・パス対応表
metadata: 
  node_type: memory
  type: reference
  originSessionId: 571f4bdd-66e3-4315-9501-8aad8a206fc8
  modified: 2026-09-11T17:48:52.668Z
---

このPCの `~/Downloads` 配下等にあるアプリ/リポジトリの棚卸し(2026-09-10時点)。個別案件のデータ(Google Sheets等)ではなく、コード自体の話をするときはURLではなくここに書いた呼び出し文言 or パスを使うと探索なしで直行できる。[[project_gakkai_db]] 等の個別プロジェクトmemoryとは別に、まず「どのリポジトリか」を一発特定するための索引。

## 呼び出し文言 対応表

| 呼び出し文言(推奨) | アプリ | パス | 概要 |
|---|---|---|---|
| 「ブース制作アプリ全般について」 | ブース制作アプリ(実行パネル本体) | `~/Downloads/ブース制作アプリ` | 展示会ブース制作の案件管理GAS。実行パネル・見積・施工計画・原価粗利など全フェーズ |
| 「reブースタスク進捗管理表のGAS(bound)について」 | 上記の container-bound スクリプト実体 | `~/Downloads/reブースタスク進捗管理表-bound` | 「正式：reブースタスク進捗管理表」スプレッドシートに直接バインドされたコード側。ブース制作アプリ本体と対応関係にある可能性が高い(要:次回確認して統合記載) |
| 「orgiast-bound-scriptsについて」 | 実施計画書(zissi)・在庫(stock)のbound GAS | `~/Downloads/orgiast-bound-scripts` | 案件ごとの実施計画書スプレッドシートにバインドされるスクリプト群 |
| 「CO2計算アプリについて」 | ブース制作CO2排出量算出ツール | `~/Downloads/co2-calculator` (+ 種データは `co2-calculator-seed`) | [[project_co2_calculator]] |
| 「購買部アプリについて」 | 購買部管理アプリ | `~/Downloads/koubai-app` (src + supabase) | [[project_kobaibu_app]] |
| 「みんなの年金アラートについて」 | 募集アラート(Gmail起点) | `~/Downloads/minna-nenkin-alert` | [[project_minna_nenkin_alert]] |
| 「みんなの年金スナイパーについて」 | 自動申込(Playwright) | `~/Downloads/minna-nenkin-sniper` | [[project_minna_nenkin_sniper]] |
| 「NEXTForward監視アプリについて」 | nextforwardwatch | `~/Downloads/nextforwardwatch/nextforward-watch` ← **本体は入れ子**(親フォルダはラッパー) | **中身は未着手の Zepp OS アプリ雛形**(Zeus CLI 生成のまま)。`app.json` configVersion v3 / apiVersion 3.0.0 / 画面 r=480・s=390・b=194 / appId `100000001` / description "empty application"。ソースは4ファイルとも `console.log(getText('example'))` のサンプルのみで実装ゼロ、README無し、commit 1件(2026-07-03 setup-audit baseline)、remote 無し。**旧記載の「モバイル、Expo/RN構成」は誤り**(2026-09-12 訂正)。「監視」が何を指すかはコードからは不明 |
| 「Googleドキュメント編集連携GASについて」 | orgiast-gdoc-editor-gas | `~/Downloads/orgiast-gdoc-editor-gas` | **Google Doc を URL 不変でその場編集**する Drive コマンドキュー方式 GAS(2026-08-30 構築・実働検証済)。SCRIPT_ID/CMDフォルダ/editDoc 契約は [[reference_gdoc_editor_command_queue]] が正本。2026-09-04 に全社標準の不具合・要望フォーム(feedback-gas)を同梱([[project_feedback_gas_package]])＝**平置き `FeedbackForm.html` 構成**の実例。clasp 管理・branch master・**remote 無し**(GitHub 未push) |
| 「keyserveについて」 | orgiast-keyserve | `~/Downloads/orgiast-keyserve` (GitHub: kimkon1011/orgiast-keyserve) | 全社PCへAPIキー配布するVercel Function。キー本体はリポジトリに置かず環境変数から配布 |
| 「Plaud音声プロキシについて」 | plaud-audio-proxy | `~/Downloads/plaud-audio-proxy` (GitHub: kimkon1011/plaud-audio-proxy) | Plaud録音デバイスの音声処理プロキシ(Vercel) |
| 「Re:ブースのサイトについて」 | rebooth-site | `~/Downloads/rebooth-site` | Re:ブースのLP/コーポレートサイト(Next.js) |
| 「Workspace Studioの案件IDステップについて」 | workspace-studio-anken-step | `~/Downloads/workspace-studio-anken-step` | Google Workspace Studio カスタムステップ「案件ID→案件情報」変換 |
| 「秘書アプリ(データ基盤)について」 | 秘書アプリ | `~/Downloads/秘書アプリ` | [[project_secretary_app]] Claudeの3秘書スキルを支えるデータ基盤(GAS+Discord) |
| 「秘書PCについて」 | secretary-pc | `~/Downloads/secretary-pc` | [[project_secretary_pc]] kim用秘書ダッシュボードPWA、Tailscale Funnel公開 |
| 「Claude Mobileについて」 | claude-mobile | `~/Downloads/claude-mobile` | スマホからClaude Code相当を使うPWA。Cloudflare Tunnel経由 |
| 「orgiast-mainのツールについて」 | Claude運用基盤(hooks/tools/rules) | `~/orgiast-main` | 単一の顧客向けアプリではなくClaude Code運用自体のツール群(cost-loop, drive-auth等) |
| 「orgiast-claude-rulesについて」 | ルール配布リポジトリ | `~/Downloads/orgiast-claude-rules` (≒ `~/orgiast-claude-rules`) | 全アカウント共通ルール(ONBOARDING.md)のmakimono検索ツール等 |

## 未精査・要注意

- `reブースタスク進捗管理表-bound` と `ブース制作アプリ` の関係(同一システムの別ビューか、片方が旧版か)は未確認。次にどちらかを触るときに実体を確認して本メモに追記する。
- 訂正(2026-09-11): 2026-09-08セッションで「専用パネルは▶開くたびに作り直されgidが変わる」と推測したが誤り。[[project_booth_exec_panel_percase]]によれば**パネル生成は新規作成しない運用**(開いた案件だけ作る＋会期終了+30日で自動非表示。削除ではなく非表示)。gidが現存タブのどれとも一致しない場合は「運用上の正常な陳腐化」ではなく、**短縮URL自体が誤って発行された/別スプレッドシートを指している**を疑う。詳細は [[feedback_sheet_tab_name_over_gid]]。
- ~~`orgiast-gdoc-editor-gas`、`nextforwardwatch` は中身を1行しか見ていない。~~ → ✅ 2026-09-12 解消（両方とも実体を精査し上表に反映済み。gdoc-editor は稼働中ツール、nextforwardwatch は**未着手の Zepp OS 雛形**と判明）
- `co2-calculator-seed` は co2-calculator 用の元データ生成スクリプトで独立アプリではない(呼び出し文言は co2-calculator 側に統合)。
- `tmp_scratch` はゴミ/一時ファイルのみ、アプリではない。
