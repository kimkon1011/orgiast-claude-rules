---
name: plan-implement-test-review-commit
description: PITRC ループ（Plan→Implement→Test→Review→Commit）。精密プロンプト・ルーブリック・定型フェーズでAIエージェントの開発品質を検証可能にする。トリガー語：「PITRC」「plan implement test review commit」「pitrcループ」
---

# plan-implement-test-review-commit スキル

## 概要
5フェーズ（Plan→Implement→Test→Review→Commit）の定型サイクルを機械的に回す。
各フェーズの終わりにルーブリックで評価し、ゲートを満たさなければ前フェーズに戻る。

## 使用手順

1. **PITRC プロンプト生成**
   ```
   node tools/x0088-plan-implement-test-review-commit.mjs --task "<タスク>" --goals "ゴール1;ゴール2" --constraints "制約1;制約2" --rubric
   ```
   出力されたプロンプトをAIエージェントへ渡す。

2. **ルーブリックだけ出力**
   ```
   node tools/x0088-plan-implement-test-review-commit.mjs --rubric
   ```
   スコアカード（評価基準表）を出力。PRのレビューセクションに添付する。

3. **JSON 形式で出力（プログラム連携用）**
   ```
   node tools/x0088-plan-implement-test-review-commit.mjs --task "X" --goals "G1" --json
   ```

## フェーズゲート条件

| フェーズ | 最低スコア | 次のフェーズ |
|---------|-----------|-------------|
| Plan | 全項目3以上 | → Implement |
| Implement | 全項目3以上、Plan追従は4以上 | → Test |
| Test | 全項目3以上、既存テストは5 | → Review |
| Review | 全項目3以上 | → Commit |
| Commit | 全項目3以上 | → マージ可能 |

## 本番前エビデンスチェック（必須）

- [ ] 実ページを開いて表示確認した（スクリーンショット添付）
- [ ] リンクが全て有効
- [ ] 画像が正しく表示される
- [ ] モバイル表示が崩れない
- [ ] クライアント名・日時・金額に誤りがない
- [ ] 機密情報が含まれていない
