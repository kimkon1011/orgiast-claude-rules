---
name: reference-mercari-item-reader-playwright
description: メルカリ・ラクマは ~/.claude/tools/ の Playwright ツールで「探す」も「読む」もできる。WebSearch/WebFetch では原理的に不可能
metadata: 
  node_type: memory
  type: reference
  originSessionId: 70ae7b3f-573c-476d-9226-6d3fe8e615bd
  modified: 2026-09-20T07:44:04.646Z
---

**フリマ（メルカリ・ラクマ）は WebSearch でも WebFetch でも扱えない。**
- 個別出品は**検索エンジンにほぼインデックスされない**（新規・短命・JS描画）→ WebSearch では見つからない
- 商品ページも検索結果ページも**JS描画**→ WebFetch では footer しか返らない
- つまり「読めない」だけでなく **「探せない」**。ヘッドレスブラウザ以外に手段はない。

## 恒久ツール（2026-09-20 構築、親が独立に再実行して検証済み）

置き場所は **`C:/Users/uers/.claude/tools/`**（orgiast-main はリセットで消えるため不可 → [[feedback-orgiast-main-gets-wiped-use-persistent-path]]）

**探す**
```
node "C:/Users/uers/.claude/tools/frima-search.mjs" "<キーワード>" --sort price_asc --limit 20
```
オプション: `--site mercari|rakuma|all` / `--min <円>` / `--max <円>` / `--sort price_asc|price_desc|new` / `--limit N` / `--include-sold` / `--json`
メルカリとラクマのサイト内検索を実行し、`[サイト] 価格 商品名 + URL` を返す。

**読む**
```
node "C:/Users/uers/.claude/tools/mercari-item.mjs" <商品URL または メルカリ商品ID>
```
JSON で `title / price / condition / shipping / shipMethod / area / days / status / description` を返す。

前提: Playwright は `C:/Users/uers/.claude/tools/` に devDependency として導入済み（`node_modules/playwright` 実在を確認済み）。chromium も導入済み。

## 実装上の落とし穴（直してある。再発させないこと）

- **`waitUntil: 'networkidle'` は使わない。** メルカリもfril.jpもバックグラウンド通信が続き到達しない（ラクマは毎回60秒タイムアウトしていた）。`domcontentloaded` + `waitForSelector` にする。
- メルカリの商品ページは初期HTMLがローディングスケルトン。`[data-testid="loading-skeleton"]` が消えるまで待つ。
- 価格表記は「¥5,000」「5,000円」「5000」が混在。**3パターン全部拾う正規表現**にしてある。
- メルカリ検索結果は `li[data-testid="item-cell"]`、価格は `aria-label` か innerText から拾う。

## 試して失敗した経路（再挑戦しないこと）

- WebFetch 直叩き → footer のみ
- WebSearch で商品IDを検索 → インデックスされておらずヒットしない
- Jina Reader `r.jina.ai` のブラウザ描画モード（`x-engine: browser`）→ **401 AuthenticationRequiredError。APIキー必須で無料利用不可**
- 生HTMLから JSON-LD / `__NEXT_DATA__` → どちらも存在しない（OGPの `og:title` から商品名だけは取れる）
- 横断検索 frima-prize.com → 使えるが**レート制限が厳しく**、バースト叩きで数時間ブロックされる → [[feedback-used-market-search-must-use-cross-search]]

**教訓**: 「認証済みブラウザでしか見られない」と結論づけたのは誤り。**認証は不要で、JS描画が必要なだけ**。user に「画面を見て教えて」と頼む前に必ずこのツールを使う。

関連: [[feedback-used-market-search-must-use-cross-search]] [[feedback-orgiast-main-gets-wiped-use-persistent-path]] [[feedback-never-handoff-doable-work]]
