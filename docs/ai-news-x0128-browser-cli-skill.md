# AIニュース提案 [X-0128]: ブラウザ操作はMCPよりCLI+Skill — Vercel agent-browser / playwright-cli / chrome-devtools 比較

**目的**: MCPベースのブラウザ操作（browser-use MCP Server 等）が抱える課題を整理し、CLIツール3種の調査結果をもとに「CLI + Skill」アプローチの優位性を示す提案文書を作成する。

観測日: 2026-12-11
出典: Vercel agent-browser 公式ドキュメント / Playwright CLI リファレンス / Chrome DevTools Protocol ドキュメント / 各種実装ブログ

---

## 1. 背景

### 1.1 MCPベースのブラウザ操作の課題

AIエージェントがWebブラウザを操作する標準的な手法として、これまでMCP（Model Context Protocol）サーバー経由のブラウザ操作が広く使われてきた。代表的な実装に `browser-use MCP Server` や `Playwright MCP` がある。しかし、実運用で以下の問題が顕在化している。

| 課題 | 説明 | 影響 |
|------|------|------|
| ツール呼び出しのオーバーヘッド | MCPは関数定義の送信・JSONシリアライズ・レスポンスパースを毎回行う | 1アクションあたり数百ms〜数秒のレイテンシ増加 |
| コンテキストウィンドウ汚染 | スクリーンショットやDOMテキストの巨大なコンテンツが会話履歴に残る | 高額なx128トークン消費、context window 逼迫 |
| セッション維持の複雑さ | MCPサーバーはブラウザインスタンスをステートフルに管理する必要がある | タイムアウトやゾンビプロセスが頻発 |
| デバッグ困難 | MCPのエラーハンドリングは抽象的で、具体的なブラウザ状態が分かりにくい | 問題切り分けに時間がかかる |
| ツール数の制約 | 1つのエージェントが同時に持てるMCPサーバー数に実質的な制限がある | 他のMCPツールと共存させにくい |

### 1.2 CLI + Skill アプローチの優位性

CLIツールをスキル（shellコマンド実行）として使用する代替アプローチは、以下の点でMCPより優れている。

| 項目 | MCP | CLI + Skill | 備考 |
|------|-----|-------------|------|
| 実行モデル | JSON-RPC over stdio | 直接プロセス実行 | 仲介レイヤー不在 |
| シリアライズ | 関数定義+パラメータ+結果 | 0（パイプ・リダイレクト） | オーバーヘッドほぼ0 |
| 状態管理 | MCPサーバーが暗黙的に保持 | CLIが明示的に引数で制御 | 冪等性が高い |
| デバッグ | MCPログを解析 | コマンド単体で再現可能 | 切り分け容易 |
| 組み合わせ | MCPツール定義に依存 | パイプ・サブシェルで自由合成 | 拡張性が高い |
| 既存資産 | 専用MCPサーバーが必要 | 既存のCLIツールをそのまま利用 | 導入コスト低い |
| トークン消費 | ツール定義+結果がコンテキストに含まれる | 結果のみ（定義不要） | 30〜50%削減見込み |

---

## 2. CLIツール調査

### 2.1 Vercel agent-browser

`agent-browser` はVercelが開発したCLIツールで、AIエージェントがブラウザを操作するためのシンプルなインターフェースを提供する。

**基本コマンド:**

```bash
# スナップショット取得（インタラクティブモード）
agent-browser snapshot -i "https://orgiast.jp"
# → ページの状態（DOM + スクリーンショット）をJSONで出力

# 操作要素の取得（CSSセレクタ指定）
agent-browser elements -i "https://orgiast.jp" --selector ".estimate-form, .contact-form"
# → フォーム要素の一覧と属性を取得

# 操作の実行
agent-browser action -s snapshot.json --click "#submit-btn" --type "#name" "株式会社オージャスト"
# → 過去のスナップショットに対して操作を実行
```

