---
name: feedback-opus-47-temperature-deprecated
description: claude-opus-4-7 では temperature パラメータが deprecated。リクエストから完全に除外する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f4748d69-fba3-4ec3-8b97-c9c513a5987f
---

# Opus 4.7 で temperature は deprecated

**ルール**: `claude-opus-4-7` を使う Anthropic API リクエストでは、`temperature` パラメータをペイロードに含めない。含めると 400 invalid_request_error: ``temperature` is deprecated for this model.` で失敗する。

**Why**: 2026-05-25 のブース制作アプリ疎通テストで判明:
```
Claude API エラー [400]: {"type":"error","error":{"type":"invalid_request_error","message":"`temperature` is deprecated for this model."},"request_id":"req_011CbNpv62eBnZ6HF7ez44Da"}
```
Anthropic は Opus 4.7 でサンプリング温度を内部最適化に固定したと推測。`max_tokens` や `top_p` 等は引き続き使える。

**How to apply**:
- 新規/既存問わず Claude API クライアントを書く時、Opus 4.7 ターゲットなら payload に `temperature` を含めない（型レベルで除外するのが理想）
- 既存コードを Opus 4.6 → 4.7 移行する時は `temperature` を削除する PR を切る
- Haiku 4.5 や旧モデルでは引き続き使えるので、モデル別に分岐するか、4.7 では落とすラッパが必要
- `top_p` も同様に deprecated になっている可能性あり（未確認）→ Opus 4.7 で 400 が出たらまず sampling 系パラメータを疑う

**Related**:
- [[project-booth-production-app]] — ClaudeClient.js から temperature を削除済み（2026-05-25）
- [[project-eo-learning-priorities]] — EOラーニング企画アプリも Opus 4.7 + Batch + Caching 構成なので同様の修正が必要な可能性あり
