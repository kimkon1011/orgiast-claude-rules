## 内容

AIニュース提案 [X-0111]: Infron vs OpenRouter ルーティングキャッシュコスト比較 — Kimi K3 による実測A/Bテスト

Infron が OpenRouter（Fireworks ルーティング）に対して 2.4〜2.6倍安く、TTFT も 13〜40% 高速であることを 200ペア×4モードの厳密な A/B テストで実測。特に medium コンテキスト（~8K tokens）のキャッシュヒット率が Infron 99.43% vs OpenRouter 68.61% と大きく差をつけた点を報告。Throughput First モードのみ OpenRouter が優位。

## 既存ナレッジとの差別化

- X-0056 (Praxis routing+cache, 40-70%削減) → ルーター導入実績。X-0111 は別ルーター（Infron）の定量比較データ
- X-0103 (LiteLLM Auto Router × プロンプトキャッシュ) → ルーター導入がキャッシュを壊さない理論的裏付け。X-0111 は具体的なルーター間の実測競争
- X-0066 (prompt cache agent loop) → 単一モデルのループ。X-0111 はルーター単位の比較

## 検証

- 出典: Infron AI Prompt Cache Bench (2026-07-28) — 4種のルーティングモード × 4グループ × 50ラウンド = 200ペア/モード
- Infron のキャッシュヒット率 87〜91% に対し OpenRouter は 81〜87%
- medium コンテキストでは Infron 99.43% vs OpenRouter 68.61%（+30.82pp）
- コスト比率は全モードで 0.39〜0.46倍
