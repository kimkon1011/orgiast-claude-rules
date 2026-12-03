---
name: project_discord_autoreply_bot
description: kim宛Discordメンションに【Claude自動返信】で即答し、kimの訂正を学習する常駐ボット(2026-10-09稼働開始)。場所・止め方・学習ファイル・モデル固定・登録の罠
metadata:
  node_type: memory
  type: project
  originSessionId: 1e971a26-351c-46a1-ac4b-72c8e7f63080
  modified: 2026-10-17T01:24:42.991Z
---

# Discord 自動返信ボット（2026-10-09 稼働開始）

kim 依頼「Discord の全質問に【Claude自動返信】で即返信し、私の訂正を学習して精度を上げろ」で構築。

| 要素 | 実体 |
|---|---|
| 本体 | `orgiast-claude-rules/tools/discord-autoreply.mjs`（once / loop / status / pause / resume / --dry-run） |
| テスト | `tools/discord-autoreply.test.mjs`（35件） |
| 登録 | `tools/register-discord-autoreply.ps1` → タスク `OrgiastDiscordAutoReply`（5分間隔・内部20秒ポーリング・MultipleInstances IgnoreNew） |
| 状態 | `~/.claude/discord-autoreply/`: state.json(baseline・handled・replies) / knowledge.md(事実、人が追記可) / rules.md(学習ルール) / corrections.jsonl(質問→自動返信→kimの正解) / run.log / log.jsonl / PAUSE |
| トークン | `~/.claude/discord-admin.env`（clawd-connector・Administrator。`discord-admin-token-install.mjs` が transcript から据える） |

## 動き
- `GET /guilds/{g}/messages/search?mentions=<kimId>` で kim 宛メンションを取り、人間・baseline 以後・24h以内・kim 未返信・除外ch(#claude-code, autopilot ch)外だけ対象。
- LLM 1回で needs_reply / needs_kim_decision / answer を JSON 生成 → `【Claude自動返信】…※自動返信です` を message_reference 付きで投稿。判断待ちは notify-kim で kim に DM。報告・連絡(FYI)は返信しない。
- 学習: 自動返信の後に kim が同chで発言したら classification で「訂正／確認／無関係」を判定。訂正なら corrections.jsonl + rules.md + knowledge.md に追記し、自分の返信を `【…kimが訂正済み→下のkimの返信を参照】` に PATCH（削除はしない）。72h で expired。
- 安全弁: 初回 baseline=now（過去の山に返信しない）、1時間30件超で自動 PAUSE + DM、`PAUSE` ファイルで手動停止。

## 決めごと・罠
- **返信モデルは routing-table に任せない**。jp_reply の既定 llama-3.3-70b は日本語が崩れ・質問を鸚鵡返しした（2026-10-09 実測）。`REPLY_CHAIN` = gemini-3.7-flash → deepseek → kimi → genspark に固定。`DISCORD_AUTOREPLY_PROVIDER` で先頭差し替え可。
- プロンプトへ渡す Discord メッセージは author/ts/content だけに slim（生JSONだと1件14k tok）。
- 検索結果の context 近傍（`hit` 無し）は kim メンション有りの行だけに絞る（近傍に誤返信しない）。
- **`-AtLogOn` トリガーは非昇格だと 0x80070005**。Once+無期限 Repetition だけにし、`New-ScheduledTaskPrincipal -LogonType Interactive -RunLevel Limited` を明示（register-fleet-agent.ps1 と同型）。登録は sandbox 外(`dangerouslyDisableSandbox`)で通った。
- **kim の個人DMは読めない**（ユーザートークン=セルフボットで禁止）。kim は 2026-10-08 に民泊チームへ「判断は個人DMへ」と指示しており、DM に来た質問は本ボットの対象外。
- 配布: 新規3ファイルは main 未マージ（nightly-repo に無く警告が出る）。他PCへ広げるには PR → setup-manifest 追加が要る。

- **2026-10-17: タスクの実行元を `~/.claude/nightly-repo`（常に origin/main に追従）へ変更**。それまで `Downloads/orgiast-claude-rules`（別作業ブランチ・未コミット多数）を参照していて、マージした修正が効かなかった。PR #844 で「1時間ごとに Administrator を確認→無ければ再認可リンク付きで kim にDM」「errors>0 なら ok=false、3連続でDM」を追加。招待リンクは Stop ゲート discord-invite-permission-gate が permissions<8 を止める（[[feedback_bot_invite_link_overwrites_permissions]]）。
- DM は対象外のまま。DM の返信案は別ツール `tools/discord-dm-drafts.mjs`（PR #840、タスク OrgiastDiscordDmDrafts 15分毎・kim 無操作5分以上のときだけ UIA で読む、案は ~/.claude/discord-dm-drafts.jsonl、UserPromptSubmit hook がチャットに表示）。

**How to apply:** 止める=`node tools/discord-autoreply.mjs pause`、再開=`resume`、様子=`status` と `~/.claude/discord-autoreply/run.log`。精度を上げたいときは knowledge.md に事実を1行足す（rules.md は自動学習が書く）。関連 [[project_discord_mcp_connector]] [[feedback_discord_mentions_via_mcp_search]] [[project_autopilot_loop_skill]]
