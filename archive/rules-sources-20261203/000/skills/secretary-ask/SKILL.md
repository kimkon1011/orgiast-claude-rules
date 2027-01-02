---
name: secretary-ask
description: 責任者グループの社員に Discord でメッセージを送って回答を回収する秘書スキル。「○○に△△を聞いて」「みんなに□□確認して」「全員に〜聞いて回答もらって」「アンケート取って」「責任者に確認して」などスタッフへの問いかけ・回答収集依頼が来たら必ずこのスキルを使う。送信先は責任者グループチャンネル、回答が揃ったらセッション内の会話で kim に報告して確認を回収する（kim 宛 Discord 報告は禁止）。
---

# 秘書スキル: メンバーに質問→回答回収

orgiast 責任者グループの社員に Discord でメンションメッセージを送り、回答を回収して kim に報告するスキル。

## 基本フロー

1. **メンバー特定** — 苗字を受け取って「秘書アプリ_メンバーマスタ」Sheet から user_id を引く
2. **質問送信** — 責任者グループチャンネル（`1427460546030207087`）に mention 付きメッセージを投稿。回答形式に応じて絵文字リアクション or 自由返信で受け取る
3. **進行状態を保存** — 「秘書アプリ_進行中アンケート」Sheet に poll_id, message_id, 対象 user_ids, 期限を記録
4. **追跡** — 期限まで `/loop` 等で定期的にリアクション/返信を取得、未回答者には Discord 再メンション
5. **kim に報告** — 全員回答 or 期限到達で集計を **このセッションの会話で kim に提示**し、kim の確認を回収する（Discord への報告投稿は禁止・kim 2026-10-27）。セッション外（hook/loop から）なら `node ~/.claude/nightly-repo/tools/kim-inbox.mjs --add --kind ask --body-file <集計>` で kim-inbox に積む

## 重要 ID とリソース

| 項目 | 値 |
|---|---|
| 責任者グループチャンネル ID | `1427460546030207087` |
| kim への報告先 | Discord ではなくセッション内（kim 不在時は `node ~/.claude/nightly-repo/tools/kim-inbox.mjs --add --kind ask`）。旧 claude-code チャンネルへの投稿は廃止 |
| kim Discord user ID | `~/.claude/orgiast-discord-user-id.txt` から取得 |
[REDACTED]
| Bot 名 | `ClaudeInboxBridge` (ID `1508433902518141008`) |
| Guild ID | `715211007307284530` (orgiast) |
| メンバーマスタ Sheet | `1sTdy__pc11-HClDvBSSRlBf8r_RTM6uJOee3ch64CVI` (v2、実データ入り) |
| 進行中アンケート Sheet | `1Pmh0ur4p9lza95u78hcB41795eMYe_TTJK78A29zaUc` (v1 では未使用、polls.json 優先) |
| Drive 親フォルダ | `16S-NY7OroakvUWs2Gt33hAHHYK7aQwF3` |
| Bot 確認済み権限 | View / Send / ReadHistory / **AddReactions** (channel overwrite 経由) |

メンバーマスタを開くときは必ず `https://docs.google.com/a/orgiast.jp/spreadsheets/d/1sTdy__pc11-HClDvBSSRlBf8r_RTM6uJOee3ch64CVI/edit` （`/a/orgiast.jp/` 必須）。

## メンバー特定の手順（苗字→user_id）

1. ユーザーは苗字または表示名の一部で指定する。実在の責任者グループメンバーは以下（2026-05-30 時点）:
   - 竹市（竹市匠吾） / 古川（古川未歩） / 百瀬（百瀬かなう） / 西（西さくら）
   - 山田（山田千絵美） / 大平（大平沙織） / 小室（小室加奈） / 岩本
   - 佐藤（佐藤優奈） / 白川（白川絵美） / 田中（田中克利） / 大坂（大坂優輝）
2. `mcp__claude_ai_Google_Drive__read_file_content` で メンバーマスタ Sheet (ID `1sTdy__pc11-HClDvBSSRlBf8r_RTM6uJOee3ch64CVI`) を読む
3. **表示名列に対して前方一致 + 部分一致**（例: 「ふる」→「古川未歩」、「ささき」→ 該当なし）
4. 該当が複数なら候補を出して kim に確認、ゼロなら「該当なし、メンバーマスタに追加が必要」と返す
5. 「全員」「みんな」「責任者全員」と言われた場合は表示名列の全行
6. **Discord_user_id が `LOOKUP_FAIL` または空** のメンバーは送信不可。kim に user_id 直接入力を依頼するか、Discord member search API を再試行する

## Discord 投稿 (PowerShell)

bot は責任者グループに View/Send/AddReactions/ReadHistory が付与済み（2026-05-30 確認）。万一 403 Missing Access が返ったら kim に「ClaudeInboxBridge の channel permission が外れた可能性」と直リンク付きで報告して止まる。

メッセージ POST 例:

```powershell
[REDACTED]
$channel = '1427460546030207087'
$mentions = '<@USER_ID_1> <@USER_ID_2>'
$body = @{
  content = "$mentions`n【kim より】$question`n👍=Yes / 👎=No / ❓=要相談 でリアクションしてください。"
  allowed_mentions = @{ users = @('USER_ID_1','USER_ID_2') }
} | ConvertTo-Json -Depth 5 -Compress
$bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
$resp = Invoke-RestMethod -Uri "https://discord.com/api/v10/channels/$channel/messages" `
  -Method Post `
[REDACTED]
  -Body $bytes
$messageId = $resp.id  # ← これを「進行中アンケート」Sheet に保存
```

User-Agent ヘッダは必須。

## 回答形式と受け取り方法

