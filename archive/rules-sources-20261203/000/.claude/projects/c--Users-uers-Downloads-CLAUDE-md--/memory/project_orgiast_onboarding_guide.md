---
name: project-orgiast-onboarding-guide
description: オージャスト社内 Claude Code 共通ルールの配布用 ONBOARDING.md と公式 share link
metadata:
  type: project
---

オージャスト社内向け Claude Code 共通ルールを配布するための ONBOARDING を 2026-05-25 に作成 → 2026-05-26 に Google Drive Doc に切替済み。

- ローカルマスター: `c:\Users\uers\Downloads\CLAUDE.md配布\ONBOARDING.md`
- **正規配布チャネル（推奨）**: Google Drive Doc
  - URL: https://docs.google.com/a/orgiast.jp/document/d/16qM_q5cI2JOpZGGPDVxiF87pEu1gWq7IZWwCWxDArYU (旧: 1ik8pQlIYzrbhcRnkc7CooT7_e81O8jpvE4OEK66T5VU は要削除)/edit
  - File ID: `16qM_q5cI2JOpZGGPDVxiF87pEu1gWq7IZWwCWxDArYU (旧: 1ik8pQlIYzrbhcRnkc7CooT7_e81O8jpvE4OEK66T5VU は要削除)`
  - 親フォルダ: `1FcujC2A3epJ3_hivBAp0mpAWq7bxIvDl`（社内共通 CLAUDE.md 配布フォルダ）
- 旧チャネル: `https://claude.ai/claude-code/onboard/vLTf47YX3chb`（short_code: `vLTf47YX3chb`、`ShareOnboardingGuide` 公式機能で生成）
- 内容: 自動化原則 / 推測で手作業依頼しない / GAS clasp+GitHub統一 / GAS 実行を Claude 側で完結 / コマンドキュー方式 / Workspace URL /a/orgiast.jp/ / Claude設定無断編集可 / ハルシネーション禁止 / リネーム辞書二重保証 / 実装先行時の事後同期 / GitHub Web UI 優先 / Growi Drive 一次ソース

**Why:** 当初 `ShareOnboardingGuide` の URL 配布で運用しようとしたが、`claude.ai/claude-code/onboard/...` は認証必須で受信側 Claude Code の WebFetch から取得できないことが判明（kim 環境で実証）。orgiast.jp メンバーは Drive MCP の `read_file_content` なら認証済みでアクセスできるため、Drive Doc を正規ルートに変更した。Drive Doc の File ID は内容更新後も不変なので URL 固定の利点も維持。

**重要な制約（2026-05-26 判明）:** claude.ai/settings/connectors の Google Drive コネクタは **Claude.ai Web/Desktop アプリ専用** で、**Claude Code (VS Code 拡張・CLI) には反映されない**。Claude Code は別系統の MCP 登録経路が必要なため、claude.ai 側で Connect しても Claude Code のツール一覧には `mcp__claude_ai_Google_Drive__*` は現れない。

**配信元の優先順位（確定版）:**
1. **GitHub repo `kimkon1011/orgiast-claude-rules` (private) + `gh api` 経由** — Claude Code 全環境で動く真の主経路。ローカル clone は `c:\Users\uers\Downloads\orgiast-claude-rules\`
2. Drive folder `1FcujC2A3epJ3_hivBAp0mpAWq7bxIvDl` (Drive MCP 経由) — kim 本人や Drive MCP 設定済み環境向け補助。最新 Doc 16qM_q5c…ArYU / 1-uvjq6h…V3rk（旧版多数残存、手動ゴミ箱要）
3. 手動チャット貼り付け — 上記2つが両方とも使えない緊急時のみ

**How to apply:** 
1. ローカル `c:\Users\uers\Downloads\CLAUDE.md配布\ONBOARDING.md` 編集 → `c:\Users\uers\Downloads\orgiast-claude-rules\ONBOARDING.md` にコピー → git add/commit/push で GitHub 反映
2. 必要なら Drive Doc も `create_file` で同タイトル投入（任意。やらなくても主経路は GitHub）
3. 新メンバー案内プロンプト:
   ```
   オージャスト Claude Code 共通ルールを自動取り込みしてください。
   1. ToolSearch query='select:mcp__claude_ai_Google_Drive__search_files' で Drive MCP 登録確認（claude.ai/settings/connectors は Claude Code に反映されない仕様なので無関係）
   2. 未登録なら gh CLI 経由: gh api -H "Accept: application/vnd.github.raw" repos/kimkon1011/orgiast-claude-rules/contents/ONBOARDING.md
   3. 取得本文を ~/.claude/CLAUDE.md（Windows: %USERPROFILE%\.claude\CLAUDE.md）に <!-- BEGIN: オージャスト共通ルール --> ... <!-- END: --> ブロックで追記または置換。既存ファイルは .bak.<日時> でバックアップ。
   4. 多択質問せず、claude.ai 設定への誘導もせず、Claude 側で完結。詳細は取得した ONBOARDING.md の 3.0 節。
   ```
3. 関連: [[feedback-growi-export-rule]] / [[feedback-no-hallucination-business-data]] / [[feedback-rename-dict-belt-and-suspenders]] / [[feedback-retrospective-docs]] / [[feedback-prefer-github-webui]] / [[feedback-automate-everything-possible]] / [[feedback-gas-clasp-unified]] / [[feedback-verify-before-manual-request]] / [[feedback-gas-command-queue]] / [[feedback-claude-settings-edit-authorized]] / [[feedback-google-workspace-url-format]]

## 索引の要約
- [[project_claude_common_rules_drive_hub]] [[project_claude_setup_reorg_202607]]

**関連**: [[feedback_onboarding_distributed_generic]] — 配布物に kim 固有値をハードコードしない
