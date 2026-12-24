# AIニュース提案 [X-0126]: Orca複数エージェント始め方

観測日: 2026-12-14
出典:
- https://orca.dev/docs/
- https://orca.dev/docs/cli/orchestration
- https://orca.dev/docs/cli/skills
- https://orca.dev/docs/agents/claude-code
- https://github.com/stablyai/orca

---

## 1. 概要

**Orca (by Stably AI)** は、複数のAIコーディングエージェントを並列実行するためのオープンソースのデスクトップIDE。Claude Code、Codex、Gemini CLI、Cursor CLI など、自分で契約したCLIエージェントを横断して使い分ける。各エージェントは隔離されたgit worktree上で動作する。

オージャストでは以下の3用途にOrcaの複数エージェント機能を活用する:
1. **ブースデザイン自動化**: デザイン指示→レイアウト生成→見積もり→施工リサーチを別々のエージェントに分担
2. **サイト改善チェック**: SEO監査→UI改善→コンテンツ強化を並列実行
3. **展示会用クロスチェック**: 顧客要望に複数エージェントが検証→品質を高める

---

## 2. インストール

### 2.1 Orca本体

| OS | インストール方法 |
|----|-----------------|
| macOS | `brew install --cask stablyai/orca/orca` |
| Windows (x64) | 公式サイト https://orca.dev から .exe をダウンロード |
| Linux | AppImage / `orca-ide` (CLI名。GNOME Orcaとの重複回避) |

インストール後、Orcaを起動してアカウントを作成またはサインインする。

### 2.2 CLIエージェント（事前準備）

Orcaはエージェントのサブスクリプションを自分で用意するBYOモデル。各エージェントのプロジェクトディレクトリで認証を済ませておく。

| エージェント | インストール |
|-------------|-------------|
| Claude Code | `winget install Anthropic.ClaudeCode` または `npm install -g @anthropic-ai/claude-code` |
| Codex | `winget install Codex` または `pip install codex` |
| Gemini CLI | `npm install -g @google-gemini/cli` |
| OpenCode | `npm install -g open-code-cli` |

### 2.3 エージェントの追加（Orca内）

1. Orcaを起動
2. サイドバーの「Agents」→「+」
3. 検出されたCLIエージェントを選択
4. 初回起動時に認証を案内されるので画面に従う

### 2.4 リポジトリの追加

1. Orcaのサイドバー「Repositories」→「Add repo」
2. 対象のgitリポジトリを選択
3. 以後、各エージェントがこのリポジトリの独立したworktreeで作業する

---

## 3. 権限の決め方（Permission Mode）

### 3.1 パーミッションモードの選択

Orcaは以下のパーミッションモードを持つ。設定はグローバル（Settings → Permissions）で行う。

| モード | 動作 | 自動化向き |
|--------|------|-----------|
| **Auto** | 読み取り操作は自動許可、書き込みは判断する | △（一部自動化） |
| **Manual** | すべての操作で許可を求める | ×（無人不可） |
| **Full Autonomy** | 制限なく実行する。worktree自体がサンドボックス | ✅（無人可） |
| **Bypass Permissions** | 全許可。信頼できる環境向け | ✅（無人可） |

### 3.2 無人エージェントの権限設定

無人動作には **Full Autonomy** または **Bypass Permissions** が必要。ただし注意点:

- **権限はグローバル設定**: 現状、ディスパッチ単位でパーミッションモードを指定するCLIオプションは未実装（GitHub Issue #12360）
- **Worktree隔離モデル**: Orcaの設計思想ではworktree自体がサンドボックスなので、同一リポジトリ内とはいえ別worktreeは別ディレクトリ扱い。しかしOS上のファイル操作（git push, 外部API呼出など）は制限されない
- **Coordinatorによる承認**: 実験的機能として、Coordinatorがworkerの権限プロンプトを承認（approve）または拒否（deny）できる。Settings → Experimental → Orchestrationを有効化

### 3.3 オージャスト推奨設定

```yaml
# Settings → Permissions
デフォルトモード: Full Autonomy
理由: 無人ジョブを止めずに進めるため
補足: 社外送信・支払い・削除は許可リストから外せないので、
各エージェントの指示文に「送信しない・支払わない・削除しない」を入れる
```

#### 各エージェントの制約指示（プロンプトに含める）

```
## 禁止事項
- 社外へのメール・Discord送信をしない
- 支払い・課金操作をしない
- ファイルの削除をしない（worktree内の生成ファイルは除く）
- 外部APIに機密情報を送らない
- git pushはPR作成時のみ
```

---

## 4. AIに別のAIを呼ばせる方法（Multi-Agent Orchestration）

