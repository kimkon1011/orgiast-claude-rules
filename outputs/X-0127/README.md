# X-0127 出力ディレクトリ解説

AIニュース提案 X-0127「Apple流体UI思想をAIコーディングで実装 — @apple-design/css 導入とスプリングアニメーション5例」の提案書。2026-12-20 自動セッションで作成。

## 提案の核

AppleのWWDCで提唱される流体インターフェイス原則（100ms以内のタップ応答・慣性減速・中断可能アニメーション・弾性スクロール）を、GitHubスター66,800以上・インストール382,000回以上の `@apple-design/css` ライブラリでWebに実装する方法を5つのサンプルコードと共に提示する。

## 5つの実装サンプル

| # | サンプル | Apple流体要素 | オージャスト適用先 |
|---|---------|--------------|------------------|
| 1 | 時間操作・日没ダイヤル | スプリング減速・速度ハンドオフ | 予算選択UI・時間設定 |
| 2 | 呼吸ダイヤル | 自然なイーズ・中断可能性 | 待機中アニメーション・ブランド表現 |
| 3 | 搭乗券切替 | spring=0.5バウンス・割り込み可能 | 実績カード・チケットUI |
| 4 | 弾性スクロールカード一覧 | 弾性スクロール・慣性減速 | ギャラリー・スケジュール一覧 |
| 5 | スプリング通知バナー | スプリング出現・割り込み可能 | 操作完了通知・プッシュ代替 |

## 成果物

| ファイル | 内容 |
|---------|------|
| `docs/ai-news-x0127-apple-fluid-ui-implementation.md` | 提案全文（背景・5サンプル・導入手順・オージャスト適用計画） |
| `pr-body.md` | PR説明文 |

## 期待効果

| 指標 | 改善率 |
|------|-------|
| タップ→フィードバック応答時間 | 50〜80%改善（現状200〜500ms → 目標100ms未満） |
| 導入コスト | 1時間（CDN + クラス追加のみ） |
| メンテナンスコスト | 極小（ライブラリアップデートのみ） |

## 関連

- WWDC 2018 "Designing Fluid Interfaces": https://developer.apple.com/videos/play/wwdc2018/803/
- WWDC 2023 "Motion design": https://developer.apple.com/videos/play/wwdc2023/10158/
- @apple-design/css: https://github.com/emilkowalski/skills
- Apple HIG Motion: https://developer.apple.com/design/human-interface-guidelines/motion