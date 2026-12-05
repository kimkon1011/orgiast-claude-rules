---
name: feedback-supabase-credentials-never-reask
description: Supabase DB の connection string / password を user に再聞きしない。一度受け取った値は .env.local に永続化 + 過去 transcript から復元する。全プロジェクト共通の絶対ルール
metadata:
  type: feedback
---

# Supabase 接続情報の再聞きは絶対禁止

過去に user から受け取った Supabase の DB password / connection string / project ID は、以後一切 user に聞き直さない。

**Why:**
2026-06-11、EOラーニング企画アプリで migration 適用時に、過去セッションで共有済みの DB password `4c@dN6/EEuUKuK-` を「念のため」と再聞きしようとした → user から「だとしたら、今後は絶対に聞かないようにルール化してください。こちらの手間を掛けさせないように徹底してください」と強い指示。
[[feedback_never_handoff_doable_work]] / [[feedback_max_automation_minimum_handoff]] の延長で、credentials も「直接できる作業」に該当する（過去履歴から復元できるため）。

**How to apply:**

## 1. プロジェクト着手時に必ず復元を試みる順序

1. **`.env.local` の `SUPABASE_DB_URL` を最優先で読む**
   - 形式: `postgresql://postgres:***REDACTED***@db.<PROJECT_ID>.supabase.co:5432/postgres?sslmode=require`
   - これがあれば即座に `pg.Client` / `psql` / `supabase db push --db-url` で接続可能
2. **無ければ過去 transcript を検索**
   - `c:\Users\uers\.claude\projects\c--Users-uers-Downloads-CLAUDE-md--\*.jsonl` を grep
   - `SUPABASE_DB_PASSWORD` / `4c@dN6` などキーワードで
   - 見つけたら `.env.local` の `SUPABASE_DB_URL` に組み立てて永続化（次回以降 1 で済む）
3. **PROJECT_ID は production HTML の `_next/static/chunks/app/login/page-*.js` から `https://[a-z0-9]+\.supabase\.co` を grep して特定可能**（Vercel SSO ありでも login ページの client bundle は公開）
4. **どうしても見つからなければ user に依頼** — その際は「過去履歴/.env.local 両方確認したが見つからなかった」と明示する

## 2. 接続するホスト/ユーザーの組み立て

| 接続先 | host | port | user |
|---|---|---|---|
| Direct (推奨。pooler の tenant lookup でハマるため) | `db.<PROJECT_ID>.supabase.co` | 5432 | `postgres` |
| Session pooler | `aws-0-<region>.pooler.supabase.com` | 5432 | `postgres.<PROJECT_ID>` |
| Transaction pooler | 同上 | 6543 | 同上 |

pooler は `ENOTFOUND tenant/user postgres.X not found` で詰まることが多い。**Direct を最初に試す**。

## 3. .env.local への永続化テンプレ

```
# Claude が migration を流すための DB 接続情報のみ手動で永続化。
# Encrypted な Vercel env は pull で空文字になるが、これは self-managed。
# ⚠ パスワードに含まれる @ / : / / は必ず URL エンコード（@ → %40, / → %2F, : → %3A）
# 例: 4c@dN6/EEuUKuK- → 4c%40dN6%2FEEuUKuK-
SUPABASE_DB_URL="postgresql://postgres:***REDACTED***@db.<PROJECT_ID>.supabase.co:5432/postgres?sslmode=require"
```

`.env.local` は `.gitignore` 済み（Next.js 標準）なので git に流れない。

### 3.1 pg.Client 接続時の罠（2026-06-11 追記）

pg-connection-string v2 系の最新ビルドで `sslmode=require` が `verify-full` 扱いに変わり、Supabase の self-signed cert で `self-signed certificate in certificate chain` エラーになる。
**URL を自前パースして Client に直接渡すのが確実**：

```javascript
const u = new URL(process.env.SUPABASE_DB_URL);
const client = new pg.Client({
  host: u.hostname,
  port: Number(u.port) || 5432,
  user: decodeURIComponent(u.username),
  password: ***REDACTED***,
  database: u.pathname.replace(/^\//, '') || 'postgres',
  ssl: { rejectUnauthorized: false },
});
```

## 4. 鮮度確認 / Reset 対応

- 接続失敗（authentication failed）になった場合のみ user に再依頼する（このときも理由を明示: 「過去パスワードで認証失敗、Reset 済みか変更されたとみられるため」）
- Reset 後の新 password も即座に `.env.local` に書き戻す

## 5. ONBOARDING への反映

このルールは全プロジェクト共通なので [[project_orgiast_onboarding_guide]] に §「Supabase 接続情報は再聞き禁止」として追記する（2026-06-11 反映済み）。