### 4.1 用途に応じた3パターン

Orcaのマルチエージェントには3つの使い方がある:

| パターン | 説明 | 向き |
|---------|------|------|
| **A. 並列ワークツリー** | 同じタスクを複数エージェントに同時に解かせ、最良の結果を採用 | 実験・探索 |
| **B. パイプライン** | エージェントAの出力をBに渡し→Cが検証→DがPR | 定型ワークフロー |
| **C. ディスパッチ** | CoordinatorがタスクDAGを管理し、依存関係順にエージェントを起動 | 複雑な相互依存 |

### 4.2 パターンA: 並列ワークツリー（冒険の始め方）

最も簡単なOrca体験。同じリポジトリで3つのworktreeを作り、各エージェントに同時に同じ指示を出す。

```bash
# 3つのworktreeを作成
orca worktree create --name booth-design-v1 --agent claude
orca worktree create --name booth-design-v2 --agent codex
orca worktree create --name booth-design-v3 --agent gemini

# 各worktreeで「3x3mのブースレイアウトを提案して」を実行
orca worktree goto --name booth-design-v1
claude -p "3x3m展示ブースのレイアウト案をDESIGN.mdに書いて"

# 結果を比較 → 最良を採用
# 不要worktreeを解体
orca worktree close --name booth-design-v2
```

### 4.3 パターンB: パイプライン（Orchestration Skill）

「デザイン→見積もり→施工リサーチ→レビュー」の流れを直列につなぐ。

**前提**: Settings → Experimental → Orchestration を有効化

```bash
# Step 1: Skillsインストール
orca skills install --skill orchestration

# Step 2: Run作成
orca orchestration run-create \
  --objective "ブース見積もりワークフロー"

# Step 3: タスク作成（依存関係指定）
# Task A: デザイン生成（依存なし → 最優先実行）
orca orchestration task-create \
  --spec "3x3mブースのレイアウトをDESIGN.mdに生成" \
  --run <runId>

# Task B: 見積もり計算（Task Aに依存）
orca orchestration task-create \
  --spec "DESIGN.mdの仕様から部材見積もりを算定" \
  --run <runId> \
  --deps '["<taskA_id>"]'

# Task C: 施工リサーチ（Task Aに依存、Bとは並列）
orca orchestration task-create \
  --spec "DESIGN.mdの仕様に合う施工会社をリサーチ" \
  --run <runId> \
  --deps '["<taskA_id>"]'

# Task D: レビュー＆PR作成（BとC両方に依存）
orca orchestration task-create \
  --spec "見積もりと施工リサーチを統合してbooth-design PR" \
  --run <runId> \
  --deps '["<taskB_id>", "<taskC_id>"]'

# Step 4: Worker起動（各タスクにエージェントを割当）
orca orchestration worker-start --task <taskA_id> --agent claude
orca orchestration worker-start --task <taskB_id> --agent codex
orca orchestration worker-start --task <taskC_id> --agent gemini
orca orchestration worker-start --task <taskD_id> --agent claude
```

### 4.4 パターンC: 全部入り（Coordinator Loop）

最も柔軟な方法。Coordinatorエージェントが自分でタスクを分解・起動・集約する。

```bash
# Coordinatorを起動（Claude Codeが指揮）
orca worktree create --name coordinator --agent claude
claude -p "
あなたはブースデザインのCoordinatorです。以下のワークフローを実行してください。

## 使用可能なエージェント
- Claude Code (claude): デザイン・検証・レビュー担当
- Codex (codex): 見積もり計算・ファイル生成担当
- Gemini (gemini): 施工リサーチ・画像解析担当
- Grok (grok): 競合分析・トレンドリサーチ担当

## ワークフロー
1. ブース要件を分析（あなた）
2. Claude Codeにデザイン指示を委任 → デザイン生成を待つ
3. Codexに見積もりを委任 → 結果を待つ
4. Geminiに施工リサーチを委任 → 結果を待つ
5. Grokに競合分析を委任 → 結果を待つ
6. 全結果を統合して最終レポートを生成
7. 品質レビューを実行

## 制約
- 各エージェントは別worktreeで隔離実行
- 結果はworktree間で共有フォルダを介して受け渡し
- 最終成果物はPRとして提出
"
```

Orcaの `orca orchestration worker-start` で起動したworkerは、完了時に `worker_done` メッセージをCoordinatorのinboxに送る。Coordinatorは `orca orchestration check --run <runId>` で進捗を確認できる。

### 4.5 Task間の依存関係（DAG）

