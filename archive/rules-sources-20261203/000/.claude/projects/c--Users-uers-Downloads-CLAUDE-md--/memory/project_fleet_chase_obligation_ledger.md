---
name: project-fleet-chase-obligation-ledger
description: fleet-mail の依頼を「完了の証拠が出るまで追う」債務台帳 tools/fleet-chase.mjs（kim-PC 専用、2026-10-18 着手）。期限切れ=完了ではない。設計上の判断と、既存の watchdog/convergence-watch との役割分担
metadata:
  node_type: memory
  type: project
  originSessionId: f697a78c-c9cc-4617-9cfa-c5abe6a04071
  modified: 2026-10-18T08:38:36.166Z
---

kim 指示（2026-10-18）「送った先の Claude Code が実行したか回収していない。配布ルールも無視される。完了するまで追え。あきらめずに最後まで」を受けて作った仕組み。ブランチ `feat/fleet-chase`（orgiast-claude-rules）。

**実測の出発点（2026-10-18 kim-PC）**: 送信 95 件中 35 件、受信 43 件が未完了のまま GAS の expired で消えていた。受信提示 hook は新着順 11 件だけ、「期限切れ N 件は除外」で古い依頼ほど永久放置。GAS の SLA は「未読 2h/6h」だけで seen 後は誰も追わない。

**設計の要点（コードから読めない判断）**
- 台帳 `~/.claude/fleet-chase/ledger.json`。GAS/inbox の status は偽装しない。閉じるのは「証拠」か kim の `--cancel` だけ。
- 完了証拠: 送信=mail-get が done かつ返信がブロッカーでない／受信=inbox done。**判断依頼は pending-decisions が 'batched' 止まり**（answered を書くコードが無い）ので、`~/.claude/fleet-answers/<id>.json`・`--reply` ログ・`ackAt` を証拠にした。
- ブロッカー返信（権限なし・判断待ち・exit≠0）は kim-PC 側の inbound 債務に自動変換（「相手がやれない→kim-PC がやる」の受け渡し。PR #836 の cr568 マージ権限なし型）。
- エスカレーション: L0 再送(72h) → L1 宛先 poll 停止なら担当者 DM(24h) → L2 催促(24h) → L3 kim 日次ダイジェスト。**ビーコン不明は停止扱いにしない**（fail-open。停止扱いにするとビーコン障害中に全件黙って止まる）。
- 初回取込は **7 日より古い依頼を stale**（30 日にすると「着手不要」の訂正まで 60 件を一斉再送する嵐になる）。必要なものだけ `--revive`。
- kim-PC 自身の債務は hook `fleet-chase-context.mjs` が毎セッション最古順に出し、`--work` が headless Claude で最大 2 件/6h 間隔/5 回まで自動消化。
- mail-get の timeout は 15 秒（kim-PC は CPU 飽和で GAS 応答 3〜8 秒。5 秒では取得失敗が常態化）。
- 送信上限は **3 通/宛先/回**（PR #872）。初回取込で作業用011 宛 open が 14 件あり、一斉再送すると相手セッションに 14 件注入される。超過分は rate-limited で 30 分後に続き。
- 自動配達の note（cafe-digest-deliver 等）は why に `[報告・返信不要]` を付けないと fleet-chase が「未回収の依頼」として再送し続ける。新しい自動送信を作るときは必ずタグを付ける。
- 役割分担: fleet-mail-watchdog=未配達 SLA、fleet-convergence-watch=hook/キー/main 遅延の配布収束、fleet-chase=依頼の完了回収＋（第2弾）行動ルール遵守率の全PC回収。

**How to apply:** 「○○PCに依頼して」で終わらせない。送った依頼は fleet-chase が追うが、kim-PC 側に落ちた債務（hook 表示）はセッションで取り上げて `--reply` で証拠付きで閉じる。[[feedback-handoff-regret-root-cause-every-time]] [[feedback-concurrent-sessions-share-worktree]]
