# AIニュース提案 [X-0118]: SEO Autopilot — AIコーディングエージェントによるSEO改善ループの自動化

**Google Search Console の実データを起点に、AIコーディングエージェント（Claude Code / Codex / Cursor / Gemini 等）がタイトル・メタディスクリプション・構造化データ・正規URLを自動改善し、PRを出し、効果を測定するループを構築するOSSツール。2層レンダリング検証（`curl`生HTMLとChrome DevTools描画DOMのdiff）による「直したつもりがGoogleに届いていない」障害の防止が特徴。**

観測日: 2026-12-10
出典: [windyinwind/seo-autopilot](https://github.com/windyinwind/seo-autopilot)（MITライセンス・12 commits / 2 stars）

---

## 1. 概要

SEO Autopilot は、AIコーディングエージェントをデータドリブンなSEOエンジニアとして機能させるためのワークフロー定義と設定ファイルを提供する。特徴は以下の5段階ループ：

| 段階 | 処理 | 使用データ/ツール |
|------|------|------------------|
| ① Pull | GSCから表示回数・クリック・CTR・掲載順位・インデックス状況を取得 | GSC MCP（OAuth認証） |
| ② Analyze | クエリを「Critical」「High」「Growth」に分類 | AIエージェントの判断 |
| ③ Implement | タイトル・メタディスクリプション・JSON-LD・canonical・hreflang・sitemapを修正 | 隔離ブランチ上で実装 |
| ④ Verify | 生HTML（`curl`）とJS描画後DOM（Chrome DevTools）をdiff | Chrome DevTools MCP |
| ⑤ Ship | PRを作成（または auto-merge）し、7〜14日間CTR変化を追跡 | GitHub / GSC |

### 既存のX-0107との違い

X-0107（GSC × Claude Code SEO改善ループ）は自作CLIとGitHub Actions + Claude Code Action で同様のループを構築した事例（Zenn記事）だった。X-0118は**それをOSSツールとして汎用化・エージェント非依存化・インストーラ同梱**したプロダクトであり、以下の点で差別化される：

| 比較軸 | X-0107（事例記事） | X-0118（seo-autopilot） |
|--------|------------------|------------------------|
| 対応エージェント | Claude Code Action のみ | Claude, Codex, Cursor, Windsurf, Aider, Zed, Gemini, Jules |
| 配布形式 | 記事＋コード断片 | AGENTS.md + SKILL.md + plugin.json + インストーラ |
| レンダリング検証 | 記載なし | curl ↔ Chrome DevTools の2層diff |
| 構成ファイル | スクリプト単位 | 統一config（.seo-config.json） |
| 定期実行 | GitHub Actions cron | Actions workflow + local cron 両対応 |

## 2. 2層レンダリング検証の仕組み

SEO Autopilot の最も独自性の高い機能。修正が本番に反映されているかを以下の2層で確認する：

```
Layer A: curl <URL>          → クローラーの見る生HTML（SSR/プリレンダの正解）
Layer B: Chrome DevTools     → JS実行後の描画DOM（SPAの最終状態）
差分: Layer A ≠ Layer B      → 「編集したのにインデックスされない」障害を検出
```

この検証が重要なのは、Next.js/Nuxt/SPA サイトで「コンポーネントを編集したが、ビルドが通っていない」「プリレンダ設定が漏れている」などの理由で、編集がGoogleに届かないケースが多いため。X-0024（一次情報・画像）では「GSC生成AIレポートでのCTR測定」までだったが、X-0118は**編集→検証→出荷のCI/CDループにSEO視点の検証ゲートを組み込んだ**点で発展している。

## 3. エージェント非依存の設計

AGENTS.md がワークフローの全文を自己完結で持ち、各エージェントの読み込み方式に対応：

| ファイル | 対応エージェント | 読み込み方法 |
|---------|-----------------|-------------|
| `AGENTS.md` | Codex, Cursor, Windsurf, Aider, Zed, Gemini, Jules | リポジトリルートに配置 |
| `SKILL.md` | Claude Code, Gemini CLI | スキルディレクトリへインストール |
| `plugin.json` | Claude Code | プラグインとして読み込み |

インストーラ（`install.sh` / `install.js`）はこれを自動配置し、対応エージェントが存在すればスキルも自動インストールする。

## 4. オージャストへの適用可能性

### 適用候補サイト

| サイト | 技術スタック | 適用可能性 | 注意点 |
|--------|------------|-----------|--------|
| `orgiast.jp` | WordPress + カスタムテーマ | 高 | WordPressはSSRが基本でLayer A/B差分は少ない。GSC MCP設定が鍵 |
| `rebooth.co.jp` | WordPress | 高 | 同上。ブース営業ページのメタ改善に効果期待 |
| 展示会用LP（`apps/expo-apply/`） | Next.js (SSR/SPA) | 中 | 2層検証が効果的だが、GSCデータ量が少ない可能性 |

### 必要な準備

1. **GSC MCPの設定**（所要約10分）: OAuth認証でSearch Consoleデータの読み取りを許可
2. **Chrome DevTools MCPの設定**（推奨）: レンダリング検証を有効化
3. **`.seo-config.json` の作成**: サイトURL・ビルドコマンド・devサーバ設定・key_pages（構造化データ型のマッピング）

### 期待される効果

- 放置されがちなメタディスクリプション・タイトルの定期改善
- 構造化データ（JSON-LD）の一貫性維持
- 「編集したのに反映されていない」障害の早期発見
- 週次ループによるSEO改善の属人化防止

### 制約・リスク

- GSC MCPがCI環境から到達可能である必要がある（サービスアカウント認証推奨）
- GSCデータ量が少ない新規サイトでは効果を測りにくい
- auto-merge有効化はkimの承認が必要（社外送信・公開に該当）
- コンテンツ拡充などの「直し方が一意に決まらない」改善は自動化範囲外（X-0107と同様の線引き）

## 5. 結論

SEO Autopilot は、AIコーディングエージェントを使ったSEO改善ループをOSSとして汎用化したもので、「GSCデータ起点」「隔離ブランチでの安全な修正」「2層レンダリング検証」という3つの設計判断が実践的。オージャストのWordPressサイトへの適用は準備次第で即可能だが、GSC MCPの初期設定（約10分）とCI用サービスアカウントの準備が着手条件となる。