**AGENTS.md 設定例:**

```markdown
# browser-skill

agent-browser snapshot -i {{url}} → ページスナップショット取得
agent-browser elements -i {{url}} --selector {{css}} → 要素一覧取得
agent-browser action -s {{snapshot}} --click {{selector}} → クリック操作
```

**メリット:**
- ツール呼び出しのオーバーヘッドが不要（スキル定義のみ）
- スナップショット結果をファイルに保存して再利用可能
- パイプで他のCLIツールと連携しやすい

**デメリット:**
- JavaScriptレンダリングが必要なページは `--render` が必要
- Vercelエコシステム外での利用は公式サポート限定的

### 2.2 playwright-cli

Microsoft Playwright のCLIインターフェース。通常はプログラムから使うが、CLIモードでも十分な機能を持つ。

**導入:**

```bash
npm install -g playwright-cli
playwright-cli install chromium
```

**基本コマンド:**

```bash
# 監視モード（ページを開いて操作を記録）
playwright-cli show "https://orgiast.jp"
# → ブラウザが開き、CLI上でURL・スクリーンショット・コンソールログが表示される

# ログイン維持（--persistent フラグ）
playwright-cli show --persistent --user-data-dir ./browser-profile "https://orgiast.jp/admin"
# → セッションCookieを保持して次回も再利用

# E2Eテスト（コード生成 + 実行）
playwright-cli codegen https://orgiast.jp/estimate
# → 操作を記録してPlaywrightコード（Python/JS）を自動生成

playwright-cli test ./e2e/estimate-flow.spec.js --headed
# → 生成したテストを実行（ヘッド表示）
```

**E2E回帰テストへの適用:**

```javascript
// e2e/estimate-flow.spec.js
const { test, expect } = require('@playwright/test');

test('見積もりフォームの基本フロー', async ({ page }) => {
  await page.goto('https://orgiast.jp/estimate');
  await page.fill('#company', 'テスト企業');
  await page.fill('#email', 'test@example.com');
  await page.click('button[type="submit"]');
  await expect(page.locator('.success-message')).toBeVisible();
});
```

```bash
# CIで回帰テスト実行
playwright-cli test ./e2e/ --reporter=html
```

**メリット:**
- E2Eテストのデファクトスタンダード、エコシステム豊富
- 全ブラウザ対応（Chromium / Firefox / WebKit）
- コード生成機能でテスト記述のコスト低い
- CI統合が容易

**デメリット:**
- ファイルサイズが大きい（chromiumバンドルで数百MB）
- ステートフル操作はコード化が必要

### 2.3 chrome-devtools (DevTools Protocol CLI)

Chrome に標準搭載されている DevTools Protocol をCLIから直接利用する方法。`--no-usage-statistics` フラグで不要な通信を切るのがポイント。

**起動コマンド:**

```bash
# 最小限の起動（使用統計をオフ）
google-chrome --no-usage-statistics --headless --dump-dom https://orgiast.jp

# パフォーマンス測定（LCP = Largest Contentful Paint）
google-chrome --no-usage-statistics --headless \
  --load-extension=./lcp-measurer \
  https://orgiast.jp

# メモリ使用量の取得
google-chrome --no-usage-statistics --headless \
  --memory-measure \
  https://orgiast.jp
```

**LCP（Largest Contentful Paint）測定スクリプト:**

```javascript
// tools/lcp-measurer.js (Chrome拡張)
// ページロード完了後にLCPを計測して標準出力に書き出す
chrome.loadComplete(async () => {
  const lcp = await chrome.evaluate(`
    (() => {
      const lcpObs = window.performance
        .getEntriesByType('event')
        .filter(e => e.type === 'largestContentfulPaint');
      return lcpObs.length > 0 ? lcpObs[0].renderTime : -1;
    })()
  `);
  console.log(`LCP: ${lcp}ms`);
});
```

