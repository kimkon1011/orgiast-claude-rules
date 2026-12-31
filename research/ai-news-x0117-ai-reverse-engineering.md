# AIニュース提案 [X-0117]: AIコーディングエージェントでサイトをリバースエンジニアリング

**「AI Website Cloner と Screenshot to Code を組み合わせ、AIコーディングエージェントが参考サイトのスクリーンショット・DOM構造・デザイントークンを抽出し、自社アセットで再現するリバースエンジニアリングワークフローを確立する。」**

観測日: 2026-12-19
出典:
- https://github.com/JCodesMore/ai-website-cloner-template（MIT）
- https://github.com/abi/screenshot-to-code（MIT）

---

## 1. 2大ツールの概要

### 1.1 AI Website Cloner（JCodesMore/ai-website-cloner-template）⭐ 41k+

AIコーディングエージェント（Claude Code, Codex CLI, Cursor, OpenCode）向けのテンプレート＋CLIスキル。1つのURLから任意のWebサイトをNext.js 16アプリとしてクローンする。

| 項目 | 内容 |
|------|------|
| リポジトリ | https://github.com/JCodesMore/ai-website-cloner-template |
| スター数 | 41,000+ |
| ライセンス | MIT |
| 技術スタック | Next.js 16, React 19, shadcn/ui, Tailwind CSS v4, TypeScript strict |
| 必要環境 | Node.js 24+, AIコーディングエージェント |
| 推奨モデル | Claude Code with Opus 5.5 |

**4フェーズワークフロー（`/clone-website` コマンド）:**

| フェーズ | 内容 |
|---------|------|
| **Map** | ソースURLをローカルルートにマッピング。既存の作業を保持しながらルーティングを設計 |
| **Observe** | デスクトップ/モバイルの両ビューポートでページを検査。実際のアセット・フォントを抽出。インタラクション（スクロール・クリック・ホバー・時間駆動変化）を実行 |
| **Build** | 抽出したデザイントークン・コンポーネント仕様をもとに実装。独立したセクションは並列ビルド（git worktree利用） |
| **Compare** | ソースとローカルを同一ビューポート・状態で比較。視覚差分を修正し、プロダクションビルドチェックを通過 |

**プロジェクト構造:**
```
src/app/                          # Next.js ルート
src/components/sites/<site>/      # サイト固有コンポーネント・抽出SVG
public/sites/<site>/              # 画像・フォント・動画・アセット
docs/research/<site>/             # ページ概要・アセットマップ・検査証跡
.agents/skills/clone-website/     # 正規のAgent Skill定義
.claude/commands/clone-website.md # Claude Code用コマンドブリッジ
```

### 1.2 Screenshot to Code（abi/screenshot-to-code）⭐ 82k+

スクリーンショット・モックアップ・Figmaデザイン・画面収録をAIでコードに変換するアプリケーション。フロントエンド（React/Vite）＋バックエンド（FastAPI/Python）の構成。

| 項目 | 内容 |
|------|------|
| リポジトリ | https://github.com/abi/screenshot-to-code |
| スター数 | 82,000+ |
| ライセンス | MIT |
| 技術スタック | FastAPI (Python), React/Vite (Frontend) |
| 必要環境 | Poetry, Node.js, Playwright + 各AIプロバイダのAPIキー |
| 対応モデル | Gemini 3 Flash/3.1 Pro（推奨）, GPT-5.5/5.4 Mini, Claude Opus 4.6/4.8 |

**出力スタック（6種類）:**
- HTML + Tailwind, HTML + CSS
- React + Tailwind, Vue + Tailwind
- Bootstrap, Ionic + Tailwind

**Agent Tool-Calling System（バックエンド）:**
- 最大20ツールターンのループで動作
- 利用可能なツール: `create_file`, `edit_file`, `generate_images`, `remove_backgrounds`, `edit_images`, `extract_assets`, `screenshot_preview`, `save_assets`, `retrieve_option`
- **Screenshot Preview**: 生成したページをヘッドレスブラウザで描画し、AIが自身の出力を視覚的に検証可能
- WebSocket経由でリアルタイムストリーミング（思考過程・ツール呼び出し・コードプレビュー）

**必要なAPIキー:**
| キー | 役割 |
|------|------|
| `GEMINI_API_KEY` | コード生成、実アセット抽出、動画モード（推奨） |
| `OPENAI_API_KEY` | GPTコード生成 |
| `ANTHROPIC_API_KEY` | Claudeコード生成 |
| `REPLICATE_API_KEY` | 画像編集・背景除去・画像生成 |

