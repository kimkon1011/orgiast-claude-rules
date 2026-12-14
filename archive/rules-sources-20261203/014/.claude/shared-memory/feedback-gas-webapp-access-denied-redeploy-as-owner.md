---
status: PROMOTE
count: 3
name: feedback-gas-webapp-access-denied-redeploy-as-owner
description: GAS Web アプリが設定 ANYONE なのに「アクセスが拒否されました/ドライブ アクセス権が必要です」になる時は、デプロイ記録の壊れ。所有者トークンで deployments.update(PUT、同 version)すれば URL 不変で復旧。診断は bearer fetch の差分比較
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0d34625d-ad0b-432e-bda3-a4a299d260e9
  modified: 2026-10-11T18:09:08.702Z
---

GAS Web アプリ（倉庫アプリ @59、2026-10-11）で「アクセス権を求められる」症状。`deployments.get` は `access: ANYONE / executeAs: USER_DEPLOYING` で正常、マニフェストも正常、コマンドキュー ping も生きているのに、所有者 seisaku-team の bearer でも 403「アクセスが拒否されました ドライブ アクセス権が必要です」。

**真因**: 利用中デプロイの記録そのもの（別 PC が 10-10 に `clasp deploy --deploymentId` で更新）。同じ v59 を所有者で新規デプロイすると 200 で開けた。

**復旧（URL 不変、user 操作ゼロ）**: `~/.clasprc.json` の `tokens.default` で refresh → `PUT https://script.googleapis.com/v1/projects/{scriptId}/deployments/{deploymentId}` body `{deploymentConfig:{versionNumber:<同じ>, manifestFileName:'appsscript', description}}` → bearer fetch で 200 + 画面マーカー read-back。

**Why**: 「ANYONE なのに開けない」を公開設定やログインアカウントの問題と誤診しやすい。設定値が正しくても deployment 実体が壊れていることがある。

**How to apply**:
- **1 コマンド化済み（2026-10-12）**: `node [path] --script <scriptId> --deployment <deploymentId>`
  → clasp トークン refresh → 所有者 bearer で exec を診断 → `denied` の時だけ同 version で PUT 再デプロイ → 再診断。`--dry-run` で診断のみ。exit 0=healthy。
  実測: 倉庫アプリ @59 で `{"kind":"healthy","title":"倉庫アプリ","status":200}` / exit 0（2026-10-12）。ユニットテストは `node --test tools/gas-webapp-redeploy.test.mjs`（5 pass、denied→PUT の version 不変を assert）。
  ※ 復旧分岐はモック fetch で検証済み・本番を故意に壊す実機テストはしない（PUT 自体が復旧操作のため）。
- GAS Web アプリの「開けない」は必ず **bearer fetch の差分比較**で切り分ける: 同一トークンで (a) 別アプリ (b) 問題のデプロイ (c) 同 version の一時デプロイ(作成→fetch→削除)。(c) が 200 なら deployment 記録の壊れ → 所有者で PUT。
- bearer fetch は `~/.clasprc.json` の clasp トークン（drive.file + drive.metadata.readonly で足りた）で可能。`<title>` が「アクセスが拒否されました」なら 403 ページ、アプリの title なら成功。
- `processes.list` は clasp トークンの scope 不足で使えない。ログに頼らず上の差分比較で判定する。
- 関連: [[reference-barcode-app-deploy]]（/u/N 多重ログイン起因の「ファイルを開くことができません」は別症状）、[[project-warehouse-app-bihin]]

## 索引の要約
- GAS WebアプリがANYONEなのに「アクセス権が必要」403は deployment 記録の壊れ。所有者トークンで同versionをPUT再デプロイ(URL不変)。診断はbearer fetch差分。1コマンド化=tools/gas-webapp-redeploy.mjs