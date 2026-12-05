---
name: reference-vercel-api-dir-deploys-every-js
description: Vercel は api/ 直下の .js を全部 serverless function にする。テストを api/ に置くと /api/xxx.test が公開エンドポイントになる
metadata:
  node_type: memory
  type: reference
---

Vercel のファイルシステムルーティングは `api/` 直下の **`.js` を全部** serverless function として
デプロイする。したがって `api/enroll.test.js` を置くと **`/api/enroll.test` が公開エンドポイントとして
公開される**（テストコードが本番で到達可能になる）。

**実測 2026-09-13**: `orgiast-keyserve`（`https://orgiast-keyserve.vercel.app`）で Codex が
`api/enroll.test.js` にテストを置いてきたので `test/` へ移した。`node --test` は
`test/` 配下も自動で拾うのでテスト実行側の変更は不要（`require` の相対パスだけ `../api/...` に直す）。

- 拡張子が `.js` でなければ function にならない（既存の `api/keys.js.bak-20260818-205114` は無害）。
- リポジトリに `package.json` を新設するとゼロコンフィグの挙動が変わりうるので、
  追加するときは build script を持たせない。

**How to apply:** Vercel プロジェクトでは **テストを `api/` の外（`test/`）に置く**。
PR レビューで `api/` に増えたファイルは「これは公開されてよいエンドポイントか」で見る。