| パターン | コマンド例 | 用途 |
|---------|-----------|------|
| 直列 (A→B→C) | `--deps '["<A>"]'` → `--deps '["<B>"]'` | レビュー・承認フロー |
| 並列 (A, B→C) | AとBは依存なし、Cは`--deps '["<A>","<B>"]'` | デザイン＋見積もりの並列→統合 |
| 単独 (A) | 依存なし | 独立タスク |

---

## 5. 困ったときの確認順（Troubleshooting）

Orcaでよく起きる問題と確認手順:

### 5.1 Workerが止まる（needs-input状態）

**症状**: `orca orchestration check` で `status: needs-input`
**原因と対処順**:
1. **権限プロンプト**: エージェントがファイル書き込みやgit操作で許可を求めている
   → 設定をFull Autonomy/Bypass Permissionsに変更
2. **決断ゲート**: ワークフロー内でCoordinatorの判断が必要
   → `orca orchestration decision-approve --run <runId>` で承認
3. **認証切れ**: エージェントのOAuthトークンが期限切れ
   → 該当エージェントをOrca内で再起動し、画面の認証案内に従う

### 5.2 Workerが即座に終了する（failed）

**症状**: `status: failed` 
**原因と対処順**:
1. エラーログ確認: `orca orchestration logs --run <runId>`
2. **タスク内容の問題**: 指示文が複雑すぎる／曖昧 → タスクを分割
3. **環境不足**: エージェントが必要なツール（node, python等）が入っていない
   → 各エージェントの実行環境を確認
4. **API制限**: エージェントの利用制限に達した
   → 別のエージェントに切り替え、または制限解除を待つ

### 5.3 Worktreeの競合

**症状**: `git merge conflict` や同じファイルの上書き
**原因と対処順**:
1. **Worktreeの独立性確認**: 各worktreeが別のgit branchで作業しているか確認
   ```bash
   orca worktree list  # 各worktreeのbranchを確認
   ```
2. **ファイル衝突**: 両方のworktreeが同じファイルを編集しようとした
   → タスク分割時にファイル割当てを明示（「design/配下のみ」「estimates/配下のみ」）
3. **依存ファイルの共有**: 一方が生成したファイルをもう一方が読む場合
   → 共有フォルダ（例: `shared/`）をルールで決め、worktree間で同期

### 5.4 パーミッションモードが効かない

**症状**: Full Autonomyでも権限確認画面が出る
**原因と対処順**:
1. **実験的機能の確認**: Settings → Experimental → Orchestration が有効か確認
2. **グローバル設定の確認**: Permissionsのデフォルトモードが意図通りか確認
3. **古いOrca**: `orca --version` で最新版かを確認、v1.4.259以上が推奨
4. **Issue確認**: https://github.com/stablyai/orca/issues で既知バグを確認

### 5.5 エージェントが見つからない

**症状**: `Agent "claude" not found`
**原因と対処順**:
1. OrcaのAgentsリストで該当エージェントが追加されているか確認
2. CLIエージェントがシステムにインストール済みか確認: `which claude`
3. 追加後はOrcaを再起動
4. それでも見つからない場合は `orca agent add --path <cli-path>` で直接指定

---

## 6. オージャストでの適用例

### 6.1 ブースデザイン自動化（Booth Design Pipeline）

展示会ブースの企画〜見積もりまでを3つのエージェントで分担:

```mermaid
flowchart LR
    A[Claude: デザイン生成] --> B[Codex: 見積もり計算]
    A --> C[Gemini: 施工リサーチ]
    B --> D[Claude: 統合＋PR]
    C --> D
```

**手順**:

```bash
# 1. 専用worktreeでブース情報を収集
orca worktree create --name booth-research --agent claude
claude -p "展示会名とサイズを入力、ブース概要をBOOTH.mdに書いて"

# 2. デザイン生成（Claude Code → design/配下に出力）
orca worktree create --name booth-design --agent claude
claude -p "
展示会: 製造業向けDX展示会
ブース: 3x3m（間口3m×奥行3m）
オプション: モニター2台、商談スペース1脚
→ レイアウト案と装飾案をdesign/booth-design.mdに書く
"

# 3. 見積もり（Codex → estimates/配下に出力）
orca worktree create --name booth-estimate --agent codex
# 上記のdesignを共有フォルダから読み込み、部材費と施工費を計算

# 4. 施工リサーチ（Gemini → research/配下に出力）
orca worktree create --name booth-research-2 --agent gemini
# 上記のdesignに合う施工会社を検索

# 5. 統合・PR作成
# エージェントA→DまでをOrchestration SkillのDAGで管理
```

### 6.2 サイト改善チェック（Site Improvement Check）

週次のサイト品質チェックを3つのエージェントに並列実行させる:

