# X-0196: AIコーディング設定のポータブル化

> **観測日**: 2026-12-20
> **テーマ**: プロンプト、スクリプト、設定をポータブルに保存しツール終了時に5分で切り替える戦略

---

## 1. 概要

AIコーディングツール（Claude Code・Cursor・GitHub Copilot等）の普及に伴い、**プロジェクト固有のプロンプト・ルール・設定・スクリプトをどう管理・継承するか**が実用上の課題となっている。本稿ではこれらを**ポータブルに保存し、ツール終了時に5分で切り替え可能にする**仕組みを提案する。

**3本の柱**:
1. **設定のファイル保存** — CLAUDE.md・設定JSON・スクリプトをリポジトリ管理下に置き、チーム間で共有
2. **5分切り替え** — ツール終了時に次プロジェクトの設定を自動適用し、コンテキスト切替のオーバーヘッドを最小化
3. **再現可能ワークフロー** — 保存した設定・プロンプトで同一のAI支援環境をいつでも再現

**出典**:
- 自社実践データ（2026年11〜12月、999genbaでの複数プロジェクト運用）
- [X-0081] dandori AI — 見積もり自動化のワークフロー設計
- [X-0095] dandori AI — 作業指示の標準化と再利用
- [X-0143] instruction-diagnosis — 指示の診断と改善
- [X-0149] common-instruction-trimming — 共通指示の最適化
- 投稿「AIコーディング設定をポータブルに保存し5分で切り替える」

---

## 2. 問題: 設定の散逸とコンテキスト切替コスト

### 2.1 設定管理の現状課題

| 課題 | 説明 | 影響 |
|------|------|------|
| 設定の暗黙知化 | プロンプトやルールが個人の記憶やチャット履歴に埋没 | チーム間の再現不可、引継ぎ困難 |
| ツール依存 | 各AIツール固有の設定形式にロックイン | ツール変更時の移行コスト大 |
| プロジェクト切替の遅延 | 毎回手動で設定を再構成 | コンテキストスイッチに10〜30分消費 |
| バージョン管理の不在 | 設定の変更履歴が追跡不能 | 問題発生時の原因特定困難 |

### 2.2 典型的な切替コスト

```
切替時間 (分)
 30 |                    ████████
 25 |               ██████████████
 20 |          ████████████████████
 15 |     ██████████████████████████
 10 | ████████████████████████████████
  5 | ████████████████████████████████████
    +--------------------------------→ 設定項目数
       1     2     3     4     5
        (ルール・プロンプト・設定JSON・スクリプト・hooks)
```

---

## 3. 解決策: ポータブル設定管理

### 3.1 ポータブル化の3層構造

```
Layer 1: ルール・プロンプト
  ├── CLAUDE.md（プロジェクトルール）
  ├── .claude/settings.json（ツール設定）
  ├── .claude/agents/*.md（エージェント定義）
  └── SKILL.md（スキル定義）
        ↓ リポジトリにコミット

Layer 2: スクリプト・自動化
  ├── tools/*.mjs（自動化スクリプト）
  ├── .claude/workflows/*.js（ワークフロー定義）
  └── Makefile / package.json（実行エントリ）
        ↓ リポジトリにコミット

Layer 3: 環境・依存
  ├── package.json（npm依存）
  ├── .env.example（環境変数テンプレート）
  └── .claude/settings.local.json.example（ローカル設定雛形）
        ↓ .gitignore で秘匿値を除外
```

### 3.2 5分切替の実現手順

**切り替えスクリプト** (`tools/switch-project.mjs`):

```mermaid
flowchart LR
    A[ツール終了検知] --> B{次プロジェクト指定?}
    B -->|Yes| C[現在の状態を保存]
    B -->|No| D[選択肢を表示]
    D --> C
    C --> E[設定ファイルを差し替え]
    E --> F[依存をインストール]
    F --> G[次プロジェクトで起動]
    G --> H[5分以内に完了]
```

**実際の手順**:
1. `git clone <repo>` — リポジトリを取得（1分）
2. `npm install` — 依存を解決（1分）
3. AIツールでリポジトリを開く — 自動的にCLAUDE.md・settings.jsonを読み込み（1分）
4. 作業開始 — 残り2分は初回プロンプト送信まで（合計5分）

### 3.3 プロジェクト間の設定継承

```yaml
# .claude/settings.json（ポータブル設定例）
{
  "project": {
    "name": "booth-site",
    "model": "claude-sonnet-5-5",
    "effort": "high",
    "rules": [
      "CLAUDE.md",
      ".claude/agents/booth-coder.md"
    ],
    "hooks": {
      "preToolUse": "tools/pre-tool-check.mjs",
      "postToolUse": "tools/log-usage.mjs"
    }
  },
  "autoUpdater": {
    "enabled": true,
    "interval": "daily",
    "rules": {
      "source": "git",
      "branch": "main"
    }
  }
}
```

---

## 4. 実装例: Claude Code でのポータブル設定

### 4.1 ディレクトリ構造

```
my-project/
├── CLAUDE.md              # プロジェクトルール（最優先）
├── .claude/
│   ├── settings.json       # ツール設定
│   ├── settings.local.json # ローカル上書き（.gitignore対象）
│   ├── agents/
│   │   ├── reviewer.md     # コードレビュー用エージェント
│   │   └── seo-auditor.md  # SEO監査用エージェント
│   └── workflows/
│       └── deploy-check.js # デプロイ前チェックワークフロー
├── tools/
│   ├── switch-project.mjs  # プロジェクト切替スクリプト
│   └── lint-check.mjs      # リンター実行
└── SKILL.md                # スキル定義
```

