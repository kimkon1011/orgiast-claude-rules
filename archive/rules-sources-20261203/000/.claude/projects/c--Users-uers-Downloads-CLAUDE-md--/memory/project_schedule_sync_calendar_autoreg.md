---
name: project-schedule-sync-calendar-autoreg
description: LINE/Discord/Gmail の予定を kim@orgiast.jp カレンダーへ自動登録する schedule-sync（kim-PC・30分ごと・2026-10-23 本番稼働）。構成・罠・DWD calendar.events 追加済み
metadata:
  node_type: memory
  type: project
  originSessionId: c0511911-8f21-41a0-81b2-0cc712a03871
  modified: 2026-10-22T18:13:51.069Z
---

kim の依頼（2026-10-17「LINE・Discord・メールで予定を拾ってカレンダー未登録なら登録して」）で作った仕組み。2026-10-23 本番稼働（定期実行 LastTaskResult=0、本番E2E: 登録→DM→削除 成功）。

- 本体: orgiast-claude-rules `tools/schedule-sync.mjs`（PR #845 / #1002 / #1005）、docs `docs/schedule-sync.md`
- LINE 入口: claude-mobile `app/api/line-ingest/route.ts` が allowlist 外でも**日時表現を含む発言だけ** `~/.claude/schedule-inbox/line-YYYY-MM.jsonl` に保存（commit 83853aa、`lib/schedule-candidate.mjs`）。本文全保存はしない
- 実行: タスク `OrgiastScheduleSync`（30分ごと、実行元 `~/.claude/nightly-repo`）。`register-schedule-sync-task.ps1 -Ensure` は claude-mobile の line-ingest がある PC だけ登録（=kim-PC）
- 状態: `~/.claude/schedule-sync/state.json`（ソース別カーソル・Discord 403 キャッシュ）、`ledger.jsonl`（処理済み・失敗3回で skip）
- 登録規則: new_event かつ confidence high かつ未来 → `【自動】…` で登録、medium は DM の確認候補のみ。既存予定と時間重複＋タイトル類似なら duplicate
- 認証: DWD SA client_id `110910358431552197763` に `calendar.events` を 2026-10-22 kim が追加済み
- 罠: ①LLM を逐次1件ずつ呼ぶと 383 件で終わらない→10件バッチ×3並列・1回60件上限 ②先頭プロバイダ無応答で子プロセスごと kill されフォールバックしない→プロバイダ毎45秒・Gemini 優先・全体480秒 ③1バッチ失敗で全体停止→分割再試行・部分成功は exit 0

**Why:** 業務グループ（例: ラハイナPJ「10/26 12時から全社mtg」）の予定がカレンダーに入らず漏れる。
**How to apply:** 予定漏れ・誤登録の相談はまず state/ledger とタスク結果を見る。allowlist の拡張は不要（日時を含む発言だけ別経路で保存）。[[project-line-openchat-ai-news]]
