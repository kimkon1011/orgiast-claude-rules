---
name: feedback-progress-check-ran-but-report-never-reached-kim
description: auto-progress の定期確認は動いていたのに、kim 依頼の進捗が owner-dm の保留(daily-limit/digest-only)に落ちて届かず、kim が「進捗どう？」と聞く羽目になった型
metadata:
  node_type: memory
  type: feedback
  originSessionId: b76e7d73-0213-4fbf-be28-bb8040abdb57
  modified: 2026-11-11T05:13:28.291Z
---

kim「進捗どう？聞くのも手間。前から頼んでいるのになぜ実装されない？」（2026-11-06、tl;dv→Drive 案件 b76e7d73）。

実測の原因: OrgiastAutoProgressWatch は毎時 check を実行していた。しかし通知は `tools/lib/owner-dm-policy.mjs` が kind=automatic を digest-only、1日8件超を daily-limit として `~/.claude/logs/owner-dm-deferred.jsonl` に回し、207行がほぼ status=open のまま放置されていた。朝夕のダイジェストは件数と件名だけで、kim-inbox は4,036件あり埋もれていた。さらに check の出力が `[]` だったため、報告の中身が「判定不明」になっていた。

対策（PR #1616 マージ済み）: kim 本人依頼の行（owner=kim・transcriptPath・label あり）は保留の対象外にし、状態が変わったときだけ kim-inbox へ「依頼名／いまの状態／kim の次の1手／Claude の次の手」を届ける。ダイジェストには最大10件の状態と nextKim を載せる。

再発（2026-11-09、kim が再び「進捗どう？」と質問）: PR #1616 の後、info は11/6〜11/8で14件届いていた。しかしセッション開始時の kim-inbox 表示が127件・846行あって埋もれていた。さらに、kim の操作が必要な状態（tl;dv の自動化スイッチがオフ）なのに nextKim が空だったため、毎回再提示される ask にならなかった。対策の本筋は「kim の操作待ちそのものを無くす」こと。今回は tl;dv 標準ワークフローをやめ、Claude 側の毎時ジョブ OrgiastTldvDriveSync（tldv-drive-backfill.mjs --all、PR #1798）に置き換えた。

3回目（2026-11-11）の実測で、自動で進まない原因がさらに3つ見つかった:
- 自動再開が元セッションに届いていなかった。runChild が cheap-code／codex 経路を選ぶと `--resume` が捨てられ、結果は「成果記録なし」のまま。PR #1879 で claude レーンに固定し、11/11 にマージした。
- start-when 予約の check に30秒の上限がある。重い確認スクリプトはタイムアウトして予約が起動しない。`--timeout 300` を付けるか、確認は25秒以内に終わる軽さにする。
- 本番の作業ツリー（~/.claude/nightly-repo）を他セッションが直接書き換えて未コミットのまま残すと、session-repo-sync が「未コミットあり、スキップ」となり、マージした修正が本番に届かない。

**Why:** 「確認している」と「kim に届いている」は別のこと。届かない確認は、kim にとってはやっていないのと同じ。
**How to apply:** --add-check の check スクリプトは、1行目に日本語の状態要約、2行目に JSON `{state, summary}` を出す形で書く（`[]` や件数だけは禁止）。「自動で確認します」と約束したら、kim-inbox に届いたことまで読み戻して確かめる。関連 [[feedback-never-handoff-doable-work]]