| エリア | 担当エージェント | チェック内容 |
|--------|----------------|-------------|
| **SEO監査** | Codex | 重複タイトル・メタdesc長さ・alt不足・構造化データ欠落 |
| **UI品質** | Claude Code | モバイル表示・フォームUX・CTA配置・アニメーション過多 |
| **コンテンツ** | Gemini | AI検索からの引用精度・薄いページ・古い実績データ |

```bash
# Orca Orchestrationで週次チェックを自動実行（cron連携）
orca orchestration run-create --objective "週次サイト品質チェック"
orca orchestration task-create --spec "SEO監査を実行" --agent codex
orca orchestration task-create --spec "UI品質をチェック" --agent claude
orca orchestration task-create --spec "コンテンツを評価" --agent gemini

# 全結果を統合してレポート出力
orca orchestration task-create \
  --deps '["<seo>","<ui>","<content>"]' \
  --spec "3つのレポートを統合してP0/P1/P2の優先順位づけ" \
  --agent claude
```

### 6.3 展示会用クロスチェック（Booth Cross-Check）

顧客からブースデザインの要望があったとき、複数エージェントが異なる観点で検証:

```bash
# Coordinatorエージェントが顧客要望を入力
claude -p "
顧客要望: 4x3mブース、モダン・ミニマル、商談スペース優先
→ 以下の3エージェントに同じ要望を渡してデザイン案を出させる
Agent 1: Claude（バランス型） → 実現可能で美しい案
Agent 2: Codex（コスト優先） → 最小コストで最大効果の案
Agent 3: Gemini（最新トレンド） → 流行の演出効果を取り入れた案
→ 3案を比較表にしてDESIGN.mdに出力
"
```

---

## 7. 既存オージャスト資産との連携

| 資産 | Orca連携方法 |
|------|-------------|
| **CLAUDE.md絶対ルール** | 各worktreeの `.claude/` に共有シンボリックリンク。もしくは `orca repo add` ですでに含まれている |
| **MCPサーバー** | 各エージェントの `.claude/settings.json` でMCP設定を共有。ただし機密情報（API Key）はエージェント個別管理 |
| **codex-do.mjs** | Codex worker上で `node tools/codex-do.mjs` を実行。Codexエージェントが直接担当 |
| **定期監視（nightly等）** | OrcaのOrchestrationはまだcron連携が未成熟。既存のタスクスケジューラを維持し、結果の受け渡しだけOrca経由にする |

---

## 8. 始めるための最短パス（First Session）

所要: 15分

```bash
# Step 1: Orcaインストール
# Windows: https://orca.dev からダウンロード
# または winget install StablyAI.Orca （未確認）

# Step 2: リポジトリ追加
# Orca起動 → Repositories → Add repo
# → orgiast-claude-rules など作業対象のgitリポジトリを選択

# Step 3: 最初のworktree作成
orca worktree create --name first-agent --agent claude

# Step 4: タスク実行
orca worktree goto --name first-agent
claude -p "
ブースデザイン自動化のマルチエージェント設定を検討してください。
- 使用AI: Claude Code, Codex, Gemini
- リポジトリ: orgiast-claude-rules
- 目的: 展示会ブースのデザイン案生成→見積もり→施工リサーチを3エージェントで分担
→ docs/booth-multi-agent-plan.md に提案を出力
"

# Step 5: 結果確認
cat docs/booth-multi-agent-plan.md
```

---

## 9. 制限事項と注意点

1. **Orchestrationは実験的機能**: Settings → Experimental → Orchestration を有効化する必要がある。実稼働より検証目的で使う
2. **権限はグローバル設定のみ**: per-dispatchの権限設定は未実装（GitHub Issue #12360）。無人workerにはFull Autonomyが必要だが、すべてのエージェントがその設定になる
3. **BYOモデル**: 各エージェントのAPI契約は自分で用意する。Orcaはそれらを束ねるだけ
4. **Windows版**: 最新安定版リリースを確認。週次で更新されるが、macOS版が先行することがある
5. **Worktree隔離の限界**: 隔離はgit worktreeレベル。OSファイル操作やAPI呼出は制限されない
6. **Discord/メール送信**: Orcaのworktreeでは制限できない。各エージェントのプロンプト制約に依存する

---

## 10. 関連提案

- **X-0128（デザインリソースをエージェントに渡す）**: Orca上のClaude CodeにDESIGN.mdとUI-SPEC.mdを事前知識として渡す
- **X-0125（SEOプレイブック）**: 週次SEOチェックをOrcaの定期実行に乗せる
- **X-0120（複数専門AIボットでイベント制作を分担）**: Orca OrchestrationでタスクDAGを組む基盤に
- **X-0107（GSC × Claude Code SEO自動化）**: SEO監査workerのベースに
