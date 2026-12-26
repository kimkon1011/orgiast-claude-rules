---
name: project-deadline-watch
description: 期限台帳（deadline-watch）= メール/Drive/LINE から期限のある義務を自動検出し毎朝追跡して kim-inbox の期限レーンに出す仕組み。kim 2026-11-03 指示、2026-11-05 01:00 に Codex が実装、検証は auto-progress の予約で Claude が行う
metadata:
  node_type: memory
  type: project
  originSessionId: c57a8c56-a285-401c-b408-39f81605bd87
  modified: 2026-11-03T13:56:32.514Z
---

**目的**: 車検切れ（V220d 2026-10-27）・訴訟資料の提出期限切れ・消防の質問書の回答期限切れが起きたので、期限のある義務を kim が思い出して頼むのではなく、Gmail（kim@/seisaku-team@）・Drive・LINE・Discord から自動で見つけて台帳に載せ、段階的に追いかけ、kim の作業セッションに割り込んで届ける（kim 2026-11-03）。Discord 通知は本数が多すぎて読まれない。

**設計（採用案）**: 正本 = Google スプレッドシート「期限台帳」（kim@ 所有、seisaku-team@/cr@ 編集可。`~/.claude/deadline-watch/config.json` の sheetId）。`tools/deadline-detect.mjs`（毎晩 02:40、Gemini→OpenRouter で抽出、Claude API 禁止）→ `tools/deadline-watch.mjs`（毎朝 08:30、種別別の段階通知 30/14/7/3/1/0・超過は毎日、自動クローズ、kim のカレンダーに終日予定、朝のまとめに「今週の期限」）→ kim-inbox の新 kind `deadline`（セッション注入の先頭に残日数順で最大 5 行、同じ ID は upsert）。担当が kim 以外の行（支払=経理 等）は D-3 以内か超過だけ kim に出す。kim の返事は「D-003 完了／延期 11/20／不要」の 1 言で、Claude が `deadline-watch.mjs --done/--defer/--drop` で台帳と inbox を更新する。
- 不採用: カレンダーだけ（追跡・状態・根拠が残らない）、外部 SaaS（アカウント増・移管負担）。
- 前提として kim-inbox のノイズ（「別のパソコンへ送った連絡が届いていない」info 580 件超、gate-report）を発生源で止め、初回は `--seen-matching` で掃除する。kim-inbox は古い順に ask 5 件しか出さないため、掃除しないと新しい期限が見えない（2026-11-03 実測: open ask 49 / info 817）。

**進行**:
- 指示書: 作業ツリー `C:\Users\uers\Downloads\orgiast-claude-rules\.wt\deadline-watch`（branch `feat/deadline-watch`）の `docs/codex/deadline-watch-20261105.md`（コミット済み）。
- 初期データ: `~/.claude/deadline-watch/seeds.json`（2026-11-03 の Gmail 検索で見つけた 5 件: 事業再構築補助金 事業化状況報告書=期限未確認、デッカーズ協業回答 11/6、学会請求 3 件 振込 11/30）。消防の質問書・訴訟は Gmail 2 箱に無く未確認。
- 起動: Windows 一回限りタスク `Orgiast-DeadlineWatch-Kickoff-20261105`（2026-11-05 01:00、週次リミットのリセット 11/5 00:00 と Codex のリセット 11/4 16:54 の後）が `~/.claude/scheduled/deadline-watch-kickoff-20261105.mjs` を実行し、codex-do を 2 周 → push → PR 作成（automerge なし）→ kim-inbox info。
- 検証: auto-progress 台帳に `--start-when "PR feat/deadline-watch が存在"` で登録済み（期限 2026-11-08 12:00、完了判定 `schtasks /query /tn OrgiastDeadlineWatch`）。起きた Claude セッションがテスト・件1〜6 の実装確認・automerge・converge・タスク登録・`--init`・初回掃除・ライブ dry-run を行う。
- kim-inbox 実装の経緯は [[project_kim_inbox_rollout]]、車検版の雛形は [[reference-vehicle-inspection-ledger]]、Discord 禁止は [[feedback_kim_reports_in_session_not_discord]]、進捗を押し出す原則は [[feedback-progress-must-be-pushed-durably]]。
