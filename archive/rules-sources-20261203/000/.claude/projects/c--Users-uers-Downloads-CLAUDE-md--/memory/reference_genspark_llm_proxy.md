---
name: reference-genspark-llm-proxy
description: Genspark Pro の OpenAI互換 LLM proxy — endpoint/キーの置き場/使えるモデルと単価
metadata: 
  node_type: memory
  type: reference
  originSessionId: 1af73cee-e0d4-47a0-b944-b3ba04fce341
  modified: 2026-09-11T23:56:50.243Z
---

Genspark Pro（seisaku-team@orgiast.jp）には **OpenAI 互換の LLM proxy** がある。
前払いクレジット枠なので、従量課金プロバイダより先に使う。

```
endpoint : https://www.genspark.ai/api/llm_proxy/v1/chat/completions
認証     : Authorization: Bearer <GSK_PROXY_KEY>
キー     : ~/.claude/genspark-proxy.env
呼び出し : node tools/llm-ask.mjs --provider genspark [--model X]
```

**キーは2種類ある。混同しない。**
- LLM proxy 用 `gsk-eyJ...` → `~/.claude/genspark-proxy.env` の `GSK_PROXY_KEY`
- Tool API (`gsk` コマンド) 用 `gsk_...` → `~/.claude/genspark.env` の `GSK_API_KEY`

CLI 本体は `npm i -g @genspark/cli`（bin は `gsk`）。`gsk me` でプランとクレジット残高。
`gsk init-opencode` がこの proxy の設定一式（モデル一覧と単価つき）を吐くので、
モデルが増えた時はこれを再実行して確認するのが速い。

## 単価（クレジット / 100万トークン、input / output）

`gpt-5.6-luna` 110/660 ・ `deep-seek-v4-flash-vision-exp` 121/363 ・ `minimax-m3` 165/660 ・
`gemini-3.8-flash` 412.5/2062.5 ・ `claude-haiku-4-5` 550/2750 ・ `glm-5p3` 770/2420 ・
`claude-sonnet-5` 1100/5500 ・ `claude-opus-5` 2750/13750（1M context）。
他に gpt-6-astra / gpt-5.6-sol / grok-4.6 / kimi-k3 / gemini-3.1-pro など計36モデル。
Gemini はネイティブ形式の別 proxy もある（`/api/llm_proxy/gemini/v1beta`）。

## 既定モデルは gpt-5.6-luna（minimax-m3 を選ぶな）

`minimax-m3` は推論型で、**1語の回答にも出力229〜446トークンを消費**する（luna は7トークン）。
単価は同じ 660 でも**実質50倍高く**、`max_tokens` が小さいと `finish_reason: length` で
**空文字を返す**。実測で判明したので既定から外した。

## 使用禁止

`claude-fable-5` / `claude-fable-5-1` も proxy 上に存在するが、別課金枠のため組織ルールで全用途禁止。
`llm-ask.mjs` はモデル名に `fable` を含む指定をエラーで弾く。

関連: [[feedback-cost-effectiveness-first]] [[feedback-no-fable5-subagent]]

## Tool API 側（`gsk` コマンド・前払い枠）

画像生成もここから引ける。**OpenAI 従量より先にこれを使う**。

| 用途 | 経路 |
|---|---|
| 画像生成 | `node tools/image-gen.mjs "<英語プロンプト>" --out out.png --json`（`gsk img` のラッパー、PR #384） |
| Web 検索 / 本文抽出 | `node tools/web-search.mjs "<query>" --provider gsk` / `--crawl <url>`（PR #380） |
| Claude Code 用スキル生成 | `gsk init-skills --agent claude -o .gsk/skills`（60個。**ベンダー成果物なのでコミットしない**。`.gsk/` は .gitignore 済み） |

**実測 2026-09-13**: 1024x1024 の画像1枚 = **44〜45 クレジット**。`gsk me` の残高が
124946.7 → 124901.7 → 124857.7 と減り、OpenAI 従量ではなく前払い枠から引かれることを残高差分で確認済み。
既定モデルは `gsk img` の既定 `nano-banana-2-flash-lite`。参照画像を渡す回は**リトライ時も必ず `--ref` を付ける**
（忘れるとテキストから作り直され元画像が黙って捨てられる）。

詳細は repo の `docs/genspark-tools.md`。残高監視は `gsk me` で取得できる。
