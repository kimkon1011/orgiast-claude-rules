# AIニュース提案 [X-0107]: コードネイティブ再現可能自動化 — ワークフローを1文で記述すると実コードとして書きバージョン管理

**ワークフローを1文の自然言語で記述すると、実コード（TypeScript）として書き出され、GitHubでバージョン管理され、失敗したステップだけが自動リトライされる「コードネイティブ再現可能自動化」パターン。Zite（https://www.zite.com）のアプローチを参考に、既存のツール群（self-verify-workflow・codex-do・batch-run）と組み合わせて実現する。**

観測日: 2026-12-17
出典: Zite Automations — https://www.zite.com/automations, https://www.zite.com/help/platform/automations/create-an-automation

---

## 1. 課題: 自動化ワークフローの再現性と保守性

現在の自動化ワークフローには以下の課題がある：

| 問題 | 症状 | 実害 |
|------|------|------|
| ワークフロー定義がドキュメントとコードで分離 | 手順書と実装が乖離し、どちらが正しいか判断できない | デバッグや修正に二重の手間 |
| 部分リトライが困難 | 1ステップが失敗すると全体を最初からやり直し | 長時間ワークフローで無駄なAPI消費と時間ロス |
| ワークフローの再利用が困難 | 似た処理でも毎回コードを書き直す | 車輪の再発明が頻発 |
| 可視性の欠如 | ワークフローが「何をしているか」がコードから読み取りにくい | 障害時の原因特定が遅れる |

Zite（https://www.zite.com）はこの課題に対して「1文の自然語言語 → 完全なTypeScriptコード」というアプローチで解決している。本提案はこのアプローチを、既存のツール（self-verify-workflow, codex-do, batch-run）で再現可能な形で実装する。

## 2. 解決策: コードネイティブワークフローの3層アーキテクチャ

### レイヤー構成

```
第1層: ワークフロー記述層 — 1文の自然語言語。例：「毎週月曜9時にプロジェクトオーナーに未完了タスクをメール」
第2層: コード生成層 — 自然語言語からワークフロー構造（フェーズ・ステップ・リトライ・ロールバック）を生成
第3層: 実行層 — 生成されたコードをself-verify-workflow等の既存エンジンで実行。ステップ単位のリトライ
```

### 2.1 ワークフロー記述の文法

1文で以下の要素を含める：

```
[トリガー] [条件] [アクション] [出力] [エラー処理]
```

例：
- 「展示会ブースの図面がアップロードされたら、自動で部材リストを生成し、在庫と照合して、不足があれば発注依頼をSlackに送信する」
- 「毎週金曜17時に、今週完了したブース案件の進捗を集計し、クライアント別レポートをGoogle Driveに保存する」

### 2.2 コード生成の流れ

1. 自然語言語の解析（LLM or ルールベース） → ワークフロー構造の抽出
2. 各ステップのコード生成（TypeScript）
3. 依存関係の自動解決
4. チェックポイントとリトライ設定の自動挿入

### 2.3 ステップ単位のリトライ

既存の `self-verify-workflow.mjs` の `maxRetries` 機構を流用。各ステップに以下を設定：

```
- maxRetries: 3（デフォルト。ステップ単位で上書き可能）
- retryDelay: 指数バックオフ（1秒→2秒→4秒）
- checkpoint: 完了したステップは再実行しない
- timeout: ステップごとのタイムアウト（デフォルト30秒）
```

### 2.4 バージョン管理との統合

生成されたワークフローコードは `.github/workflows/` または `tools/workflows/` に保存し、GitHubで管理：

```
tools/workflows/
├── booth-material-list.workflow.mjs    # ブース部材リスト生成
├── weekly-progress-report.workflow.mjs # 週次進捗レポート
└── event-site-deploy.workflow.mjs      # イベントサイトデプロイ
```

各ワークフローファイルは自己完結しており、単体テスト可能。

## 3. 実装: `tools/workflow-from-description.mjs`

本提案の中核ツールとして `workflow-from-description.mjs` を実装する。

### 使い方