---

## 2. リバースエンジニアリングワークフロー

### 2.1 両ツールの比較

| 比較軸 | AI Website Cloner | Screenshot to Code |
|--------|------------------|-------------------|
| 入力 | URL（ブラウザ経由） | スクリーンショット・Figma・動画 |
| 出力 | Next.js 16 フルプロジェクト | HTML/CSS/React/Vueコード断片 |
| 構造抽出 | DOM + スクリーンショット + インタラクション | スクリーンショットからの視覚推論 |
| デザイントークン | OKLCH色空間で抽出 | AIモデルが視覚的に推定 |
| インタラクション | クリック・ホバー・スクロール・時間駆動 | なし（静的画面） |
| 並列ビルド | git worktreeでセクション並列ビルド | 単一セッションでコード生成 |
| 検証 | 同一ビューポート・状態で視覚差分比較 | Screenshot Previewで自己検証 |
| 複数ページ | 対応（複数URL指定可） | 1枚のスクリーンショット単位 |
| エージェント連携 | 専用スキル（`/clone-website`） | Web UI + REST API |
| 日本語サイト対応 | フォント抽出＋再現可能 | モデルの視覚認識に依存 |

### 2.2 理想的な併用ワークフロー

両ツールを組み合わせることで、単体ではカバーしきれない領域を補完できる：

```
フェーズ1: 静的キャプチャ（Screenshot to Code）
  ├── 全ページのスクリーンショットを撮影
  ├── Figma/XDデザインデータがあれば取り込み
  ├── AIが視覚的にデザインを分析・コード化
  └── 色・フォント・スペーシングの初期推定

フェーズ2: 構造クローン（AI Website Cloner）
  ├── URLを指定してDOM構造・アセットを抽出
  ├── デスクトップ/モバイル両方でインタラクションを記録
  ├── 実フォント・実画像・アイコンSVGを抽出
  └── デザイントークンをOKLCHで正確に特定

フェーズ3: 統合・差異調整
  ├── Screenshot to Codeの視覚的出力を参考に
  ├── AI Website Clonerの構造的出力とマージ
  ├── 視覚差分を検出し調整（色・スペーシング・タイポグラフィ）
  └── アニメーション・トランジションを再現

フェーズ4: 自社アセット置換
  ├── 写真（ブース制作実績・イベント事例）を差し替え
  ├── ロゴ・ブランドカラーに変更
  ├── 説明文・サービス内容を自社情報に書き換え
  └── 不要な機能・ページを削除・統合

フェーズ5: ビルド・検証・デプロイ
  ├── npm run build でプロダクションビルド
  ├── 参考サイトとローカルを比較スクリーンショットで照合
  ├── Lighthouse等でパフォーマンス計測
  └── Vercel/Netlify等にデプロイ
```

### 2.3 代替・補完ツール

| ツール | 特徴 |
|--------|------|
| **clone-app**（ryanconte2122） | AI Website ClonerとScreenshot to Codeを明示的にチェーンする6段階パイプライン |
| **OpenAI Plugins url-to-code** | 12段階の詳細ワークフロー（利用規約確認→ブラウザキャプチャ→DOM抽出→インタラクションテスト→アセットコピー→QA） |
| **Rodrigo Nask手法** | 5フェーズ（偵察→基礎→設計書→並列ビルド→視覚QA）、Playwrightでフルページスクリーンショット |

### 2.4 一般的な精度と制限

- **初回一致率**: 85〜95%（ページ複雑度による）
- **クローン時間**: 15〜60分（1ページあたり）
- **抽出できないもの**: プロプライエタリなサーバーサイドロジック、プライベートDB、認証セッション
- **制限**: フィッシング・なりすまし・利用規約違反・デザインの横流しへの使用禁止（両リポジトリで明示）

---

## 3. セットアップ手順

### 3.1 AI Website Cloner

```bash
# テンプレートから新規プロジェクトを作成
# 方法A: AIエージェントに以下のプロンプトを与える
# "Set up https://github.com/JCodesMore/ai-website-cloner-template as a standalone project in a new folder."
# 方法B: GitHubの「Use this template」からリポジトリ作成後、AIエージェントに渡す

# 依存関係インストール
npm install

# 動作確認（lint + typecheck + build）
npm run check

# 開発サーバー起動
npm run dev

# Docker（代替）
docker compose up app --build
```

**クローン実行:**
```
/clone-website https://example.com
/clone-website https://example.com https://example.com/pricing  # 複数ページ
```

### 3.2 Screenshot to Code

