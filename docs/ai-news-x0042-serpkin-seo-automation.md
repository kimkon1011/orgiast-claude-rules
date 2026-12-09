# AIニュース提案 X-0042: Serpkin × GitHub Actions で週次SEO改善を自動化する再現可能ワークフロー

## 概要

Serpkin が提供する2つの GitHub Actions ワークフローを導入することで、AIエージェント（Claude Code）による週次SEO改善と、デプロイ前のSEO回帰チェックを完全自動化できる。`npx serpkin weekly` 1コマンドでセットアップ完了。本記事ではワークフローの構造、安全機構、オージャストへの適用可能性を検証する。

## 内容

### 2つのワークフロー

Serpkin は以下の2つのワークフローを `.github/workflows/` に書き出す：

| 項目 | 週次ミッション | プレビューチェック |
|---|---|---|
| ファイル | `serpkin-weekly.yml` | `serpkin.yml` |
| 実行契機 | 毎週月曜 08:00 UTC（手動も可） | プレビューデプロイ完了時（deployment_status） |
| 処理 | Claude Code が最優先ミッションを実装し1件のPRを開く | 本番とプレビューを比較しSEO回帰を検出 |
| 使用AI | Claude Code（anthropics/claude-code-action） | なし（npx serpkin check を実行） |
| 必要なシークレット | SERPKIN_API_KEY, ANTHROPIC_API_KEY, SERPKIN_SITE_ID | SERPKIN_API_KEY, SERPKIN_SITE_ID |
| Serpkin クレジット消費 | なし（無料） | なし |

### 週次ミッションの実行フロー（5ステップ）

1. **Check-in**: 実行を Serpkin に記録（Settings → Agents に表示、欠落時にアラート）
2. **Skip or Start**: 未レビューの serpkin PR が残っていれば停止。なければ次ミッションを取得
3. **Implement**: Claude Code が read-only トークンでファイル編集（機密情報なし）
4. **Check and Open**: リスク変更（workflow・git・依存関係等）を拒否、安全な変更だけを `serpkin/` ブランチにコミットして PR 作成
5. **You decide**: CI・プレビューチェックを通過後、人間がレビュー・マージ・デプロイ

### 安全機構（Guardrails）

- Claude Code は read-only トークンで動作し、コミット・プッシュ不可
- 変更はパッチとしてジョブ間を受け渡し、publish ジョブが workflow・git・依存関係・env・デプロイ設定・シンボリックリンクの変更を拒否
- 同時に開かれる Serpkin PR は最大1件
- デフォルトブランチの保護ルールと組み合わせて defense in depth

### プレビューSEOチェック

プレビューデプロイ完了時に自動実行され、以下を検出すると失敗させる：
- `noindex` の追加
- title や canonical の削除
- robots.txt や sitemap の破壊

### セットアップ手順

```bash
# 1. ワークフローファイルを生成
npx serpkin weekly

# 2. GitHub Secrets を設定
gh secret set SERPKIN_API_KEY
gh secret set ANTHROPIC_API_KEY
gh variable set SERPKIN_SITE_ID --body <site_id>

# 3. コミットして初回実行
git add .github/workflows && git commit -m "Add Serpkin workflows" && git push
gh workflow run serpkin-weekly.yml
```

### Codex 対応の可能性

FAQ で言及されている通り、Serpkin のテンプレートは現在 Claude Code を使用しているが、OpenAI の `openai/codex-action` で同じミッションファイルとガードレールを適用できる設計になっている。

## オージャストでの適用可能性

- **当てはまる**: オージャストのサイトは Next.js ベースで GitHub Actions を使用中。Serpkin の週次SEO改善パイプラインは既存の CI/CD に追加可能
- **考慮点**:
  - 英語サイトが対象（Serpkin の現状の対応言語）
  - Anthropic API キーの追加費用（クレジット消費は無料だが Claude Code 実行分は Anthropic 請求）
  - `SERPKIN_PR_TOKEN` を使用しない場合、CI が自動起動しない（手動で確認可能）
- **期待効果**: SEO 改善の着手漏れ防止、週次ルーティン化による継続的な順位改善、回帰防止

## 関連提案

- X-0040: LLM prompt caching model routing cost optimization
- X-0041: AI 開発 自動化 SEO LLMO UI 改善 実例 手順
- X-0039: Claude Code + LiteLLM + Gemini cache proxy