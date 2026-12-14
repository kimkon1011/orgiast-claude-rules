# browser-use 試作 — X-0106

## 目的
browser-use（Python, Playwright ベース）を導入し、展示会ブース関連のウェブタスク（搬入フォーム記入・資料ダウンロード・自動巡回）をAIエージェントがブラウザ制御で自動化するプロトタイプを作る。

## 環境
- Python 3.14.5（`C:\Users\test\AppData\Local\Programs\Python\Python314\python`）
- 初回セットアップ: `pip install browser-use langflow`（5〜10分）
- Playwright ブラウザ: `playwright install chromium`

## 試作計画

### Phase 1: インストール・動作確認（15分）
1. `pip install browser-use` → `playwright install chromium`
2. 公式 quickstart を実行してブラウザ操作を確認
3. オージャストのサイトにアクセスする簡単なエージェントタスクを作る

### Phase 2: 展示会ブースタスク自動化（1h）
1. 搬入・出展フォームの自動記入
2. 展示会スケジュールの巡回・取得
3. 競合ブースサイトのスクレイピング

### Phase 3: Langflow との連携（2h）
1. Langflow でワークフローを視覚設計
2. API/MCP エンドポイントとして公開
3. Claude Code から langflow ワークフローを呼び出す

## 既存コード
- skills/browser-testing-with-devtools/SKILL.md — ブラウザ操作Skill
- docs/ai-news-x0074-browser-to-cli.md — ブラウザ→CLIの知見
- docs/ai-news-x0128-browser-cli-skill.md — ブラウザCLI Skill

## 次の手順（次セッションで実行）
```powershell
cd C:\Users\test\.claude\auto-session-repo\projects\browser-use-prototype
pip install browser-use langflow
playwright install chromium
python quickstart.py
```