| 形式 | 送信時 | 回答方法 | 取得方法 |
|---|---|---|---|
| YesNo | 本文末に「👍=Yes / 👎=No / ❓=要相談」 | リアクション | `GET /channels/{ch}/messages/{msg}/reactions/{emoji}` |
| 選択肢 (2-5) | 本文に①②③④⑤を列挙＋対応 emoji 1️⃣–5️⃣ | リアクション | 同上 |
| 自由記述 | 本文末に「このメッセージに返信してください」 | message reply | `GET /channels/{ch}/messages?around={msg}` で referenced_message_id が一致するもの抽出 |

絵文字リアクションを先回り投稿（bot 自身が押す）すると回答ボタンが先に並んで親切。`PUT /channels/{ch}/messages/{msg}/reactions/{emoji}/@me`

## 状態保存（進行中アンケート Sheet）

新規 poll を起こすたびに以下を「進行中アンケート」Sheet に append:

```
poll_id: 8桁の uuid 先頭（例 a3f9c1e2）
作成日時: ISO8601 (Asia/Tokyo)
channel_id: 1427460546030207087
message_id: Discord 返ってきた id
質問: そのまま
回答形式: YesNo / 選択肢 / 自由記述
対象user_ids: カンマ区切り
期限: ISO8601（指定なければ 24h 後）
ステータス: pending / collecting / completed / timeout
集計結果: 完了時に書き込む JSON ライク文字列
kimへの報告日時: 最終報告時刻
```

Sheet 直接書き換えは Drive MCP では出来ない。代替策:
- 軽量な場合: `~/.claude/secretary-state/polls.json` にローカル保存（JSON 配列）
- 永続化したい場合: kim に手動 append を依頼 or 別途 GAS コマンドキュー（将来）

**v1 はローカル JSON 優先**: `~/.claude/secretary-state/polls.json` を読み書き。

### 自動再開フック

`~/.claude/hooks/secretary-poll-resume.ps1` が SessionStart hook として登録済み。Claude Code を起動するたびに polls.json をスキャンし、`status='pending'` or `'collecting'` の poll があれば additionalContext で「再開して」と Claude に指示。これにより PC を一晩落とした後でも次の起動で追跡が継続する。新規ポーリングを保存するときは `status: 'pending'`、追跡開始済みなら `'collecting'`、確定したら `'completed'` or `'timeout'` を必ず付ける。

## 追跡（チェック処理）

ユーザーが追跡指示してきたら、または `/loop` 駆動で:

1. `~/.claude/secretary-state/polls.json` を読み、`pending` / `collecting` のものをループ
2. 各 poll について:
   - リアクション形式: `GET /channels/{ch}/messages/{msg}/reactions/{emoji}?limit=100` を絵文字ごとに呼ぶ
   - 返信形式: `GET /channels/{ch}/messages?after={msg}&limit=50` から `referenced_message.id == msg` のものを抽出
3. 期待 user_id が揃ったか判定
4. 未回答者がいて期限内なら、未回答者を再メンションする（同じスレッドに reply 投稿）。回数制限: 1日2回まで（朝/夕）
5. 全員回答 OR 期限到達で `completed` / `timeout` にし、kim にセッション内で報告（Discord DM 禁止）

## kim への報告（Discord 禁止・セッション内で回収）

**kim 宛の Discord 投稿・DM・webhook は全面禁止**（kim 2026-10-27 厳命・全PC全アカウント。kim は Discord の報告を読んでいない）。
集計は **このセッションの応答に全文を書いて kim に提示**し、kim の返答（確認／追加指示）を会話で受け取るまで追う。
セッションに kim がいない文脈（hook・loop・無人実行）では `node ~/.claude/nightly-repo/tools/kim-inbox.mjs --add --kind ask --body-file <集計ファイル>` に積む。次のセッションの SessionStart/UserPromptSubmit hook が kim に再提示し、`--answer` で回収されるまで消えない。
例外は `config/kim-discord-allowlist.json` に kim が登録したカテゴリだけ（現在は空）。

提示する集計の形:

```
【アンケート集計完了】
質問: 〇〇〇〇
締切: 2026-05-31 18:00

✅ 古川: 👍 Yes
✅ 西: 👍 Yes
✅ 原: 👎 No（「来週なら可」と返信）
⏰ 渡邉: 未回答（期限切れ）
✅ 竹市: ❓ 要相談

回答率: 4/5 (80%)
```

（旧方式の claude-code チャンネル投稿・webhook 投稿は廃止。PreToolUse hook `kim-discord-report-gate` が kim 宛 Discord 送信を deny する。）

## ユーザー対話の型

```
ユーザー: 「古川と西に、今週金曜18時のミーティング大丈夫か聞いて」
スキル:
  1. メンバーマスタを引いて user_id を取得
  2. 質問形式は YesNo と判断
  3. 期限は明示なしなので 48h
  4. Discord に投稿
  5. polls.json に保存
  6. ユーザーに「投稿しました。message_id: xxxxxx / 期限 2026-06-01 02:30 / 古川さん・西さんに 👍/👎/❓ で回答依頼中」
  7. /loop を提案: 「`/loop 30m /secretary-ask check` で 30分ごとに進捗チェックします」
```

進捗チェック依頼（「あれどうなった？」「回答きた？」）:
1. polls.json を読み、最近のものをリアクション/返信取得
2. 状況を kim に出す
3. 全員揃ってたらセッション内で kim に集計を提示して `completed` に（Discord 報告はしない）

## やってはいけない

- メンバーマスタに無い人を勝手に user_id 推測して送らない
- bot が責任者グループに access できない（403）状態で投稿を強行しない（必ず先に kim に権限付与依頼）
- 個人攻撃や評価依頼など、メンション送信者として不適切な質問はそのまま投げず kim に確認
- 1日3回以上の再メンション（スパムになる）