```bash
# バックエンド（FastAPI）
cd backend
echo "GEMINI_API_KEY=your-key-here" > .env
echo "ANTHROPIC_API_KEY=your-key-here" >> .env
poetry install
poetry run playwright install chromium
poetry run uvicorn main:app --reload --port 7001

# フロントエンド（React/Vite）
cd frontend
pnpm install
pnpm dev

# Docker（一括）
# ルートディレクトリから
echo "GEMINI_API_KEY=your-key-here" > .env
docker-compose up -d --build
```

---

## 4. オージャストへの適用

### 4.1 展示会ブース制作会社サイトのUI改善

株式会社オージャストでは、優れた展示会ブース制作会社のWebサイトを参考に、自社サイトのUIを改善する。以下のシナリオでAIリバースエンジニアリングを活用する：

#### シナリオ1: 参考サイトの構造分析（AI Website Cloner）
```
1. 優れた展示会ブース制作会社サイトのURLを特定
2. AI Website Cloner で /clone-website を実行
3. 4フェーズで構造・デザイントークン・アセットを抽出
4. docs/research/<site>/ に分析レポートを自動生成
5. レイアウト・タイポグラフィ・色・スペーシング・アニメーションを把握
```

#### シナリオ2: 特定セクションの視覚的再現（Screenshot to Code）
```
1. 参考サイトの特定セクション（事例ギャラリー・料金表・問い合わせフォーム等）をスクリーンショット
2. Screenshot to Code に取り込み、HTML+Tailwindでコード生成
3. 生成されたコードを自社サイトに組み込み
4. Screenshot Previewで視覚的検証
```

#### シナリオ3: 自社アセットでの再現
```
1. 抽出したデザインフレームワーク（色・フォント・レイアウト）を維持
2. 自社のブース制作実績写真（Drive/ローカル）に差し替え
3. ロゴ・ブランドカラーに変更
4. サービス説明文・会社情報を自社内容に書き換え
5. 展示会イベント事例を追加
```

#### シナリオ4: レスポンシブ対応の確認
```
1. AI Website Cloner の Observe フェーズでデスクトップ(1440px)とモバイル(390px)両方を検査
2. ブレークポイント・ナビゲーションの振る舞いを把握
3. 自社サイトでも同様のレスポンシブ対応を実装
```

### 4.2 導入の優先順位

| 優先度 | 項目 | ツール | 期待効果 |
|--------|------|--------|---------|
| 🔴 高 | 参考サイトの構造分析 | AI Website Cloner | デザインパターンの体系的理解 |
| 🔴 高 | 事例ギャラリーの再現 | Screenshot to Code | ブース制作実績の視覚的訴求 |
| 🟡 中 | 料金表・サービス比較表 | AI Website Cloner | 情報設計の改善 |
| 🟡 中 | 問い合わせ導線 | Screenshot to Code | CVR向上 |
| 🟢 低 | アニメーション・トランジション | AI Website Cloner | ユーザー体験の向上 |

### 4.3 注意点・制約

- **利用規約の遵守**: 参考サイトの利用規約を確認し、許可された範囲でのみ使用する。デザインの参考として分析し、そのままコピーしない。
- **商用利用ライセンス**: 両ツールともMITライセンスで商用利用可能。ただし、クローン元サイトのコンテンツ（文章・画像）の権利は元サイトに帰属する。
- **API費用**: Screenshot to Code は各AIプロバイダのAPIキーが必要。Gemini APIは無料枠あり。AI Website Cloner はエージェントの使用量のみ（追加API費用なし）。
- **日本語フォント**: 日本語サイトではGoogle Fonts等から適切な日本語フォントを指定する必要がある。

---

## 5. まとめ

AI Website Cloner と Screenshot to Code は、それぞれ異なるアプローチでWebサイトのリバースエンジニアリングを可能にする。前者はURL起点でDOM・アセット・インタラクションまで構造的に抽出し、後者はスクリーンショット起点で視覚的なコード生成を行う。両者を組み合わせることで、参考サイトのデザインを構造的かつ視覚的に分析し、自社アセットで再現するワークフローが確立できる。

オージャストでは、展示会ブース制作会社の優れたサイトを参考に、AIエージェントが抽出したデザインパターンを自社サイトに適用することで、ブース制作実績・イベント事例を効果的に訴求するUIを実現できる。特にAI Website Cloner の4フェーズワークフローは、参考サイトのURLを与えるだけで構造分析から実装まで一貫して行えるため、人の手間を最小化しながら高品質なUI改善が可能になる。