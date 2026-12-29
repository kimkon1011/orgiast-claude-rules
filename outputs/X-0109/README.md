# X-0109 出力ディレクトリ解説

AIニュース提案 X-0109「LLM Prompt Caching × Model Routing — キャッシュを壊さずコスト最適化するルーター設計」の提案書。2026-12-08 の自動セッションで作成。

## 提案の核

LiteLLM の実測データは「ルーター＋キャッシュはキャッシュ単体より 37–69% 安い」ことを示す。モデル切替後のキャッシュ温存率は 97.4%（5分TTL）〜99.3%（1時間TTL）。「キャッシュが壊れる」懸念は実測では支持されず、むしろルーター非使用時より低コスト。ただしキャッシュの非決定性問題（Same Request, Different Answer）も同時に存在し、再現性保証にはキャッシュID記録が有効。オージャストの codex-do 委譲システムへの適用案（キャッシュアウェアルーティング・キャッシュID記録・ファミリー内階層化）を提示する。

## 成果物

| ファイル | 内容 |
|---------|------|
| `docs/ai-news-x0109-llm-prompt-caching-router-cost-optimization.md` | 提案全文（LiteLLM実測・キャッシュ非決定性・ShadowPrefill・オージャスト適用案） |
| `research/ai-news-x0109-llm-prompt-caching-router-cost-optimization.md` | 同上（outputs 配下コピー） |
| `pr-body.md` | PR説明文 |

## 参考リンク

- [LiteLLM Auto Router Prompt Caching Docs](https://docs.litellm.ai/docs/auto_router/prompt_caching)
- [Don't Break the Cache (arXiv 2601.06007)](https://arxiv.org/abs/2601.06007)
- [ShadowPrefill (arXiv 2611.13176)](https://arxiv.org/abs/2611.13176)
