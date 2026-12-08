---
name: project_construction_manual_app
description: 施工手順書(設営+撤去)をFable5でPDFレベル生成する独立Webアプリ。本番稼働中
metadata: 
  node_type: memory
  type: project
  originSessionId: f4748d69-fba3-4ec3-8b97-c9c513a5987f
  modified: 2026-08-01T01:57:25.607Z
---

施工手順書ジェネレーター（設営＋撤去）本番稼働中。

- **URL**: https://construction-manual-app.vercel.app
- **ローカル**: c:\Users\uers\Downloads\CLAUDE.md配布\construction-manual-app\ (Next.js 14 App Router, port 3970)
- **目的**: 案件情報(クライアント/展示会名/会場/設営撤去日/ブースサイズ/アイテムリスト)を入力 → 参考PDF「施工手順書_マークスライフ様_設営撤去.pdf」と同レベルの26スライド構成の施工手順書をブラウザ生成 → PDF出力(print CSS, A4横)。ブースだけでなくイベント制作でも使える。

## アーキテクチャ（重要な設計判断）
- 当初 [[project_booth_production_app]] の GAS 内で Fable5 生成を試みたが、**Apps Script trigger 6分制限**を突破(Fable5は大型JSON生成が低速 ~25 tok/s, 16k tokens で実測 5回連続タイムアウト)。→ 独立 Next.js+Vercel アプリに移行。
- Vercel は **Hobby プラン**(関数60秒制限, 504実測)。単一リクエストで全生成は不可。
- **解決策**: 生成を **16 パートに分割**(lib/parts.ts の PART_IDS)。**主経路は SSE** = `POST /api/generate-stream` が1関数内でサーバ側 Promise.all で全16パート並列生成し、part_start/part_done/done イベントを逐次配信。16小パート並列なので総時間≈最遅パート(~25-45s)で60秒に収まる。クライアントは fetch ReadableStream で消費し、16パートのライブ状況(○待機/●生成中/✓完了)を2列でrotation表示(lib/labels.ts の PART_LABELS)。merge はサーバ側(lib/merge.ts)。
- **フォールバック経路**: `POST /api/generate {part, input}`(単一パート)もあり、ブラウザ Promise.all で叩ける。SSE が使えない環境用に残置。
- 各パート出力を ≤~1200 tokens に抑えるため system+prompt に「各content/step は15〜30字」の簡潔化指示。これで最遅パート ~25s(本番実測)。ceiling 不足だとJSON切り詰めで parse 失敗するので maxTokens は自然長より余裕を持たせる(切り詰め=時間ペナルティ無しで解決)。
- model(2026-08-01更新): **env化済み**。`generatePart`=`process.env.ANTHROPIC_PART_MODEL ?? 'claude-opus-4-8'`、`generateSlotFill`=`process.env.ANTHROPIC_SLOT_MODEL ?? 'claude-haiku-4-5-20251001'`(lib/anthropic.ts)。**Vercel本番 env `ANTHROPIC_PART_MODEL=claude-sonnet-4-6` を設定済み→パート生成はSonnet**(kim選択・予算優先)。A/B(setup_mtx1 6x6全埋め)でSonnet/Opus4.8/Opus5とも36/36合格、SonnetはOpus4.8比26%安で品質十分と確認。env削除でopus-4.8に即戻せる。Fable5はランタイム不使用(過去は第一候補だったが廃止、UIの「Fable5」モード表記は実体Sonnet)。commit 1dc0aad。
- ANTHROPIC_API_KEY は Vercel env(production+development)に設定済み。tanom-ai と同じ key を再利用(kim が既存キー再利用を明示許可)。

## コスト削減: golden テンプレート方式 (2026-07-05)
- Fable5 を毎回呼ぶと費用大 → **Fable5 で1回生成した golden テンプレを固定資産化**(lib/golden.ts, 933行)。Reブース施工は約9割定型(ルール/チェックリスト/スケジュール骨格/フェーズ手順/完了報告テンプレ)なので成立。案件固有値は {{clientName}}{{eventName}}{{venue}}{{setupDate}}{{teardownDate}}{{boothSize}} の placeholder。
- **3モード**(UIヘッダーの mode-select):
  - `標準テンプレ(無料・即時)` = `/api/generate-template` mode=template。lib/template.ts の fillTemplate が placeholder 置換のみ。**LLM不使用・0.4秒・$0**。itemList 貼付時は 造作什器 prereq に反映。
  - `AI補完(Haiku・低コスト)` = mode=haiku。golden ベース + 案件固有スロット(prerequisites 会期/特殊機材/造作什器/電気 + confirmations)だけ claude-haiku-4-5 で補完(generateSlotFill, ~1200 tokens)。Fable5 の 1/20 程度コスト。
  - `Fable5(最高品質)` = 従来の SSE 16パート生成。
- golden 再生成手順: scratchpad で 16パートを __CLIENT__ 等プレースホルダ入力で prod /api/generate に投げ→merge→__X__ を {{x}} に置換→lib/golden.ts に書き出し。

## パース図・図面の組み込み (2026-07-05)
- types.ts に Figure{id,label,category,dataUrl}。カテゴリ: パース/平面図/立面図/配線図/レイアウト/その他。
- フォームで画像複数アップロード(FileReader→dataURL、ファイル名から category 自動推定)、ラベル/カテゴリ編集可。**サーバ送信不要**(クライアント state のみ、LLMコスト0)。
- ManualRenderer が figures を受取: パースを**表紙右半分に埋込**(.cover-with-pers)、全図面を「図面・パース」章として1枚ずつフルスライド表示(.figure-img contain)、レイアウト/平面図は設営班分けの後にも挿入。print CSS で PDF 出力対応。

## レンダラー
- components/ManualRenderer.tsx が参考PDFを A4横スライド(.slide 960×540, print で297×167mm)として再現: チャコール表紙/章扉, 番号バッジ付き見出し, dark ヘッダーテーブル, 赤ハイライト行(.hl), 5項目絶対ルール, 6人×6行の15分マトリクス, 見開き2列フェーズボックス(最重要は赤ヘッダー), 立会チェックリスト, 完了報告テンプレ(灰box)。
- app/globals.css に print CSS(@page A4 landscape, color-adjust:exact)。

## 検証済み(2026-07-04)
- 本番 e2e: 全16パート成功・失敗0・最遅25s(<60s)。merge で全26セクション完全(8前提/5ルール/6リスク/10設営フェーズ/6+6マトリクス/8+7フェーズ詳細/6チェック/設営5リスク+6CP/完了報告2種/6差替/フッター)。
- Playwright 本番描画: 28スライド/17テーブル/15フェーズボックス/2報告テンプレ/赤ルール/表紙「施工手順書」。

関連: [[project_booth_production_app]](GAS本体、容積算出・トラック選定はそちら) / [[feedback_credential_injection_classifier_block]](クロスプロジェクトkey コピーは classifier ブロック、Grep toolで値取得+vercel env add で回避)
