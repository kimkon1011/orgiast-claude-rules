---
name: project_image_gen_lanes_down_20261120
description: 2026-11-20 夜、design-deck の写真生成経路が2つとも停止（Gemini 直API 402 残高切れ・Genspark gsk 401）。OpenRouter 画像モデルが代替候補
metadata:
  node_type: memory
  type: project
  originSessionId: 67f4cd60-f4b4-4d03-97f6-8cc04a127f75
  modified: 2026-11-20T12:28:07.578Z
---

2026-11-20 19:40 実測: media-kit-node/gen-image.mjs（~/.gemini/.env の直API）が全3モデルで HTTP 402「prepayment credits are depleted」。nightly-repo/tools/image-gen.mjs（Genspark）は gsk CLI の自己更新中に gsk.cmd が消えて失敗 → `npm install -g @genspark/cli@1.16.2` で復旧したが API トークン 401（gsk login が必要）。keyserve に genspark.env は無い。

**Why:** design-deck パイプラインは写真なしページをエラーにするため、画像経路が全滅すると企画書が仕上がらない。Gemini の入金は課金判断で kim 承認事項。

**How to apply:** 写真生成前に 1枚試し生成して経路を確認する。両方止まっていたら OpenRouter の画像モデル（booth-perse-gen.mjs が使う google/gemini-3-pro-image・openai/gpt-5.4-image-2）で visuals/<id>.png を作る汎用CLIを Codex に作らせる。対象案件: [[上場記念パッケージ企画書]]（C:/Users/uers/Downloads/ipo-package-deck/HANDOFF.md「進捗」節）。
