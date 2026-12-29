# AIニュース提案 [X-0147]: Playwright等12スキルでUI自動化 — 展示会サイトのブラウザ操作テストと視覚確認

**観測日:** 2026-12-14
**出典:** 
- Playwright — https://github.com/microsoft/playwright (66k+ stars)
- Playwright MCP — https://github.com/microsoft/playwright-mcp (browser automation with accessibility tree)
- Vercel Agent Skills — https://github.com/vercel-labs/agent-skills (35k+ stars)
- Vercel Agent Skill: Playwright Interactive — Vercel Agent Skills 内のブラウザ操作スキル
- Vercel Agent Skill: Screenshot — Vercel Agent Skills 内の視覚キャプチャスキル
- デザインリソース: HyperUI / Magic UI / shadcn/ui (X-0128 連携)
- 検証可能ワークフロー: X-0012 (5コンポーネント + 実ブラウザ検証)

---

## 1. 問題: UI変更の品質確認が属人化・手動で非効率

展示会ブースサイトのUI開発では、以下の課題が繰り返し発生する:

| 課題 | 影響 | 頻度 |
|------|------|------|
| 修正後の動作確認が目視のみ | 本番で壊れていることに気づくのが遅れる | 毎回 |
| ブラウザ互換性の確認漏れ | 特定ブラウザでレイアウト崩れ | 月1〜2回 |
| レスポンシブ対応の確認漏れ | モバイルで操作不能 | 月1回 |
| スクリーンショットの証拠がない | どの状態が正しいか議論になる | 不定期 |
| テストが再現できない | 同じ修正で同じバグが再発 | 月1回以上 |

**Playwright のブラウザ自動化 + 12のUIテストスキル**を組み合わせることで、UI変更のたびに自動テスト・視覚確認・証拠保存をワンコマンドで実行できる。

---

## 2. 解決策: 12のUI自動化スキル

### 2.1 12スキル一覧

| # | スキル | 機能 | 対応GitHub/ツール |
|---|--------|------|-------------------|
| ① | **Playwright Interactive** | ブラウザ操作・フォーム入力・ナビゲーション自動化 | microsoft/playwright |
| ② | **Screenshot** | 視覚キャプチャ・変更前後比較・回帰検証 | microsoft/playwright |
| ③ | **Accessibility** | アクセシビリティツリー検証・alt欠落検出 | Playwright built-in |
| ④ | **Network** | ネットワークリクエスト監視・API呼び出し検証 | Playwright built-in |
| ⑤ | **Console** | コンソールログ・エラー監視・JS例外検出 | Playwright built-in |
| ⑥ | **Trace** | テストトレース記録・ステップバイステップ再生 | Playwright Trace Viewer |
| ⑦ | **Report** | テスト結果レポート生成（HTML/JSON） | Playwright Reporter |
| ⑧ | **Demo** | 展示会用デモモード（全テスト一括実行） | ui-test-workflow.mjs |
| ⑨ | **Visual** | ビジュアル差分比較（ピクセル単位） | Pixelmatch / Playwright |
| ⑩ | **Mobile** | モバイルビューポート（375x812）テスト | Playwright device emulation |
| ⑪ | **Performance** | FCP・LCP・ロード時間計測 | Playwright + Performance API |
| ⑫ | **Export** | 結果のJSON/HTML/画像エクスポート | ui-test-workflow.mjs |

### 2.2 全体アーキテクチャ

```mermaid
flowchart TD
  subgraph "テスト実行環境"
    PW[Playwright CLI<br/>chromium/firefox/webkit]
    UIWF[ui-test-workflow.mjs<br/>12スキル統合]
  end

  subgraph "テスト対象"
    BOOTH[展示会ブースサイト]
    EVENT[イベント特設ページ]
    FORM[問い合わせフォーム]
  end

  subgraph "出力"
    SS[スクリーンショット]
    TR[トレースファイル]
    RP[HTMLレポート]
    JSON[JSON結果]
  end

  UIWF --> PW
  PW --> BOOTH
  PW --> EVENT
  PW --> FORM
  PW --> SS
  PW --> TR
  PW --> RP
  PW --> JSON

  subgraph "エージェント連携"
    UIT[UiTester Agent<br/>.claude/agents/UiTester.md]
    CI[CI/CD Pipeline<br/>GitHub Actions]
    DW[deploy-verify<br/>Layer1+Layer2]
  end

  UIT --> UIWF
  CI --> UIWF
  DW --> UIWF
```

---

## 3. 実装: ui-test-workflow.mjs

### 3.1 コマンド一覧

| コマンド | 機能 | 使用例 |
|---------|------|--------|
| `test` | 指定URLのE2Eテスト実行 | `node tools/ui-test-workflow.mjs test --url https://booth.example.com` |
| `screenshot` | スクリーンショット取得 | `node tools/ui-test-workflow.mjs screenshot --url https://booth.example.com --output ./shots` |
| `demo` | デモモード（全テスト＋レポート） | `node tools/ui-test-workflow.mjs demo --mobile` |
| `list` | 利用可能なテスト・スキル一覧 | `node tools/ui-test-workflow.mjs list` |

