# 今すぐ始める3ステップ

## Step 1: Git履歴からバグ修正を抽出する

`git log --grep="fix"` などでバグ修正コミットを収集する。最低20件集まったら次のステップへ。

## Step 2: Claude Codeの/eval-builderを使う

Claude Codeの `/eval-builder` でテストセットを構築し、現在のコードレビュー能力を測定する（Recall・Noise・SNR）。

## Step 3: REVIEW.mdにルールを追加して再評価

見逃したバグのパターンを分析し、REVIEW.mdにチェックルールを追加する。追加後は必ず再評価し、RecallとNoiseの変化を確認する。

---

**まとめ：** 過去のバグを教材にした自己改善サイクルで、AIコードレビューのRecallを27%から52%に向上させた事例もある。重要なのはRecallだけでなくSNR（Signal-to-Noise Ratio）のバランスを意識すること。週1回の改善サイクルを回す習慣が、長期的なコード品質向上につながる。
