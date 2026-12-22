---
name: reference-openai-primary-sources-fetchable
description: "openai.com 本体は WebFetch 403 で取れない。OpenAI の一次ソースは developers.openai.com（チェンジログ/モデル一覧）を使う。併せて AWS What's New で GA 日を裏取り"
metadata: 
  node_type: memory
  type: reference
  originSessionId: 0b1129f0-5fe0-455d-9a40-04f9d1ee75ee
  modified: 2026-09-13T17:33:51.305Z
---

# OpenAI の一次ソースは `developers.openai.com` で取る（`openai.com` は 403）

2026-09-14、AIニュース提案の真偽確認（P-0043: GPT-6 Astra のリリース確認）で実測。

**取得できた（一次ソース）:**
- `https://developers.openai.com/api/docs/changelog` — API チェンジログ。日付ごとに「Released <model> …」の項があり、
  提供面（`v1/responses` / `v1/chat/completions`）と移行ノート（非対応パラメータ等）まで載る。**リリース日と正式名称の一次ソースはこれが最速**
- `https://developers.openai.com/api/docs/models` — 公式モデル一覧。モデル ID 文字列・alias・snapshot の有無が分かる
- `https://developers.openai.com/api/docs/*` は **`platform.openai.com/docs/*` からの 301 転送先**（WebFetch は転送を自動追従しないので、
  最初から developers. 側を指定した方が1往復減る）
- `https://aws.amazon.com/about-aws/whats-new/YYYY/MM/<slug>/` — AWS 公式。`Posted on: <date>` 付きで **GA 日**が確定する

**取れなかった（403 Forbidden = ボット遮断。ページ不在の証拠ではない）:**
- `https://openai.com/index/<model>/`（本体アナウンスブログ）
- `https://openai.com/news/`
- `https://help.openai.com/en/articles/...`（ChatGPT Release Notes 等）

**How to apply:**
- OpenAI 関連の「正式リリースか」を確認するときは、`openai.com` 本体ではなく
  **developers.openai.com の changelog + models、次に AWS What's New** の順で当たる（3系統そろえば十分強い）。
- 本体ブログしか出典が無い場合は **403 を「無い」と書かない**。[[feedback-external-state-claim-via-primary-source]] と同じ扱いで「未確認」と明記する。
- `help.openai.com` の記事番号を出典に使う既存記録があるが、当方の WebFetch では 403 になるため**再取得は期待しない**。

関連: [[feedback-external-state-claim-via-primary-source]] / [[project_orgiast_keyserve]]
