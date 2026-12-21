# ローカルLLM委任プロンプトで使用制限を節約する最適化

## 背景：API使用制限とローカルLLMの可能性

Claude Code・GPT・GeminiなどのクラウドLLM APIは高品質だが、使用量に応じた課金とレート制限が運用上の制約になる。一方、DeepSeek V4.1 flashなどのローカルLLMは無料または低コストで動作し、ルーティン業務に十分な品質を持つ。

本提案では、**クラウドLLM（監督）がローカルLLM（作業者）へ適切に委任するプロンプト設計**を導入し、API使用制限を節約しながら成果品質を維持する方法を定義する。

## 委任プロンプトの基本形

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

観測日: 2026-12-21
対象: DeepSeek V4.1 flash（spark1:8888）
関連: X-0135（マルチAIツール連携ワークフロー）、X-0159（Claude委譲サイクル）