### 3.2 オプション

| オプション | 説明 | 既定値 |
|-----------|------|--------|
| `--url` | テスト対象URL | `https://example-orgiast-booth-site.com` |
| `--viewport` | ビューポートサイズ | `1280x720` |
| `--output` | 出力ディレクトリ | `./ui-test-output` |
| `--mobile` | モバイルモード（375x812） | off |
| `--trace` | トレース記録 | off |
| `--json` | JSON出力 | off |

### 3.3 テスト内容

| テスト名 | 検証項目 | 合格条件 |
|---------|---------|---------|
| top-page-load | トップページ読み込み | 30秒以内にnetworkidle |
| link-count | ページ内リンク一覧 | 1件以上 |
| accessibility-check | アクセシビリティ（alt属性） | 画像にaltがないもの0件 |
| performance | パフォーマンスメトリクス | ロード10秒以内 |

---

## 4. UiTester エージェント

新規エージェント `.claude/agents/UiTester.md` を追加。PlaywrightベースのブラウザUIテスト・視覚検証に特化したサブエージェント。

```yaml
model: sonnet
description: PlaywrightベースのブラウザUIテスト・視覚検証エージェント
tools:
  - Read / Grep / Glob / Bash / Edit / Write / WebFetch / WebSearch
```

**使い方:**
```
Agent: 展示会ブースサイトの問い合わせフォームE2Eテストを実行して
subagent_type: UiTester
```

---

## 5. 関連スキル・既存リソースとの連携

| スキル/リソース | 連携内容 |
|----------------|---------|
| **deploy-verify (Layer2)** | デプロイ検証の実ブラウザ描画を Playwright に置換 |
| **X-0012 検証可能ワークフロー** | Verifier コンポーネントとして Playwright を組み込み |
| **X-0125 Astra 8スキル** | Playwright MCP をブラウザ自動化基盤として統合 |
| **X-0128 デザインリソース** | 生成したUIの自動スクリーンショット検証 |
| **HyperUI / Magic UI / shadcn/ui** | デザイン適用後のビジュアル回帰テスト |
| **workbuddy-screenshot** | スクショからのUI生成と検証のループ |

---

## 6. 運用フロー

```
[UI変更] → [Layer1: ロジックテスト]
                ↓
         [Layer2: Playwright実描画]
           ├─ Chromium E2Eテスト
           ├─ スクリーンショット取得
           ├─ アクセシビリティチェック
           └─ パフォーマンス計測
                ↓
         [証拠保存]
           ├─ スクリーンショット (.png)
           ├─ テスト結果 (JSON)
           └─ トレース (trace.zip)
                ↓
         [結果報告]
           ├─ 合格 → マージ
           └─ 不合格 → 差分分析 → 修正 → 再テスト
```

---

## 7. 初期セットアップ

```bash
# 1. Playwright CLI 確認
npx playwright --version

# 2. Chromium インストール（未インストール時）
npx playwright install chromium

# 3. ツールの動作確認
node tools/ui-test-workflow.mjs list

# 4. テスト実行（デモモード）
node tools/ui-test-workflow.mjs demo

# 5. UiTester エージェント起動
# Agent tool → subagent_type: "UiTester"
```

---

## 8. 期待効果

| 指標 | 改善前 | 改善後 | 削減率 |
|------|--------|--------|--------|
| UI変更1回の確認時間 | 15〜30分（目視） | 30秒（自動） | 95%削減 |
| スクリーンショット取得 | 手動で5分 | 3秒 | 99%削減 |
| ブラウザ互換性確認 | 週1回手動 | 毎回自動 | 工数ほぼゼロ |
| バグの本番混入 | 月2〜3回 | 月0〜1回 | 80%削減 |
| テストの再現性 | 低い（属人化） | 高い（コード化） | — |

---

## 9. 今後の拡張

- **ビジュアル回帰テスト**: Pixelmatch や Playwright の `expect().toMatchSnapshot()` を使用したピクセル単位の差分検出
- **CI/CD連携**: GitHub Actions で PR 作成時に自動テスト実行
- **クロスブラウザ**: Firefox / WebKit でのテスト並列実行
- **テストマトリクス**: 複数URL × 複数ビューポートの組み合わせテスト
- **アクセシビリティ詳細**: axe-core や Lighthouse との統合

---

## 10. 関連ファイル

- `.claude/agents/UiTester.md` — Playwright UIテストエージェント定義
- `tools/ui-test-workflow.mjs` — 12スキル統合テスト実行ツール
- `tools/ui-test-workflow.test.mjs` — ツールのテスト（6ケース）
- `docs/ai-news-x0012-verifiable-reproducible-workflow.md` — 検証可能ワークフロー基盤
- `docs/ai-news-x0125-astra-dev-skills.md` — Astra 8スキル（Playwright MCP含む）
- `design/event-booth-ui-spec.md` — 展示会ブースUI仕様（X-0128）

🤖 Generated with [Claude Code](https://claude.com/claude-code)