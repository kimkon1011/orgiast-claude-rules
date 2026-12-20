# AIニュース提案 [X-0075]: Gemini を Claude の「サブエージェント」に —— 大規模開発でコストを実測

**Claude Code が指揮し、Gemini（Antigravity CLI `agy`）が実行するハイブリッド構成で、大規模実作業のコストを 27〜64% 削減（同品質）。Hand-off モードでは 0.58×（大規模 0.43×）・全件テスト通過。Google Cloud Japan 公式記事の実測データと Antigravity for Claude Code Plugin を分析する。**

観測日: 2026-12-10
出典: https://zenn.dev/google_cloud_jp/articles/63205d90345627
著者: Yuting Lin（Google Cloud Japan）
公開: 2026-06-25（2026-12-01 更新）
Plugin: https://github.com/yuting0624/antigravity-for-claude-code

---

## 1. 概要

Google Cloud Japan の Yuting Lin が、Claude Code Plugin「Antigravity for Claude Code」として実装した **Claude（指揮層）+ Gemini（実行層）のハイブリッド構成** を、複数の実測データで報告している。

**核となる発見**:
- 大規模ビルド（ADK マルチエージェント）で Claude コスト 27〜64% 削減、同一品質
- 実 PR リプレイ（Hand-off モード）で 0.58×（700行以上 0.43×）、全 16/16 テスト通過
- 効きどころは大規模作業。小規模単発（<100行）は 1.20× で Claude 直が有利
- 2026-12-01 の Antigravity 利用規約改定により個人 OAuth でもサブエージェント利用が公式許可

---

## 2. 背景と動機

### 2.1 AI コーディング支出の経営課題

記事の背景として、Uber が Claude Code を約 5,000 人のエンジニアに展開し採用率 84〜95% に達したものの、**2026年の AI コーディング予算をわずか 4 ヶ月で使い切った** 事例が引用されている。COO は「ユーザーに届く価値へ直線が引けないと、その投資は正当化しにくい」と述べている。Microsoft も社内 Claude Code ライセンスの多くを停止し自社 CLI へ移行。

**構造的問題**: トークン課金のツールは「便利なほど高くつく」。エージェントは毎ターン文脈を読み直す "context snowball" により後半ほど高コスト。Anthropic 自身の報告でもエージェントは約 4 倍、マルチエージェントは約 15 倍のコスト増がある。

### 2.2 技術的タイミング

2026年5月の Google I/O で Gemini CLI が Antigravity CLI（`agy`）に統合。`agy` は Agent Skills・Hooks・Subagents・Plugins を一級機能として備える。2026-12-01 の利用規約改定（第6条）で「未改変の `agy` を他ハーネスからツール・サブエージェントとして呼び出す利用」が公式許可された。

---

## 3. アーキテクチャ

### 3.1 2層構成

| 層 | モデル | 役割 |
|----|--------|------|
| **指揮層 (Claude Code)** | Claude Opus 5 | 要件・設計・難所(hard 20%)・検証・レビュー |
| **実行層 (`agy` / Gemini)** | Gemini 4 世代 | scaffold・定型実装・テスト生成・一次レビュー・Web/社内検索 |

### 3.2 Plugin 構成要素

- **11 スラッシュコマンド**: `delegate` / `handoff` / `review` / `research` / `media` / `cloud-run-debug` / `migrate` / `setup` / `status` / `result` / `cancel`
- **bin/ シム**: `agy-delegate` / `agy-handoff` / `agy-job` / `agy-media` / `agy-trace` / `agy-cost-compare` / `cloud-debug` / `measure-session` / `agy-doctor` / `agy-migrate`
- **委譲専用サブエージェント**: ツールを委譲ラッパーだけに制限（Write/Edit/Bash なし）。ファイル生成は Gemini 側で完結し Claude はトークン消費しない
- **フック**: SessionStart（コスト方針自動注入）、UserPromptSubmit（委譲ナッジ）、PreToolUse Bash ガード

### 3.3 Gemini 4 世代の 3 ティア構成

| ティア | モデル | 用途 |
|-------|--------|------|
| `flash`（既定） | Gemini 4 Hydrogen (High) | 大量作業・高速 |
| `flash-lo` / `lite` | Gemini 4 Hydrogen (Low) | 最安・低レイテンシ |
| `pro` | Gemini 4 Neon (High) | 難度の高い実装・推論・クロスモデルレビュー |

2 層フォールバック: モデル未提供時はエラー内 `Available models:` から自動リトライ、結果を 6 時間ローカルキャッシュ。

### 3.4 認証方式の選択肢（2026-12-01 改定反映）

| 認証方式 | 対象 | 備考 |
|---------|------|------|
| Consumer OAuth（個人） | 無料・AI Pro/Ultra | v0.32.2 で既定許可 |
| Google Cloud PayGo | 企業・チーム | Vertex AI 一元課金 |
| Gemini Enterprise Subscriptions | 企業 | プリペイド残高管理 |
| Vertex AI ADC | Google Cloud 環境 | `AGY_ADC_AUTH=true` |
| Gemini API キー | 軽量単発 | `gemini-api-cli` 推奨分離 |

