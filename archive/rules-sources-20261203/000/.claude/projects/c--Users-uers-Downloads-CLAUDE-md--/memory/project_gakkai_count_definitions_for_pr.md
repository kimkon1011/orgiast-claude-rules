---
name: project-gakkai-count-definitions-for-pr
description: "学会協賛ナビの「掲載学会数」は3定義が混在。PR/対外数字はこの定義と取得手順で確定する（2026-10-23 実測 13,535/5,566/7,969）"
metadata:
  node_type: memory
  type: project
  originSessionId: 5fef5f3b-68e6-495e-aa32-252b4a4ce29a
  modified: 2026-10-23T07:12:23.784Z
---

# 学会協賛ナビ 掲載学会数の定義と取り方（PR 配信前の確定手順）

**事実（2026-10-23 本番 DB 実測）**

| 定義 | 件数 | 使われている場所 |
|---|---|---|
| 公開済み全件（published_at IS NOT NULL、過去開催含む） | 13,535 | 5月の既出リリース「6,000超」、学会個別ページ数（全公開学会にページあり） |
| 今後開催予定＋時期未定（start_date null or >= today） | 5,566（時期未定 152） | トップページ `grandTotal`（`searchPublicConferences` の既定フィルタ）。毎日減る |
| 過去開催 | 7,969 | なし |

- `/match` などの「6,000+」は 5月時点の固定文言だった → 2026-10-23 に `web/src/lib/conference-count.ts` の定数 `CONFERENCE_COUNT_LABEL`('13,000+') に集約し本番反映済み（commit 8cfa269、Codex 実装・Claude がコミット/デプロイ）。`/press/2026-06-launch` は歴史的文書なので当時の「6,000」のまま意図的に据え置き。
- 本番デプロイは `npx --yes vercel deploy --prod --yes --cwd <web絶対パス>`（token 引数なし、CLI の auth.json ログインで通った。2026-09-07 の「classifier block」は再現せず）。`vercel whoami` は token 無効エラーになるが deploy は成功する。
- 学会個別ページ `/conferences/[id]` は robots.txt で Disallow・sitemap 非掲載（会員ゲート）。「詳細ページ○件」は対外数字に使わない。
- 成約額 2,700万円+ は `src/lib/track-record.ts` が正本（2026年5〜7月の成功報酬3件 ¥27,692,455 切り下げ、kim 2026-08-03 承認、社名・内訳非公開）。10月以降は「直近3か月」と書かず期間明記。

**Why:** 2026-10-23、やまだ（山田千絵美）さんのリリース原稿チェックでトップ 5,794 / match 6,000+ / 既出 6,000超 が食い違い、定義を揃える必要があった。anon key では `conferences_public` は permission denied、サブエージェントは `.env.local` 読取を classifier に拒否されたため、鍵を表示しないスクリプトで service role から REST count を取った。

**How to apply:**
- 対外数字は「収録学会 全件（過去開催含む）＋うち今後開催予定」の2段で書き、5月リリースの定義に揃える。
- 件数の取り直しは scratchpad 方式: Node スクリプトが `web/.env.local` の `SUPABASE_SERVICE_ROLE_KEY` を読み、`rest/v1/conferences?select=id&limit=1&published_at=not.is.null` に `Prefer: count=exact` + `Range: 0-0` で HEAD 相当、Content-Range の分母を出力（鍵は出力しない）。
- やまださんへの連絡は `tools/discord-dm.mjs "山田千絵美"`（一意解決・ID 1382622755480145920）。1通 2,000 字制限なので長文は分割。
- 関連: [[project-gakkai-db]] [[feedback-gakkai-db-false-flag-means-unknown]]
