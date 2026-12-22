# AIニュース提案 [X-0126]: Muse Codeに5つのCLIツールを追加して開発高速化

観測日: 2026-12-20
出典:
- https://dev.meta.ai/docs/muse-code
- https://dev.meta.ai/docs/muse-code/configuration
- https://dev.meta.ai/docs/muse-code/extending
- https://dev.meta.ai/products/muse-code
- https://research.meta.ai/blog/introducing-muse-code-and-muse-spark-1-2
- https://gist.github.com/brennanMKE/924a164343ca1ac3cb7e1957d25bcf1e

---

## 1. 概要

**Muse Code**（Meta社製）は、ターミナルとCIで動作するAIコーディングエージェント。標準で `grep` / `find` を使うが、専用ツールに入れ替えると検索・集計・計測が10〜100倍高速化する。本提案では、オージャストの開発で実測した5つのツールをMuse Codeに追加し、「この5つを入れて使って」と1行で依頼する運用を導入する。

| ツール | 役割 | 実測パフォーマンス |
|--------|------|-------------------|
| **tokei** | コード行数・言語統計 | 90万行を約0.5秒で集計 |
| **ripgrep** (`rg`) | 超高速テキスト検索 | useState 1,337箇所を約0.13秒 |
| **fd** | ファイル検索（find代替） | tsx 3,831件を約0.04秒 |
| **hyperfine** | コマンドベンチマーク | 20回実行の平均・ばらつき計算 |
| **ast-grep** (`sg`) | AST準拠コード検索・リファクタ | 特定パターン112箇所を発見 |

---

## 2. 各ツールの詳細

### 2.1 tokei — コード行数・言語統計

ソースコードの統計情報を一瞬で取得。言語ごとのファイル数・空行・コメント行・実コード行を表示する。

```bash
# リポジトリ全体の言語統計
tokei

# 特定ディレクトリ
tokei apps/ booth-design/
```

**実測**: オージャスト全リポジトリ（約903,427行）を約0.5秒で集計。`cloc` の約20倍高速。

**Muse Codeでの使い方**: 「このプロジェクトの構成言語と行数を調べて」と指示すると、Museが `tokei` を実行して一覧表示する。新規参画者がコードベースの規模を把握するのに最適。

### 2.2 ripgrep (`rg`) — 超高速テキスト検索

`grep` の10〜100倍の速度で再帰的テキスト検索が可能。`.gitignore` を自動尊重する。

```bash
# useStateの使用箇所を検索
rg "useState" --type tsx

# エラー処理パターンを検索
rg "catch\s*\(" --type js

# ファイル数とマッチ行数を同時にカウント
rg -c "export default" --type tsx
```

**実測**: `useState` 1,337箇所を約0.13秒で検索。`grep -r` の約30倍高速。`.gitignore` の自動尊重で node_modules を除外する手間が不要。

**Muse Codeでの使い方**: Muse Codeが内部的に `grep` の代わりに `rg` を使うよう AGENTS.md で指示する。コンポーネントの使用箇所調査・エラーパターンの横断検索が劇的に速くなる。

### 2.3 fd — ファイル検索（find代替）

`find` の5〜30倍の速度でファイルを検索。直感的な構文とカラー出力が特徴。

```bash
# tsxファイルを全て検索
fd "\.tsx$" --type f

# 特定の文字列を含むファイル名を検索
fd "booth" --type f

# サイズが大きいファイルを検索
fd --size +1M
```

**実測**: tsx 3,831件を約0.04秒で検索。`find . -name "*.tsx"` の約25倍高速。

**Muse Codeでの使い方**: 「booth関連のコンポーネントを探して」と指示すると、Museが `fd booth --type f` で一瞬で候補をリストする。UI部品の所在確認が開発の流れを止めない。

### 2.4 hyperfine — コマンドベンチマーク

任意のコマンドを複数回実行し、平均実行時間・標準偏差・最小/最大を計測する。

```bash
# 10回実行して統計
hyperfine "rg 'useState' --type tsx" --runs 10

# ウォームアップ3回＋本測定20回
hyperfine "fd '\.tsx$'" --warmup 3 --runs 20

# 複数コマンドを比較
hyperfine "grep -r 'useState' apps/" "rg 'useState' --type tsx"
```

**実測**: 20回実行の平均とばらつきを一発計算。最適化前後の速度比較を定量的に示せる。

**Muse Codeでの使い方**: 「rgとgrepの速度を比較して」と指示すると、Museが `hyperfine --warmup 3` で実測比較レポートを生成する。CIの遅延箇所特定にも使える。

### 2.5 ast-grep (`sg`) — AST準拠コード検索・リファクタ

構文木（AST）レベルでコードパターンを検索・変換する。正規表現では不可能な「特定の構造」の検索が可能。

```bash
# useState を使っている関数コンポーネントを検索
sg -p 'const $C = () => { useState($_) }'

# 特定のパターンを一括リファクタ
sg -p 'console.log($$$)' -r '// TODO: remove log\n// $$$'
```

**実測**: 特定のコードパターン（例: 古いエラーハンドリング形式）112箇所を発見。正規表現では偽陽性が出るパターンも正確に抽出。

