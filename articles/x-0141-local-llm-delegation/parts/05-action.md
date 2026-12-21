# アクション：今すぐできること

## ステップ1：DeepSeek V4.1 flashのセットアップ確認

spark1サーバーでDeepSeek V4.1 flashがポート8888で稼働していることを確認する。

```bash
curl -s http://spark1:8888/v1/models | jq '.data[].id'
```

## ステップ2：委任プロンプトの導入

Claude Codeのセッション開始時に、以下の委任プロンプトをシステムプロンプトまたは最初の指示として設定する。

```
Use DeepSeek V4.1 flash model running locally on spark1 port 8888.
You may delegate suitable subtasks to it as a worker.
Delegation rules:
- Use the local model for routine coding, summarization, classification,
  brainstorming, data processing, and independent review.
- Retain responsibility for planning, critical reasoning, decision-making,
  and final output quality.
- Independently verify worker outputs before accepting them.
```

## ステップ3：委任ルールの初期調整

最初の1週間は以下のKPIを記録する：

- API使用量の変化（クラウドAPI呼び出し回数）
- コスト変化（日次API課金）
- 成果品質（監督による修正率）
- レート制限発生頻度

## ステップ4：委任範囲の拡大

初期調整で以下の基準を満たしたタスクから委任範囲を拡大する：

- 修正率10%未満のタスク → 自動委任（監督検証は継続）
- 修正率5%未満かつ3週間安定 → 自動委任＋スポット検証
- 修正率が改善しないタスク → 委任リストから除外

## 長期的なロードマップ

| フェーズ | 期間 | 目標 |
|---------|------|------|
| Phase 0 | 週1 | セットアップ・基本委任の動作確認 |
| Phase 1 | 週2〜3 | ルーティンコーディング委任の運用開始 |
| Phase 2 | 週4〜6 | 要約・分類・データ処理への委任拡大 |
| Phase 3 | 週7〜12 | 委任範囲の最適化・品質ゲートの自動化 |