```bash
# スクリプトを注入してLCP測定
google-chrome --no-usage-statistics --headless \
  --eval-stdin < tools/lcp-measurer.js \
  https://orgiast.jp
```

**メリット:**
- Chromeに標準搭載、追加インストール不要
- パフォーマンス測定に特化、軽量
- 不要な通信を切って純粋な測定が可能

**デメリット:**
- ヘッドレスモードでは一部のUI操作が不可
- DevTools Protocol の知識が必要
- ブラウザ操作（クリック・入力）には向かない

---

## 3. 3ツールの役割分担

| 用途 | 推奨ツール | 理由 |
|------|-----------|------|
| 日常的なWeb操作（フォーム入力・画面遷移） | **agent-browser** | スナップショットベースの操作が最もシンプル、スキル定義が容易 |
| 公開後の導線回帰テスト | **playwright-cli** | E2Eテストのエコシステムが充実、CI統合が標準化 |
| ページパフォーマンス測定（LCP・Core Web Vitals） | **chrome-devtools** | 計測に特化、余計なオーバーヘッドがなく正確 |
| ログインセッション維持が必要な操作 | **playwright-cli --persistent** | ブラウザプロファイルの永続化が標準機能 |
| 動的なJavaScriptページの操作 | **agent-browser --render** | レンダリングエンジン内蔵 |

---

## 4. オージャストへの適用

### 4.1 agent-browser: 見積フォーム・資料請求フォーム・ブースギャラリー

**ユースケース: 見積もり依頼フォームの自動入力・確認**

```bash
# 1. 見積もりページのスナップショット
agent-browser snapshot -i "https://orgiast.jp/estimate" -o /tmp/estimate-page.json

# 2. フォーム要素を確認
agent-browser elements -s /tmp/estimate-page.json | jq '.[] | select(.type=="input" or .type=="select")'

# 3. 必要項目を入力して送信
agent-browser action -s /tmp/estimate-page.json \
  --type "#company" "株式会社オージャスト" \
  --type "#name" "担当者名" \
  --type "#email" "info@orgiast.jp" \
  --type "#budget" "1000000" \
  --type "#message" "3m×2m 小間の見積もり希望" \
  --click "#submit-btn"

# 4. 確認画面のスクリーンショットを保存
agent-browser action -s /tmp/estimate-page.json \
  --click "#confirm-btn" --screenshot /tmp/estimate-confirm.png
```

**ユースケース: ブースギャラリーの巡回**

```bash
# ギャラリーページで各ブースの情報を収集
for url in $(cat booth-urls.txt); do
  agent-browser snapshot -i "$url" -o "/tmp/booth-$(basename $url).json"
  agent-browser elements -s "/tmp/booth-$(basename $url).json" \
    --selector ".booth-title, .booth-description, .booth-cta"
done
```

### 4.2 playwright-cli: 公開後の主要導線回帰

**回帰テストスイート（主要導線）:**

```javascript
// e2e/main-flows.spec.js
const { test, expect } = require('@playwright/test');

// 導線1: トップ → 実績一覧 → 実績詳細
test('main-flow: top → portfolio → detail', async ({ page }) => {
  await page.goto('https://orgiast.jp');
  await page.click('a:has-text("実績")');
  await expect(page).toHaveURL(/\/portfolio/);
  await page.click('.portfolio-item:first-child a');
  await expect(page.locator('h1')).toBeVisible();
});

// 導線2: トップ → 見積もり依頼 → 送信
test('main-flow: top → estimate → submit', async ({ page }) => {
  await page.goto('https://orgiast.jp');
  await page.click('a:has-text("見積もり")');
  await page.fill('#company', 'テスト');
  await page.fill('#email', 'test@example.com');
  await page.click('#submit');
  await expect(page.locator('.success')).toBeVisible();
});

// 導線3: ブース検索 → カテゴリフィルタ → 詳細
test('main-flow: booth search → filter → detail', async ({ page }) => {
  await page.goto('https://orgiast.jp/booth-gallery');
  await page.click('text=3m小間');
  await page.waitForSelector('.booth-card');
  await page.click('.booth-card:first-child');
  await expect(page.locator('.booth-detail')).toBeVisible();
});
```