企業向けオプトインガード: `AGY_BLOCK_CONSUMER_OAUTH=1` で個人 OAuth を同期 `exit 11` 遮断。

---

## 4. 実測データ

### 4.1 ADK マルチエージェントビルド（2026年6月）

**タスク**: Google ADK で SDLC アシスタントのマルチエージェント（要件定義→基本設計→詳細設計）を構築し、`adk eval` を通すまで。

| 指標 | Claude 単独@high | Claude 単独@max | **ハイブリッド** |
|------|-----------------|----------------|----------------|
| output tokens | 123,216 | 388,676 | **113,351** |
| cache_read | 10.19M | 20.45M | **5.65M** |
| turns | 126 | 154 | **87** |
| COST-WEIGHTED | 2.62M | 5.34M | **1.91M** |
| 実額（Claude側概算USD） | $13.1 | $26.7 | **$9.6** |
| `adk eval` | ✅3/3 | ✅3/3 | ✅3/3 |

**削減率**: @high比 −27%、@max比 −64%（同品質）

**ターン半減・cache_read 半減**の直接要因: 重い実装を Gemini 側に逃がしたため（Gemini 側コストは別計上のため実差はさらに大）。

### 4.2 実 PR リプレイ検証（2026年9月）

公開 Go リポジトリ（caddy / cli/cli / k6 / zoekt）のマージ済み実 PR **8件 × 各2回** を親コミットからリプレイ。

| 構成 | 単独 Opus 5 比コスト | テスト通過 | 備考 |
|------|-------------------|-----------|------|
| ファイル単位委譲（Claude が読んで仕様書き `agy` 実装） | **1.33〜1.68×** | 同等 | Claude の cache_read が膨らみ**逆効果** |
| **Hand-off モード**（Claude 一切読まず、テスト実行のみで判定） | **0.58×**（CI 0.39–0.96） | **16/16** | 大規模 ≥700行 **0.43×**、小規模 <100行 **1.20×** |

**重要**: Hand-off モードは「Claude が何も読まない」ことで効果を発揮する。「Claude が読んで仕様を書き、agy が実装」は逆効果（1.33〜1.68×）。

---

## 5. オージャストへの示唆

### 5.1 既存戦略との整合

- §1.18.4「他AIを使うのが既定」と直接整合。Claude 監督＋Gemini 実装の実測裏付けが得られた
- §2.8（API コスト最適化）のモデル階層化方針を、外部 CLI 委譲に拡張する根拠となる
- 018 の制約（GWS 403）には影響しない（ローカル CLI の話）

### 5.2 応用可能な設計パターン

| Plugin の仕組み | オージャストへの応用 |
|----------------|-------------------|
| 委譲専用サブエージェント（ツール制限） | codex-do の権限分離設計に応用可能 |
| SessionStart フックによるコスト方針注入 | 既存の hook 仕組みと統合可能 |
| 2 層フォールバック + ローカルキャッシュ | lane-doctor の lane 生存判定に応用 |
| `--read-only` / `--mode accept-edits` の権限分離 | 他 AI 委譲時の権限モデルの参考に |
| `prices.json` + `effective_from` 日付切替 | 自前のコスト計測基盤に応用可能 |

### 5.3 注意点

- **効く場面を選ぶ**: 大規模（700行以上）で効果大、小規模単発は Claude 直で十分
- **Hand-off モードが鍵**: 「Claude が読んでから委譲」は逆効果。委譲するなら丸ごと渡す
- **認証経路の選択**: オージャストの Google Workspace 環境では Google Cloud / Vertex AI 課金経路が推奨
- **Plugin 導入 vs 自作**: すでに自作 Skill を運用しているなら Plugin は不要。記事も「Plugin の価値は確実性・共有可能性・追加機能」としている

---

## 6. 関連ナレッジ

- X-0069: プロンプトキャッシュ×モデルルーティングベンチマーク
- X-0080: 再現ベンチマークでモデルルーティング最適化
- X-0103: LiteLLM Auto Router × プロンプトキャッシュ（37〜68%削減）
- X-0116: LiteLLM キャッシュウォーマーは無意味
- §1.18: 監督と実行レーン（他AI委譲の基本原則）
- §2.8: API コスト最適化（モデル階層化・キャッシュ・Batch）
- §1.18.4: 「他AIを使うのが既定、Claudeだけは理由が必要」

---

## 7. 出典

- 記事: https://zenn.dev/google_cloud_jp/articles/63205d90345627
- Plugin: https://github.com/yuting0624/antigravity-for-claude-code
- Antigravity 利用規約: https://antigravity.google/terms
- 公式 FAQ: https://antigravity.google/docs/faq
- PR #91（Hand-off ベンチマーク詳細）: https://github.com/yuting0624/antigravity-for-claude-code/pull/91
- gemini-api-cli: https://github.com/google-gemini/gemini-api-cli