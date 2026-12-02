---
status: PROMOTE
count: 3
name: feedback-commit-author-blocks-vercel-deploy
description: コミットの author メールを noreply@anthropic.com にすると Vercel が全デプロイを BLOCKED にする。git identity はリポの設定を使う
metadata: 
  node_type: memory
  type: feedback
  originSessionId: fef16aab-12a3-4676-b498-9496d9cbbc60
  modified: 2026-09-01T12:58:54.843Z
---

`git -c user.email="noreply@anthropic.com" commit` のように **author を上書きしてコミットすると、Vercel がそのデプロイを作らせない**。Vercel の画面にだけ理由が出る:

> Deployment Blocked — The deployment was blocked because the commit email noreply@anthropic.com could not be matched to a GitHub account. Ensure your git email matches your GitHub account.

**How to apply**: コミット時に `-c user.name` / `-c user.email` を**足さない**（リポの `git config user.email` をそのまま使う）。Claude の関与は **`Co-Authored-By:` トレーラー**で表せば足りる — author を Claude にする必要はない。すでに author が壊れたコミットが HEAD なら `git commit --amend --no-edit --reset-author`（push 済みの履歴は書き換えない。他セッションが push していることがある）。

**Why / 実害 (2026-09-01)**: cafe-checklist-app の日報機能で `vercel deploy --prod` が **5回連続 BLOCKED**。CLI は `Building…` まで出して **exit 0 で終わる**ため成功に見え、原因調査に1時間近く使った。REST では `readyState:"BLOCKED"` とイベント `deployment-creation-blocked` しか取れず、`errorMessage` は空、Usage API は Pro 限定で拒否。「Hobby の無料枠超過か商用判定か」と誤った仮説を立てて user にダッシュボードのスクショを頼み、そこで初めて本当の理由（自分のコミットメール）が分かった。**自分の操作を疑う前に外部要因を疑った**のが遠回りの原因。

**併せて**: デプロイの状態は CLI の出力ではなく `GET https://api.vercel.com/v6/deployments?teamId=&app=&limit=5` の `state` で確認する（`READY` 以外は出ていない）。`| tail` を付けると進捗が一切出ず hang と区別できない。

関連: [[project-vercel-deployment-creation-blocked]] [[project-cafe-checklist-app]] [[feedback-verify-claimed-completion]]

## 索引の要約
- noreply@anthropic.com で commit すると全デプロイBLOCKED。git identity は上書きしない