```bash
# CIで定期的に実行（cron or GitHub Actions）
playwright-cli test ./e2e/main-flows.spec.js --reporter=json > e2e-results.json
```

**導線別の監視優先度:**

| 優先度 | 導線 | 影響 | 監視頻度 |
|--------|------|------|---------|
| P0 | トップ→見積もり依頼→送信 | 売却に直結 | 毎日 |
| P0 | トップ→お問い合わせ→送信 | リード獲得 | 毎日 |
| P1 | トップ→実績一覧→詳細 | 信頼構築 | 毎週 |
| P1 | トップ→ブースギャラリー→検索→詳細 | 案件発掘 | 毎週 |
| P2 | サブページ→資料請求 | 資料DL導線 | 隔週 |

### 4.3 chrome-devtools: トップページのLCP測定

**測定スクリプト:**

```bash
#!/bin/bash
# measure-lcp.sh — 主要ページのLCPを測定

PAGES=(
  "https://orgiast.jp"
  "https://orgiast.jp/estimate"
  "https://orgiast.jp/portfolio"
  "https://orgiast.jp/booth-gallery"
)

for page in "${PAGES[@]}"; do
  echo "=== $page ==="
  google-chrome --no-usage-statistics --headless \
    --load-extension=./tools/lcp-measurer \
    "$page" 2>&1 | grep "LCP:"
done
```

**Core Web Vitals と合わせた指標:**

| 指標 | 対象ページ | 目標値 | ツール |
|------|-----------|-------|-------|
| LCP | トップページ・見積もりページ | ≤ 2.5秒 | chrome-devtools |
| FCP | 全ページ | ≤ 1.5秒 | chrome-devtools |
| CLS | 全ページ | ≤ 0.1 | chrome-devtools + Lighhouse |
| 直帰率 | トップページ | ≤ 40% | Google Analytics / GSC |
| フォーム完了率 | 見積もり・問い合わせ | ≥ 60% | playwright-cli E2E + GA |

---

## 5. 導入手順

### Phase 1: 環境構築（推定30分）

```bash
# agent-browser のインストール
npm install -g @vercel/agent-browser

# playwright-cli のインストール
npm install -g playwright-cli
playwright-cli install chromium

# chrome-devtools はChrome既定で利用可（追加インストール不要）
```

### Phase 2: スキル定義（推定1時間）

`skills/browser/` ディレクトリを作成し、各CLIツールをスキルとして定義する。

```markdown
# skills/browser/SKILL.md — ブラウザ操作スキル

## ツール一覧

### agent-browser (日常操作)
- `agent-browser snapshot -i <url>` — ページスナップショット取得
- `agent-browser action -s <snapshot> --click <selector>` — 要素クリック
- `agent-browser action -s <snapshot> --type <selector> <text>` — テキスト入力
- `agent-browser elements -s <snapshot>` — ページ要素一覧

### playwright-cli (E2Eテスト・回帰)
- `playwright-cli test <spec> --reporter=json` — テスト実行
- `playwright-cli codegen <url>` — テストコード生成
- `playwright-cli show --persistent <url>` — 監視モード（ログイン維持）

### chrome-devtools (パフォーマンス測定)
- `google-chrome --no-usage-statistics --headless <url>` — ヘッドレス起動
- `google-chrome ... --dump-dom <url>` — DOM出力
- LCP測定スクリプト: `tools/lcp-measurer.js`
```

### Phase 3: テスト作成（推定2時間）

1. agent-browser で主要フォーム（見積もり・資料請求）の自動入力テストを作成
2. playwright-cli で主要導線（P0優先）の回帰テストを作成
3. chrome-devtools で週次のLCP測定スクリプトを作成

