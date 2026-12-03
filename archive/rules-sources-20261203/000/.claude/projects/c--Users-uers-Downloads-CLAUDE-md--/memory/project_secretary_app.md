---
name: project-secretary-app
description: orgiast 用秘書アプリ。Claude Code Skills 3本構成（ask/schedule/meal）でユーザーからの依頼に応じて Discord メンバーへの質問送信、kim カレンダー空き抽出、会食先サジェストを行う
metadata: 
  node_type: memory
  type: project
  originSessionId: f2c5599f-869c-4124-9d2a-eee5bb34ef7e
  modified: 2026-09-10T07:05:00.000Z
---

# 秘書アプリ (Claude Code Skills)

2026-05-30 立ち上げ。`~/.claude/skills/secretary-{ask,schedule,meal}/SKILL.md` の 3 スキルでユーザー依頼に対応。

## 構成

- **secretary-ask** — 責任者グループ Discord channel `1427460546030207087` にメンション送信、👍/👎/❓ リアクション or 返信で回答収集、claude-code channel `1508437329247862794` で kim に集計報告
- **secretary-schedule** — kim@orgiast.jp の calendar から空き時間抽出。calendar_id="93"。オフライン/オンライン分岐 + 地域考慮を [[calendar-scheduling-skill-spec]] (Drive Doc `1GDRTl7RZC5fKIomz_fhoGm1iw1BK8z15BC3FXWHYwLY`) ベースに拡張
- **secretary-meal** — 会食先を WebSearch + 履歴 Sheet 引きで提案、Google Maps URL 形式で返す

## リソース ID

| 用途 | ID |
|---|---|
| Drive 親フォルダ「秘書アプリ」 | `16S-NY7OroakvUWs2Gt33hAHHYK7aQwF3` |
| メンバーマスタ Sheet (v2、実データ) | `1sTdy__pc11-HClDvBSSRlBf8r_RTM6uJOee3ch64CVI` |
| 旧メンバーマスタ (空、削除推奨) | `17lTPhxlVlbc5KYCa34tdeuv3N4OXon1k7rA-lWc-SmQ` |
| 会食履歴 Sheet | `1Kul2fb46SYUBrs49rZ9CbWYpgu0EpWXEOFQWaafRbH8` |
| 進行中アンケート Sheet | `1Pmh0ur4p9lza95u78hcB41795eMYe_TTJK78A29zaUc` |
| Bot | `ClaudeInboxBridge` user_id `1508433902518141008`、guild `715211007307284530` (orgiast) |
| ローカル状態 | `~/.claude/secretary-state/polls.json` |
| README | `Downloads/CLAUDE.md配布/秘書アプリ/README.md` |

**Why:** 経営判断の手数最小化が orgiast 100億円計画の本筋（[[user_role]]）。kim の「人に何か聞く・日程整える・会食手配する」秘書業務は再現性が高く Claude が代行できる典型業務

**How to apply:** スタッフへの質問・カレンダー・会食関連の依頼が来たら必ずこの 3 スキルを呼ぶ。スキル frontmatter description にトリガー句を網羅したので Claude Code が自動検出する

## v1 状態（2026-05-30 更新）

### ✅ 解消済
- bot は責任者グループ channel に View/Send/AddReactions/ReadHistory 付与済（kim 側手動セットアップ完了）
- メンバーマスタ実データ 13 名入力済（責任者グループ過去 200 メッセージ authors + members API enrich で自動構築）

### 残制約
- 進行中アンケート Sheet への書き込みはローカル `polls.json` で代用（v1）、永続化は v2 で GAS コマンドキュー化候補
- Discord Buttons/Modals は interactions endpoint が無いため使えない。リアクション/返信で代替
- GUILD_MEMBERS Intent 無効のため全社員 enumerate 不可（channel-authors ベースで実用上は十分）
- PC OFF 時間は追跡停止（次に PC + Claude Code 起動した時、SessionStart hook `~/.claude/hooks/secretary-poll-resume.ps1` が polls.json をスキャンし、active な poll があれば additionalContext で再開を Claude に指示する）

## 空き時間抽出の3つの誤り（2026-08-27 修正）

kim の「8/31 の 11時・15時の打合せが無視されている」報告から、原因は**3つ**あった。触る前にここを読む。

1. **取り込みが非決定論だった（本命）** — SessionStart hook `~/.claude/hooks/secretary-pc-ensure-running.ps1` が、キャッシュが6h stale だと headless claude を起動して Calendar MCP の結果を JSON 手書きさせていた。1回の更新で欠落2件と幻1件を同時に生成（詳細と一般則は [[feedback_llm_transcription_is_not_a_data_pipeline]]）。**SA + DWD で Calendar API を直接叩く `secretary-pc/scripts/refresh-calendar-cache.mjs` に置換済み**（LLM を通さない・依存ゼロ・全ページ走査・atomic + 自己検証）。
2. **キャッシュ範囲外を「空き」と出していた** — キャッシュは `windowDays: 7` なのに UI は最大14日を選べたため、8日目以降が「予定ゼロ = 終日 09:00〜18:00 空き」として出ていた。`lib/schedule.ts` に `coverageFrom`/`coverageTo` を持たせ、範囲外は `skipped: 'カレンダー未取得'` にして候補から外し、UI に琥珀色の警告を出す。 **期間の上限は4箇所が連動**（UIプルダウン `AvailabilityModal.tsx` / API の `Math.min` `app/api/schedule/free/route.ts` / `refresh-calendar-cache.mjs` の既定日数 / hook `secretary-pc-ensure-running.ps1` の `--days=`）。2026-09-10 に kim 指示で全部 30 日へ拡張済み。1箇所だけ伸ばすと「カレンダー未取得」で候補ゼロになるので**必ず4箇所同時に変える**。**黙って除外してはいけない**（「予定が無い日」と誤解されるのが事故の再発条件そのもの）。
3. **primary カレンダーしか見ていない** — kim には23個のカレンダーが登録されており、`EO Tokyo Central` 等の別カレンダーの予定は無視されて空き扱いになる。**kim の判断で「金」(primary) のみのままとした**（2026-08-27）。EO の予定は空き候補に出続ける仕様。

土日・祝日は含める/含めないをトグルで選べる（**既定は除外**）。祝日は Google「日本の祝日」カレンダーから取得し、`description === '祝日'` の完全一致のみ採用する（`七五三`/`クリスマス` は `description` が `祭日` で休業日ではないため除外）。

**認証は 2026-08-27 に開通済み**: SA `aujust-sheets-reader@aujust-sales-automation` (client_id `110910358431552197763`) の DWD に `calendar.readonly` を追記済み（計11スコープ）＋ GCP `aujust-sales-automation` で Calendar API 有効化済み。**初回実走で 102 件 / 15 日分 (8/27〜9/10) を取得し、日別件数が API 実データと完全一致**（8/27=9件で幻が消え 8/31=7件で欠落解消）。この2つは Google の管理画面でしか変更できず SA には serviceusage 権限が無いため自動化不可（実測 `AUTH_PERMISSION_DENIED`）。スコープ未追加だと `unauthorized_client` で失敗し、既存キャッシュを残して非ゼロ終了する（実測確認済み）。

## v2 候補

- GAS コマンドキュー方式（[[feedback_gas_command_queue]]）で Sheet 書き込み自動化
- bot に Server Members Intent を付与してメンバーマスタ自動同期
- 会食実施後の履歴自動 append（kim の "○○良かった" 発言を検出して proposal）
- Vercel 等で Discord interactions endpoint を立てて Buttons/Modals 対応
