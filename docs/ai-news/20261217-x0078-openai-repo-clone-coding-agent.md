# X-0078: OpenAI公式リポクローンでコーディングエージェント活用

## 概要
OpenAIが公開する公式リポジトリ群をクローンし、Codex（ターミナルコーディングエージェント）を中心に、GitHub Actions／マルチエージェント（openai-agents-python/js）／SDK（openai-python/node）／cookbook／realtime-agents／chatkit／apps-sdk-examplesまでを一括取得する。この投稿をCodexに送り、サイト作業やバグ修正に再利用する。

## クローン対象リポジトリ

| # | リポジトリ | 用途 |
|---|-----------|------|
| 0 | codex（ターミナルコーディングエージェント） | CLI経由のコード生成・編集 |
| 1 | codex-action（GitHub Actions） | CI/CDパイプライン統合 |
| 2 | openai-agents-python | Pythonマルチエージェント |
| 3 | openai-agents-js（Node.js SDK） | JavaScriptマルチエージェント |
| 4 | openai-python | Python SDK基本 |
| 5 | openai-node | Node.js SDK基本 |
| 6 | cookbook | サンプルコード集 |
| 7 | realtime-agents | リアルタイム音声エージェント |
| 8 | chatkit | UIコンポーネントキット |
| 9 | apps-sdk-examples | SDK応用例 |

## ワークフロー
1. 上記10リポジトリをクローン
2. Codexの指示文テンプレートを作成
3. 各リポジトリのREADMEから利用可能なエージェント・APIエンドポイントを抽出
4. サイト作業・バグ修正のタスクをエージェントに委譲する再現可能なワークフローを構築

## オージャスト適用
- ブース紹介ページのコーディングにCodexとopenai-agents-pythonを組み合わせて使用
- UI自動化にchatkitのコンポーネントを流用
- イベント事例サイトの生成を再現可能なワークフローで自動化
- GitHub Actions（codex-action）でデプロイ・テストを自動化

## 効果
- 10の公式リポジトリを活用したコード生成パイプラインの構築
- マルチエージェントによるブースページ・イベント事例サイトの効率的な生成
- クローン元の更新に追従可能な再現可能ワークフロー
- サイト作業の属人化防止と再現性の確保