# X-0118: SEO Autopilot — AIエージェントによるSEO改善ループのOSS汎用化

> 2026-12-10 自動セッションによる調査・提案

## 成果物

| ファイル | 内容 | 状態 |
|---------|------|------|
| `research/ai-news-x0118-seo-autopilot.md` | 調査結果全文（5章構成・X-0107との差分比較表・オージャスト適用可能性） | 作成済み |
| `outputs/X-0118/README.md` | 本ファイル | 作成済み |

## 概要

windyinwind/seo-autopilot（MITライセンス）を調査し、Google Search Console の実データを起点にAIコーディングエージェントがタイトル・メタディスクリプション・構造化データ・正規URLを自動改善するループを分析した。

### 既存のX-0107との関係

X-0107（GSC × Claude Code SEO改善ループ）はZenn記事の事例紹介だった。X-0118は同種のアイデアを**OSSツールとして汎用化・エージェント非依存化**したプロダクトであり、内容は「X-0107の実装版」「X-0024（GSC生成AIレポート測定）の上流工程を自動化するツール」と位置づけられる。

### 特徴

1. **2層レンダリング検証**: `curl`の生HTMLとChrome DevToolsの描画DOMをdiff → 「編集がインデックスに届かない」障害を防止
2. **エージェント非依存**: AGENTS.md / SKILL.md / plugin.json の3形式でClaude, Codex, Cursor, Gemini等に対応
3. **安全な隔離ブランチ**: 全修正をブランチ上で行いPR経由で出荷（auto-mergeは opt-in）
4. **週次ループ**: GitHub Actions cron またはローカルcronで定期実行

### オージャストへの適用判断

- **即適用可能**: WordPressサイト（orgiast.jp / rebooth.co.jp）はSSR前提のため導入障壁低い
- **着手条件**: GSC MCPの設定（約10分） + Chrome DevTools MCP（推奨） + `.seo-config.json` の作成
- **期待効果**: メタディスクリプション・タイトルの定期改善、構造化データの一貫性維持
- **制約**: auto-merge有効化はkim承認必須 / 新規サイトでは効果測定困難

### 次回以降の課題

- orgiast.jp への実際の適用可否確認（GSC MCPセットアップ手順の実測）
- 適用後のCTR変化測定計画の策定