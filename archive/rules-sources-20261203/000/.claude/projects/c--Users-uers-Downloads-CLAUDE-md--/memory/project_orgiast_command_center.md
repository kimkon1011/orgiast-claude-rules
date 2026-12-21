---
name: project-orgiast-command-center
description: オージャスト経営「司令室」。P0台帳+P1オーケストレーター実装済み(2026-07-13)。#経営司令室チャンネル作成待ちで起動可能
metadata: 
  node_type: memory
  type: project
  originSessionId: 2068df16-a93f-4c2a-8f4d-ac6e86387fad
---

kim が望む「経営の総合司令塔」。調べる・分析・指示・回収を1つの入口から回し、各Claude Codeセッション/ChatGPT/他AI/他アカウントのClaude Codeへ指示を出して結果を集約する。中心のやり取りは1つにしたい、が要件。関連 [[project-orgiast-100oku]] [[project-secretary-pc]] [[project-discord-mcp-connector]] [[project-claude-common-rules-drive-hub]] [[feedback-vscode-hidden-session-restore]]。

**設計書 v1 (Artifact)**: https://claude.ai/code/artifact/64b1c622-b1a3-4e38-82af-ce7700f93544 （2026-07-13作成、ローカル scratchpad/command-center-design.html）。

**確定した設計方針（kim回答済み）:**
- 対話面=1つ=**Discord「#司令室」チャンネル**（モバイル最強・既にhub・双方向）。書くのはDiscord、見るのは secretary-pc。
- 頭脳=**PC常駐オーケストレーター(Node)**：Discord購読→意図分類(Haiku)→分解→ルーティング→集約→承認ゲート→返信＋台帳更新。Tailscale＋self-heal流用。
- **承認モデル**: 非破壊(調査/分析/下書き/PR作成)は即実行、破壊・送信(外部送信/本番デプロイ/本番マージ/支払い)のみ Discord 1タップ承認。auto-mode方針と整合。
- **マルチアカウント最初から前提**: 他アカウント(seisaku-team等)は各自のenvで実行、共有タスク台帳を「自分宛て未処理」ポーリングで受信し結果を書き戻す。**クレデンシャル越境ゼロ**。
- **モデルルーティング(kim方針)**: 難しい判断・計画=**Opus 4.8**（kim希望はFable5だが**組織ポリシーで無効=別課金**、ポリシー解除時に差替可）／調べる・書く量産=**Sonnet 5**／軽い分類=**Haiku**／コード=**Codex**。[[feedback-no-fable5-subagent]]
- 記録=**タスク台帳(Supabase)** が単一の真実(id/原文/intent/assignee/account/model/status/approval/result_link/tokens_out/parent_id)。ルール正本=Drive共通ハブ、恒久事実=memory の3層を混ぜない。
- 常駐は `claude -p --no-session-persistence` 必須（隠れセッション復活バグ回避 [[feedback-vscode-hidden-session-restore]]）。

**フェーズ**: P0土台(#司令室+台帳+weekly/daily集約)→P1頭脳の往復(kim単独)→P2自動経営会議+社員指示→P3マルチアカウント+外部AI拡張。

**実装状況(2026-07-13)**:
- ✅ P0台帳: aujust Supabase に `command_tasks`+`command_meetings` 適用済(migration 0041、insert/select read-back検証PASS)。適用は supabase db push でなく **node+pg で新SQLだけ直接実行**(--include-all は旧migration履歴不一致で失敗する)
- ✅ P1オーケストレーター: `Downloads/CLAUDE.md配布/command-center/` 完成(Sonnet実装+Opus検収)。REST 15秒ポーリング→Haiku分類→台帳→`claude -p`実行→返信。E2E: executeTask("OK"返答)・classify(分析=承認不要/送信=要承認)ともPASS
- 検収で直した3バグ: ①承認リアクション監視対象がkim元メッセージになっていた(→bot承認依頼メッセージIDに) ②shell:true+引数プロンプトはcmd.exeが日本語/引用符を壊す(→stdin渡し) ③claude はPATHに無い(→APPDATA/Claude/claude-code/<ver>/claude.exe を最新版自動解決、secretary-pc ps1と同ロジック)
- .env.local: DISCORD_BOT_TOKEN(ClaudeInboxBridge、送信/読取権限のみ=チャンネル作成不可403)+GUILD_ID。ANTHROPIC_API_KEY/SUPABASE_DB_URL は aujust の .env.local からフォールバック読込
- ⏳ 残: kim が #経営司令室 チャンネル作成(bot権限不足+token探索はclassifier 3回blockで打ち止め)→ID自動検出→COMMAND_CHANNEL_ID設定→往復テスト→常駐化(secretary-pc self-heal統合)

**決定済み(2026-07-13 kim回答)**: ①台帳=**aujust-sales-automation Supabase相乗りで確定** ②常駐=secretary-pc同居で確定。
**追加要件(2026-07-13)**:
- **外部AI連携**: Gemini/ChatGPT=API直結。**MANUS/ジェンスパーク=ブリーフアウト型**(公開API未確認→司令室が完成プロンプト生成→成果物をDrive「作業ファイル」に置かせ自動回収。MANUSは経営方針スライドで運用実績あり)
- **データ連携**: freee=週次仕訳CSV→Drive(連携済・weekly-botが読む)。Drive/Sheets/Gmail/Calendar=MCP+SA DwDで連携済
- **社員への指示=Discord**(責任者グループch、secretary-askフローをスポークに昇格。下書き即・送信は承認)
- **自動経営会議(AI役員会)**: 週次自動開催+臨時招集。CFO/営業/コスト/戦略の4役をSonnetが並列起案→Opus議長が統合→「今週の決議案TOP3」(期待効果額/実行タスク/担当期限)を#司令室に提案→kim 1タップ承認→台帳分解→社員Discord指示まで自動。次回冒頭で前回決議の効果測定必須。目標基準=売上100億・経常利益10億。

## 索引の要約
- Discord+PC常駐