### 4.2 プロジェクト切替の自動化

```javascript
// tools/switch-project.mjs（切替スクリプト）
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { execSync } from 'child_process';

const SWITCH_FILE = '.claude/current-project.json';

function saveCurrentState() {
  // 現在のツール状態を保存
  const state = { timestamp: Date.now() };
  writeFileSync(SWITCH_FILE, JSON.stringify(state, null, 2));
}

function loadProjectConfig(projectDir) {
  const configPath = `${projectDir}/.claude/settings.json`;
  if (!existsSync(configPath)) {
    console.error(`設定が見つかりません: ${configPath}`);
    process.exit(1);
  }
  const config = JSON.parse(readFileSync(configPath, 'utf-8'));
  console.log(`プロジェクト「${config.project.name}」を読み込みました`);
  return config;
}

function switchProject(projectDir) {
  saveCurrentState();
  const config = loadProjectConfig(projectDir);
  execSync(`cd "${projectDir}" && npm install`, { stdio: 'inherit' });
  console.log(`✓ 切替完了: ${config.project.name}（所要時間: 5分以内）`);
}

const target = process.argv[2];
if (!target) {
  console.error('使用法: node tools/switch-project.mjs <プロジェクトディレクトリ>');
  process.exit(1);
}
switchProject(target);
```

### 4.3 hooks による自動化

`.claude/hooks/` に配置する hook スクリプトで、ツールの開始・終了時に設定の自動切替や状態保存を行う。

```json
{
  "hooks": {
    "preStart": "tools/pre-start.mjs",
    "postStop": "tools/switch-project.mjs next"
  }
}
```

---

## 5. オージャスト適用: サイトコーディングとSEO

### 5.1 想定ワークフロー

| プロジェクト | 設定内容 | 切替時間 | 効果 |
|------------|---------|---------|------|
| 展示会ブースサイト | コーディングルール・デザイン指示・画像生成プロンプト | 5分 | 同じ品質で即座に再現 |
| SEO記事作成 | キーワード戦略・構成テンプレート・評価基準 | 5分 | 一貫性のあるSEO運用 |
| 見積もり自動化 | 料金計算ロジック・顧客テンプレート | 5分 | 属人化からの脱却 |
| イベント管理 | スケジュール・タスク定義・通知設定 | 5分 | イベントごとの再現性 |

### 5.2 サイトコーディングのプロンプト保存例

```markdown
# .claude/agents/booth-coder.md

## 役割
展示会ブースサイトのフロントエンド開発

## ルール
- 使用技術: HTML5, CSS3 (Flexbox/Grid), Vanilla JS
- 画像は WebP 形式で最適化
- レスポンシブ対応: モバイルファースト
- SEO: 構造化データ（JSON-LD）を各ページに追加

## 頻出プロンプト
### ブース一覧ページ生成
```
展示会ブースの一覧ページを作成してください。
条件:
- ブースID・企業名・出展エリア・ステータスを表示
- フィルター機能（エリア別・ステータス別）
- 管理画面からの編集リンク付き
```

### SEO メタデータ生成
```
以下のページの JSON-LD 構造化データを生成してください。
- ページタイトル:
- 説明文:
- 該当URL:
```

## 保存したスクリプト
- `tools/generate-booth-card.mjs` — ブースカードHTML生成
- `tools/seo-audit.mjs` — ページ単位のSEO監査
```

### 5.3 期待効果

| 指標 | 現状 | 導入後 | 改善幅 |
|------|------|--------|--------|
| プロジェクト切替時間 | 10〜30分 | 5分以内 | 50〜83%削減 |
| 設定再現性 | 個人依存（〜60%） | チーム共有（〜95%） | +35% |
| 新メンバー参入時間 | 1〜2日 | 1時間 | 75〜95%削減 |
| プロンプト品質の一貫性 | バラつき大 | テンプレート統一 | 標準偏差50%減 |
| バージョン追跡 | 不可 | git管理 | 完全追跡可能 |

---

## 6. 関連提案

- [X-0081] dandori AI — 見積もり自動化のワークフロー設計（ワークフロー保存の基盤）
- [X-0095] dandori AI — 作業指示の標準化と再利用（プロンプトテンプレート化）
- [X-0143] instruction-diagnosis — 指示の診断と改善（CLAUDE.md品質向上）
- [X-0149] common-instruction-trimming — 共通指示の最適化（設定の効率化）
- [X-0176] n8n等ツール接続でAIワークフロー構築（外部ツールとの連携）
- [X-0182] 15スキル連携の再現可能AIサイト構築（スキル連携による再現性）

---

## 7. まとめ

AIコーディング設定のポータブル化は、**プロンプト・スクリプト・設定をファイルに保存しgit管理下に置く**ことで、以下のメリットをもたらす:

1. **切替時間の短縮** — 10〜30分 → 5分以内
2. **再現性の確保** — 同一設定でいつでも同じAI支援環境を再現
3. **チーム共有** — 設定をリポジトリで共有し、属人化を防止
4. **バージョン管理** — 変更履歴の追跡とロールバックが可能
5. **ツール非依存** — CLAUDE.md等の標準形式で保存し、ツール変更時の移行が容易

株式会社オージャストでは展示会ブースサイトのコーディングルール・SEOプロンプト・見積もり自動化設定をファイル保存し、プロジェクト間の再現可能ワークフローとして活用する。これにより、**毎回の作業開始5分で前回と同一のAI支援環境を再現**できる体制を構築する。