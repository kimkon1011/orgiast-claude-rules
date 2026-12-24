# X-0104: オープンソースAIサイト構築リポジトリ

## 概要
5つのオープンソースAIサイト構築ツールを組み合わせ、株式会社オージャストの展示会ブース制作サイトやイベントページのUIをAIコーディングする再現可能な自動化ワークフロー。

## 調査対象ツール

### 1. Open Lovable ⭐29,072
- 既存WebサイトのURLを指定してReactアプリを生成
- 展示会実績ページをReactコンポーネント化しAI編集基盤とする
- URL: https://github.com/nicoverbruggen/open-lovable

### 2. Onlook ⭐28,301
- ライブキャンバス上で実アプリをClaude Code/Codexで直接編集
- ReactアプリのUIを視覚調整
- URL: https://github.com/onlook-dev/onlook

### 3. Dyad ⭐22,594
- ローカルMac/Windowsビルダー。自前APIキーで動作
- 既存のClaude APIキーでブース提案LPを高速プロトタイプ
- URL: https://github.com/dyad-ai/dyad

### 4. Bolt diy ⭐20,214
- 22以上のモデルプロバイダを切替可能
- 日常微修正はGemini、複雑レイアウトはClaudeと使い分け
- URL: https://github.com/stackblitz-labs/bolt.diy

### 5. Claudable ⭐4,061 (legacy/v3)
- Claude Code/Codex CLI上にLovable級ビルダーを構築
- 最もClaude Codeとの親和性が高く既存パイプラインに統合しやすい
- URL: https://github.com/nicoverbruggen/claudable

## ワークフロー設計

### 全体アーキテクチャ
```
既存サイト → Open Lovable → Reactアプリ生成 → Onlook/Dyad/Bolt.diy → UI編集
                                                                          ↓
                                                            Claudable + Claude Code
                                                                          ↓
                                                            Vercel/GitHub Pages
```

### ユースケース1: 展示会ブース制作サイトのReact化
1. Open Lovable で既存ページをReact変換
2. Onlook でキャンバスUI確認・調整
3. Claude Code + Claudable でコンポーネント分割
4. Vercel に自動デプロイ

### ユースケース2: イベントページ高速プロトタイプ
1. Dyad を自前Claude APIキーで起動
2. ブース紹介LPをAI生成
3. Bolt.diy でモデル切替（Gemini）で低コスト調整
4. Claude Code でコードレビュー・テスト実行

### ユースケース3: セル式口パク動画ページ統合（X-0109連携）
1. X-0109生成動画をHTML埋め込み
2. OSSツールでページ全体をAI構築
3. 全自動デプロイ

## 推奨導入順序
| Phase | ツール | 作業 | 目安工数 |
|-------|--------|------|---------|
| 1 | Open Lovable | 既存1ページReact変換 | 数時間 |
| 2 | Dyad | 新規LP生成・API運用 | 半日 |
| 3 | Bolt.diy | モデル切替試行・コスト最適化 | 半日 |
| 4 | Claudable | 全自動化パイプライン構築 | 1日 |
| 5 | Onlook | ビジュアル編集ワークフロー | 1日 |

## 注意点
- いずれもNode.js環境必須（Windows Node.js可）
- 生成コードは `node --test` 検証後にデプロイ
- 本番反映は kim 承認必須（社外公開）
- 初回セットアップは各READMEの依存関係インストール要

## 設計書
- [ツール調査詳細](work-20261217-x0104/01-tool-survey.md) — 5ツールの詳細比較
- [ワークフロー設計詳細](work-20261217-x0104/02-workflow-design.md) — 3ユースケース・Phase別導入計画