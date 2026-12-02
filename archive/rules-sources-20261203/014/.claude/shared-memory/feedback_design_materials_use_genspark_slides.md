---
name: feedback-design-materials-use-genspark-slides
description: 見せる資料（提案書・企画書・営業スライド）は「ハイブリッド企画書モデル」で作る＝写真ビジュアル=Gemini画像モデル／文字・数字の組版=Claude／写真配置の文法=Genspark参照。Claude単独のHTMLもGenspark単独も不採用（kim 2026-09-19 決定・全PC共通）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 6701b712-b0cd-49ca-8f0a-ae2e5e7ba02b
  modified: 2026-09-18T17:25:23.683Z
---

**見せる資料は「ハイブリッド企画書モデル」で作る。** kim 2026-09-19 の評価: Claude v3 は「写真の使い方がダメ、文字・数字の見せ方は良い」／Genspark AI Slides は「写真の配置は良い、数字やテキストの見せ方はダメ」／Gemini 画像モデルは「単発ページの完成度が最高」。→「それぞれの AI の良いところを活かし、伝えたい内容が統合された企画書作成モデルを作って」。

**分担（守る）**
| 担当 | 役割 | やらない |
|---|---|---|
| Claude | 構成・原稿・**文字と数字の組版**（HTML/CSS: 1ページ1メッセージ・見出し14字以内・本文3行以内・数字96px級・余白≥96px） | 写真をCSSで暗くする／小さく置く／スクショ拡大 |
| Gemini 画像モデル（`media-kit-node/gen-image.mjs --img`） | 実写真2〜4枚＋社長パースから**文字なし**の大きなビジュアルを合成（写真面積40%以上か全面） | 数字・表・図解・文字 |
| Genspark AI Slides | 写真配置の**文法の参照**（面積比・余白・見出しと写真の関係）。そのまま採用しない | — |

**Why:** Claude 単独は写真で3回差し戻し、Genspark 単独は文字で差し戻し。修正のたびに kim が目視レビューする負担が最大コスト。分担を固定すれば「写真は生成し直す／文字は Claude が直す」と修正先が一意になる。

**How to apply:**
- パイプラインは `media-kit-node/deck-hybrid/`（pages.json → gen-visuals.mjs → build.mjs → preview.mjs）。ルールリポ skill `design-deck` ／ ONBOARDING §1.19.2 がこのモデルを指す（2026-09-19 に Genspark 一本→ハイブリッドへ改定）。
- 写真選定基準（kim 厳命）: まばら／設営中／床にゴミ／私的集合写真は不可。他社ロゴが大きければモザイク。社長提供パースがあれば AI パースは使わない。素材は Drive「Reブース写真素材（企画書用）」`1hRRRV2hAXH_cjoFOd_YF0KPFE-xwrIgb`。
- 対象外: 学会1枚資料のような定型量産物・数表主体の実務資料（従来の HTML→PDF）。
- Canva MCP は写真投入に公開URLが必要で分類器に止まる→使わない。
- 関連: [[project-gakkai-mediakit-and-ad-lp]] §15。
