---
status: PROMOTE
count: 4
name: feedback-handoff-audit-route-gh-api-overreach
description: 夜間handoff-auditが生成する「再発防止の経路」は automation-routes.json の汎用トークンを流用するため誤経路が混入する。特に GitHub 個人アカウント宛リポジトリ移管の受け入れは API 不可（メール1クリックが唯一）で、route「gh api」は誤り。TODO の経路文字列を鵜呑みにせず実測してから従う
metadata:
  node_type: memory
  type: feedback
  originSessionId: 3b642a2a-bfb0-4605-b142-7eac57f5de8b
  modified: 2026-10-04T15:34:27.876Z
---

`[handoff-audit:<id>] ...（再発防止の経路: gh api）` 形式の TODO は、**経路文字列が自動生成**である。夜間監査（`tools/handoff-audit-nightly.mjs` + `handoff-audit-gate.mjs`）は、プロンプト118行で「routeは下記knowledgeのroute又はautomation-routesの値をそのまま引用する」と指示し、`tools/automation-routes.json` の `CLI` 配列に**素の `"gh api"`** が入っているため、GitHub 関連のどんな手渡しにも `gh api` が流用される。`mergeKnowledge` が confidence=high で knowledge に追加 → `enqueueTodos` が TODO を生成する。

2026-10-03T18:00-18:01Z に4件が同時昇格（`~/.claude/handoff-audit-promotions.jsonl`）: 移管承認／移管を古川Mac実行として手渡す／クラウドにファイルが無いと断定／GitHub App のリポジトリ追加承認。4件とも route=`gh api`。

**実測（2026-10-05、cr568）— 移管受け入れは API 化できない**:
- `gh api repos/cr568/assign-app/transfer --method GET` → 404、`--method PUT` → 404（存在するのは起動の `POST /repos/{owner}/{repo}/transfer` のみ）
- 公式docs: 個人→個人の移管は新 owner が**確認メールの指示で受け入れる**、**1日で失効**。受け入れ用 API は無い
- `gh api user/repository_invitations` は生きているが個人宛移管は現れない
- 自動化できるのは (a) 受け入れ先の種別判定（org なら `create_repository` 権限があれば POST 一通で即完了）(b) 完了の read-back（`gh api repos/<owner>/<repo> --jq .owner.login`）まで

**Why**: 経路を鵜呑みにして gh api を探すと「自動化できるはず」と誤認し、無い API を探して空振りするか、userに「なぜ手動なのか」を正しく説明できなくなる。逆に正しくは「個人宛の1クリックは rule 3 の正当な手渡し」で、改善点は**渡す前の受け入れ先種別の判定と期限1日の明示**だけ。

**How to apply**:
- `[handoff-audit:*]` の「再発防止の経路」は**仮説**として扱い、従う前に必ずその経路を実測する（今回のように HTTP 404 / 公式docs で否定されることがある）。
- 正本修正は `automation-routes.json` の CLI 配列から素の `"gh api"` を外し用途限定の文字列へ置換＋knowledge に正しい route を1件追加。**cr568 は上流に push:false（実測）なので write 権限PCへ渡す**（[[feedback-fork-pr-never-automerges]]）。
- 検証記録: `[path]`

関連: [[reference-cross-account-transfer-vercel-github]] [[feedback-fork-pr-never-automerges]]

## 索引の要約
- handoff-auditの「再発防止の経路」は自動生成＝要実測。個人宛repo移管の受け入れはAPI不可（メール1クリック）でroute「gh api」は誤り