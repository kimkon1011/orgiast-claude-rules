---
name: project-meeting-prep-and-comms-hub
description: 打合せ前日の自動準備（ブース案件=作業用014・他=作業用008）と、連絡を毎時 Drive「案件情報ハブ」へ集約する仕組み（2026-11-02 着手）。設計判断と未解決事項
metadata:
  node_type: memory
  type: project
  originSessionId: 37b767df-0da1-4649-923e-1373275d8083
  modified: 2026-11-20T04:49:46.620Z
---

kim の依頼（2026-11-02）で着手した仕組み。

- 案件情報ハブ: kim-PC の `tools/comms-hub-sync.mjs` が、毎時 :15 に Gmail（kim@・seisaku-team@）・LINE・Discord・Plaud・tl;dv を取り込み、Drive の「案件情報ハブ」に書き出す（index.json、cases/<案件ID>、daily、unassigned）。他アカウントの Claude は Drive コネクタでここを読む。ブランチは feat/comms-hub-sync（worktree `Downloads/ocr-wt-commshub`）。
- 打合せ準備: kim-PC の `tools/meeting-prep-dispatch.mjs` が毎日 07:00 に、翌日の打合せと進行中案件を抽出し、fleet-mail（prompt）で担当PCの Claude を起動する。毎時 :40 の `--collect` が結果を回収する。ブランチは feat/meeting-prep（worktree `Downloads/ocr-wt-meetingprep`）。
- 設計判断: 元の予定の説明欄は変えず、kim@ に専用カレンダー「📋 打合せ準備（自動）」を作って準備予定を重ねる。
  - **Why:** kim 主催でお客様を招待している予定の説明を書き換えると、社内のアジェンダがお客様にも見えてしまう。
- 稼働状況（2026-11-03）
  - PR #1424 / #1425 / #1428 / #1431 / #1426（日帰り出張）はマージ済み
  - kim-PC に次の3タスクを登録済み: OrgiastCommsHubSync（毎時:15）、OrgiastMeetingPrep（毎朝7:00）、OrgiastMeetingPrepCollect（毎時:40）
  - ハブはタスク経由の実行が 0x0 で成功している。ログは `~/.claude/logs/comms-hub-sync.log`
  - Drive「案件情報ハブ」のフォルダID は `105Pm_jAGh_jiG3W6qWaW4Bd9bSnWzoc1`。共有先は seisaku-team@ / cr@ / nishi@ の reader のみで、ドメイン共有はしていない
- 2026-11-04 の追加修正（PR #1460 / #1467 / #1469 / #1472 はマージ済み）
  - 受信側の opt-in が不明なときは、kim-PC で headless claude -p をフォールバック実行し、DWD applier で書き込む。
  - 準備予定は専用カレンダーではなく kim@ の primary に置く（private・招待者なし・グレー）。専用カレンダーは DWD の calendar.calendars スコープが未承認のため作れない。
  - 入力は 120,000 字の予算内で優先順に絞り込む。
  - 失敗したジョブは failed に記録し、1日3回まで再試行する。
  - 外部の参考 URL は許可する。
  - Gmail 本文（直近14日）を入力に含める。
  - 適用の仕方: Claude 専用タブは全置換、追記型のタブは append-only、既存行の更新は before が一致したときだけ。
- 11/5 エイト様（案件 260430EIG）の分は「一部完了」
  - 実施計画書のタブ Claude_次回MTGアジェンダ（gid 463026599）に、議題9件と提出依頼3件を書き込み、読み戻して確認した。
  - 確認シートと制作フォルダは「未特定」で skip された。案件一覧から確認シート・制作フォルダを解決できていない。
- 未解決: 作業用008・014 が受信側で fleet-agent-optin の accept に prompt を入れているかが「不明」のため、担当PCへの実際の送信はまだ0件
  - 2026-11-02 に全PCへ status 照会（status-20261102-134317-7164）を送ったが、返信は無い
  - beacon の取得もタイムアウトする
  - 作業用014 は fleet-pc-map に未登録で、hostname も分かっていない（人が交代で使う共用PC・印刷可）。解決するまで、ブース案件は 008 が代行する
- 制作物デザインシートはブース制作アプリに存在しないため、実施計画書に新しいタブ「制作物デザイン」を作る方針。

- 2026-11-18 実測: ハブの tl;dv 取り込みが 11/10 から停止（文字起こし未取得の1件で lastSuccess が進まない）、Plaud は毎時 fetched 0。完了判定は `~/.claude/comms-hub/check-hub-fresh.mjs`（exit0=復旧）。auto-progress の `--start-when` 予約は自動再開廃止（config/auto-resume.json）のため実行されず stalled になった → 修理は予約に頼らず次セッションの目的として引き継ぐ。

**How to apply:** 打合せ準備や連絡の集約で不具合が出たら、まず `~/.claude/comms-hub/state.json` と `~/.claude/meeting-prep/state.json` を見る。関連: [[project-schedule-sync-calendar-autoreg]] [[feedback-case-deliverables-go-into-jisshikeikaku-sheet]]