```sh
# 1文からワークフローを生成
node tools/workflow-from-description.mjs "展示会ブースの図面が更新されたら、部材リストを再生成し、在庫と照合して不足品をSlackに通知する"

# ファイルから記述を読み込んで生成
node tools/workflow-from-description.mjs --file workflow-desc.txt

# 生成されたワークフローを実行
node tools/workflow-from-description.mjs "..." --run

# JSON出力
node tools/workflow-from-description.mjs "..." --json
```

### 出力例

```json
{
  "id": "booth-material-check",
  "description": "展示会ブースの図面が更新されたら、部材リストを再生成し、在庫と照合して不足品をSlackに通知する",
  "trigger": {
    "type": "event",
    "source": "drive",
    "condition": "booth-drawing-updated"
  },
  "steps": [
    {
      "id": "generate-material-list",
      "description": "図面から部材リストを生成",
      "maxRetries": 3,
      "timeout": 120
    },
    {
      "id": "check-inventory",
      "description": "在庫と照合",
      "maxRetries": 2,
      "dependsOn": ["generate-material-list"]
    },
    {
      "id": "notify-slack",
      "description": "不足品をSlackに通知",
      "maxRetries": 1,
      "dependsOn": ["check-inventory"]
    }
  ]
}
```

## 4. 既存ナレッジとの差別化

| 観点 | X-0061（自己検証ワークフロー） | X-0077（AIサイト構築ワークフロー） | X-0107（本提案） |
|------|-------------------------------|-----------------------------------|-----------------|
| 焦点 | パイプラインの自己検証 | サイト構築の自動化 | 1文→コードの自動化 |
| 入出力 | コード内でフェーズ定義 | プロジェクト生成 | 自然語言語→ワークフローコード |
| リトライ | フェーズ単位のリトライ | なし | ステップ単位のリトライ＋チェックポイント |
| バージョン管理 | コードとして管理 | コードとして管理 | **ワークフロー定義もコードとして管理** |

- **X-0060（Claude 5レイヤー再現ワークフロー）** → モデル再現。X-0107 はビジネスロジックのワークフロー自動化
- **X-0131（7ステップワークフロー）** → 目標→計画のプロンプト生成。X-0107 は実行可能コードの生成とバージョン管理
- **X-0086（90分区切り委譲）** → 時間制約付き委譲。X-0107 はワークフロー定義のコード化が焦点

## 5. オージャストへの適用

### フェーズ1: ブース制作進行管理ワークフロー（即日）

以下のワークフローを1文で記述し、コードとして生成・実行：

```sh
# ブース制作の進捗管理
node tools/workflow-from-description.mjs \
  "毎週月曜9時に、進行中の全ブース案件の進捗を部材発注状況・図面承認状態・搬入スケジュールの3軸で集計し、遅延案件があれば担当者にSlack通知する" \
  --run
```

### フェーズ2: イベントサイト更新ワークフロー（1週間）

```sh
# イベントサイトの自動更新
node tools/workflow-from-description.mjs \
  "展示会の新規出展が決定したら、案件フォルダを作成し、テンプレートからイベントサイトを生成し、関係者に通知する" \
  --run
```

### フェーズ3: カスタムワークフローのGitHub管理

生成されたワークフローを `tools/workflows/` に保存し、PRレビュー＋マージで変更管理。ワークフローの変更履歴がGitログとして残る。

## 6. 制約と注意点

- **生成されるコードは常に人間がレビュー可能**：自動生成されたワークフローコードはGit管理され、PRレビューを経て本番反映
- **LLMの判断が必要なステップは明示的に分離**：Ziteの設計判断と同様、自動化できるステップ（データ変換・集計・通知）と人間の判断が必要なステップ（承認・判断・確認）を明確に分ける
- **外部APIの認証情報は安全に管理**：Zite同様、環境変数またはSecret Manager経由で認証情報を渡す。コード内にハードコードしない
- **既存Claude APIは新規導入しない**：本提案は既存ツール（self-verify-workflow, codex-do）の再構成＋ラッパーで実現。新たなClaude APIは導入しない

## 参考

- Zite Automations: https://www.zite.com/automations
- Zite App Generator: https://www.zite.com/blog/app-generator
- X-0061 self-verify-workflow.mjs（既存のワークフローエンジン）
- X-0131 7step-workflow.mjs（目標→計画のプロンプト生成）
- X-0086 90分委譲パターン（時間制約付きタスク実行）