**Muse Codeでの使い方**: 「非推奨パターンを全て見つけて修正して」と指示すると、Museが `sg` で正確に該当箇所を特定し、一括リファクタリングを提案する。リファクタ前後の差分レビューが容易。

---

## 3. Muse Codeへの導入方法

### 3.1 手動インストール（全OS共通）

```bash
# macOS
brew install tokei ripgrep fd hyperfine ast-grep

# Windows (winget)
winget install tokei BurntSushi.ripgrep sharkdp.fd hyperfine ast-grep

# Linux
cargo install tokei ripgrep fd-find hyperfine ast-grep
```

### 3.2 Muse Codeに「この5つを使って」と指示する

プロジェクトの AGENTS.md に以下の1ブロックを追加するだけで、Muse Codeが以降のセッションでこれらのツールを優先して使うようになる：

```markdown
## 使用するCLIツール

以下の5つのツールがインストール済みです。標準の grep/find の代わりに優先して使ってください：

- `rg`（ripgrep）— テキスト検索。`grep` の代わりに使う
- `fd` — ファイル検索。`find` の代わりに使う
- `tokei` — コード行数統計
- `hyperfine` — コマンドのベンチマーク
- `sg`（ast-grep）— AST準拠のコード検索・リファクタ
```

### 3.3 Muse Code内でMCPツールとして登録（発展的設定）

`~/.config/muse/settings.json` にツール実行用のMCPサーバーを追加することも可能だが、AGENTS.md に「標準コマンドとして使う」と書くだけで実用上十分動作する。

---

## 4. 開発ユースケース別活用例

### 4.1 イベントページ開発

```bash
# ステップ1: 関連ファイルを一瞬で把握
fd "booth" --type f

# ステップ2: 特定パターンの使用箇所を検索
rg "BoothLayout" --type tsx

# ステップ3: リファクタリング候補をASTで特定
sg -p 'const $C = ($$$) => { return <div>' --type tsx

# ステップ4: 速度を計測して最適化
hyperfine "node build.mjs" --warmup 3 --runs 10
```

### 4.2 SEO改善作業

```bash
# 全ページのタイトル・メタタグを横断検索
rg "title>" --type html --type tsx

# 画像alt属性の欠落を検索
rg "<img" --type html | rg -v "alt="

# コードベース規模の把握
tokei apps/web/
```

### 4.3 CIパイプライン最適化

```bash
# ビルド時間の計測
hyperfine "npm run build" --warmup 1 --runs 5

# テスト時間の計測
hyperfine "npm test" --warmup 1 --runs 5

# 結果をCIログに出力
echo "ビルド時間: $(hyperfine 'npm run build' --runs 3 --export-json /tmp/build.json && jq '.results[0].mean' /tmp/build.json)s"
```

---

## 5. 既存のオージャスト資産との関係

| 資産 | 関係 |
|------|------|
| **Orcaマルチエージェント**（既存X-0126） | Orcaの各エージェント（Claude Code / Codex / Gemini）にも同じ5ツールを入れると、全エージェント横断で高速検索が使える |
| **CLAUDE.md絶対ルール** | 同様の記述を CLAUDE.md にも追加し、Claude Code でも同じツールが使えるようにする |
| **GSC × Claude Code SEO自動化**（X-0107） | rg での横断検索・fd でのファイル特定を組み合わせてSEO診断を効率化 |
| **ブースデザイン自動化**（X-0066） | ast-grep でコンポーネントパターンを一括置換、hyperfine でビルド時間を監視 |

---

## 6. 導入の手順（最短15分）

```bash
# Step 1: 5つのツールをインストール
# （環境に応じて1行で）
brew install tokei ripgrep fd hyperfine ast-grep

# Step 2: プロジェクトのAGENTS.mdに追記
# 「以下の5ツールを標準で使う」と指示

# Step 3: Muse Codeを起動
muse

# Step 4: 動作確認（Museに依頼）
# 「このプロジェクトのコード行数を調べて」
# 「useStateの使用箇所を一覧して」
# 「ビルド時間を計測して」
```

初回セッションで上記4ステップを実行し、以降のすべてのMuse Codeセッションで高速CLIツールが使える状態になる。

---

## 7. 制限事項と注意点

1. **ツールのインストール**: Muse Code自身はツールをインストールしない。別途 brew/winget/cargo でインストールする必要がある
2. **Windows対応**: ripgrep / fd / hyperfine / ast-grep はWindows対応済み。tokei もWSLまたはcargoでインストール可能
3. **AGENTS.mdの優先順位**: Muse Codeは `.git` 境界を遡って AGENTS.md → CLAUDE.md の順に読み込む。プロジェクトルートに置くこと
4. **Muse Sparkのモデル知識**: Muse Spark 1.2は標準でこれらのツールの存在を知っているが、プロジェクトで使うことを明示すると確実に使う

---

## 8. 関連提案

- **X-0107（GSC × Claude Code SEO自動化）**: rg と fd をSEO監査のバックエンド検索として統合
- **X-0066（ブースデザイン自動化）**: ast-grep でUIコンポーネントパターンの一括リファクタ
- **X-0126（Orcaマルチエージェント）**: Orca上の全エージェントに同一ツールセットを導入し、ツールの一貫性を確保
- **X-0001（Claude Code費用削減）**: 高速ツールで検索ターンを削減→トークン消費削減