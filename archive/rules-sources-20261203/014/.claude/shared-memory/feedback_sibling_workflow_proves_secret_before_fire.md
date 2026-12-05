---
name: feedback_sibling_workflow_proves_secret_before_fire
description: 定時ジョブの発火前でも「同一 GitHub secrets を使う兄弟ワークフローの success」で secret 正当性を代理証明できる。手動 dispatch での前倒しは副作用があるので避ける
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 6d07157a-f2b4-4886-b8ae-7c940ba48346
  modified: 2026-09-13T19:54:29.217Z
---

**定時ワークフローの「発火したか」は待つしかないが、「発火したら成功するか」は待たずにほぼ全部証明できる。**
2026-09-14 の督促 cron 検証（発火 09:00 JST / セッション開始 04:44）で実際に使った切り分け:

| 論点 | 待たずに証明する方法 |
|---|---|
| GitHub secret（`CRON_SECRET`/`APP_URL`）が正しいか | **同じ secrets を参照する兄弟ワークフローの直近 success を見る**。値が違えば相手が 401 で赤くなるので、緑＝自分の secret も正しい |
| 本番にエンドポイントが載っているか | route が `dryRun` を実装しているなら **`?dryRun=1` で叩く**（副作用ゼロでロジックと実データまで確認できる） |
| 実行に必要な env が本番にあるか | `vercel env ls production`（値は Encrypted でも**名前は見える**） |
| Bot の投稿権限があるか | Discord API の guild roles + channel overwrites から**実効権限を計算**する（`ADMINISTRATOR` なら全部可）。投稿して試さない |
| 記録テーブルの初期状態 | select して空を確認＝baseline。**空なら「まだ一度も動いていない」が確定** |

**Why:** 「発火前だから分からない」で終わらせると、失敗が判明するのは翌日になり1日失う。逆に
**手動 `gh workflow run` で前倒し実行すれば一発で分かるが、副作用が実在する**——この時は 05:00 に
社員1名（百瀬かなうさん）へ督促DMが飛ぶところだった。通知は 09:00 に届く設計なので、深夜に前倒しする理由がない。
かつ 3日 dedup があるため 09:00 の本来の実行は二重投稿にならない（＝前倒しは「1回余計に鳴らす」だけの損）。

**How to apply:**
- 定時ジョブの検証を頼まれて発火時刻前なら、まず**兄弟ワークフロー**（同じ secrets/同じデプロイを叩く別ジョブ）の
  `gh run list` を見る。それだけで secret 系の疑いは消える。
- route に `dryRun` があれば必ず使う。無いなら**付ける価値がある**（検証のたびに実通知を鳴らさずに済む）。
- 手動 dispatch の前に「この実行で**誰に**何が飛ぶか」を必ず列挙する（`items` の `ownerName` × `staff_members.discord_user_id`）。
  飛び先が実在人なら、設計された時刻まで待つのが既定。
- 待つと決めたら、次セッションが数秒で終われるよう**確認コマンドと「緑だった切り分け表」を next-session.md に残す**。
  0件だったときの疑い先が「schedule が発火していない」の1点に絞れていると、次が速い。

関連: [[feedback_wiring_that_never_fires]] [[project_cron_liveness_monitor]] [[feedback_gh_schedule_delay_causes_double_generation]] [[project-aujust-two-branch-trap]]