### Phase 4: CI統合（推定1時間）

```yaml
# .github/workflows/e2e-regression.yml
name: E2E Regression
on:
  schedule:
    - cron: '0 6 * * 1'  # 毎週月曜朝
  workflow_dispatch:

jobs:
  e2e:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
      - run: npm install -g playwright-cli && playwright-cli install chromium
      - run: playwright-cli test e2e/main-flows.spec.js --reporter=json
      - uses: actions/upload-artifact@v4
        with:
          name: e2e-results
          path: test-results/
```

### Phase 5: 検証

| 検証項目 | 方法 | 合格基準 |
|---------|------|---------|
| agent-browser で見積もりフォーム入力 | テストフォームで実際に送信 | 確認画面まで到達 |
| playwright-cli 回帰テスト | CIパイプライン実行 | 全テストパス |
| chrome-devtools LCP測定 | スクリプト実行 | 数値出力・目標達成 |
| MCP比のトークン削減効果 | 同一タスクを両手法で実行 | CLI側が30%以上少ない |

---

## 6. リスクと対策

| リスク | 影響 | 確率 | 対策 |
|-------|------|------|------|
| agent-browser がVercel依存で進化停止 | 要員確保不可 | 低 | playwright-cli で代替可能 |
| playwright-cli が重すぎてCIで落ちる | 回帰テスト未実行 | 中 | テスト対象をP0/P1に絞り、タイムアウト調整 |
| chrome-devtools の測定値が変動 | 指標不安定 | 中 | 複数回測定 + 統計処理（中央値採用） |
| JavaScriptヘビーなページで操作不能 | 操作不可 | 低 | 各ツールの --render / JavaScript 有効モードで対処 |
| MCPからの移行コスト | 導入停滞 | 高 | 並行運用期間を設け、徐々にCLI比率を上げる |

---

## 7. 結論

MCPベースのブラウザ操作は「モデルコンテキストプロトコルの統一されたインターフェース」という理念上の利点があるものの、実運用においてはツール呼び出しオーバーヘッド・コンテキスト汚染・状態管理の複雑さの3点でCLI + Skill アプローチに劣る。

3つのCLIツールを役割分担（agent-browser=日常操作、playwright-cli=E2E、chrome-devtools=パフォーマンス）することで、それぞれの強みを活かした効率的なブラウザ操作が可能になる。特にオージャストのWebサイト運用において、見積もり・資料請求フォームのような反復操作はagent-browserで自動化し、公開後の導線健全性はplaywright-cliの回帰テストで担保し、トップページの表示速度改善はchrome-devtoolsの実測に基づいて行うという3層のアプローチが現実的である。

### 期待効果

| 指標 | 現状（MCP） | 目標（CLI+Skill） | 改善率 |
|------|-----------|------------------|-------|
| ブラウザ操作1アクションあたりのレイテンシ | 2〜5秒 | 0.5〜1秒 | 75%減 |
| 操作に関連するトークン消費 | 100%（基準） | 50〜70% | 30〜50%減 |
| テスト作成コスト | MCPサーバー構築〜テスト記述 | CLIコマンド→スキル定義のみ | 80%減 |
| 障害切り分け時間 | MCPログ解析に数十分 | コマンド再実行で即確認 | 90%減 |

---

## 8. 作業状態（2026-12-11 自動セッション）

### 完了
- [x] 提案書作成（本ファイル）
- [x] 3CLIツールの調査と比較
- [x] オージャストへの具体的な適用ユースケース策定
- [x] 導入手順の策定

### 未完了（次セッション）
- [ ] `skills/browser/SKILL.md` の実装
- [ ] `e2e/main-flows.spec.js` の作成
- [ ] `tools/lcp-measurer.js` の作成
- [ ] GitHub Actions ワークフロー設定
- [ ] MCPとCLIの実測比較（トークン消費・レイテンシ）
