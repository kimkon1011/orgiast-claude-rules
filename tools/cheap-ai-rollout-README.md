# 安いAI振り分け＋ポーラー標準パッケージ（015式）

作成: 2026-12-09 ふわ / このチャット（各PCのClaude Codeが安いAIを使わない問題 専用）

## 正本とした015の実績（gb-reports summary-015 / usage-015 を直接読んで確認）
1. ポーラー修正 (2026-12-08 18:30 P0適用記録):
   - order-poll-015.mjs を指示IDごとに分割管理へ改修。executed-order-ids-015.json の実行済みIDは起動しない
   - DONE.txt が出たケースの全IDを実行済みへ自動登録
   - 1ケース最大3回起動で停止（無限再試行防止）
   - 起動ランチャーが model-usage.jsonl へ記録し、記録失敗時は起動しない。opusは reason 10文字未満を拒否
   - ~/.claude/settings.json の既定モデルを opus[1m] → sonnet へ変更
2. 安いAI振り分け:
   - llm-ask / cheap-code（orgiast-claude-rules/tools に全PC共通で存在）で DeepSeek deepseek-v4-flash (OpenRouter経由)、Gemini gemini-3.6-flash、gpt-oss-120b、GLM等へ分類・要約等の定型処理を振り分け
   - executor-usage.jsonl（安いAI台帳）と model-usage.jsonl を照合して usage-<PC>.md の実行ログへ「使ったモデル／安いAIへ回したか」を同期

## このパッケージの内容
- `order-poll-standard.mjs` — 上記1をPC非依存で実装した標準ポーラー
- `cheap-ai-routing.json` — カテゴリ別の振り分け先（分類=DeepSeek、要約/ダイジェスト=gpt-oss、定型コード=cheap-code/DeepSeek 等）と集約上限（分類は1回200回まで集約）
- `settings-snippet.json` — settings.json へマージする既定モデル設定
- `test-order-poll.mjs` — 019型ループの再現テスト

## テスト結果 (2026-12-09 ローカル)
019の実障害を再現（完了済みIDの再実行、終了コード空、失敗継続）して5回ポーリング:
- PASS: 完了済み 20261205-model-usage-019 は1回も再実行されない
- PASS: 定型ジョブは cheap-code/DeepSeek レーンで1回だけ実行され完了登録される
- PASS: 失敗ケースは最大3回で止まり failure flag が立つ
- PASS: 全起動にモデル記録がある（起動数 = model-usage行数）

## 展開経路（未実施分と詰まり）
- 指示文（orderファイル）経由は使わない。設定として組み込むため、配置先は各PCの
  (a) ポーラースクリプト自体の差し替え (b) ~/.claude/settings.json (c) tools/ の llm-ask/cheap-code と routing 設定
- このVMからは各PCへの直接セッションが現在張れていない:
  - VM上の tmux Remote Control セッション (seisaku-rc/cr-rc/nishi-rc) はVM交換で消失し、tmuxサーバー自体が起動していない（2026-12-09 17:20台に実測）
  - kim-PC (000) へのSSHは承認直後に切れる不安定状態が既知（TOOLS.md記録）
  - 019=nishi@ / 011=cr@ のアカウント自体は使用量に余裕あり（nishi 9%、cr 58%。2026-12-09 17:16 直接取得）
- 次の実施手順: 共有リポジトリ orgiast-claude-rules の tools/ へ本パッケージを入れ、各PCの同期（rules-resync）で設定として配る。あわせて019・011はアカウント別Remote ControlセッションをこのVMで再立ち上げし、ポーラー差し替えを直接確認する。
