# プロンプトキャッシュ×モデルルーティング：LLMコスト最適化の実測と再現性

> AIニュース提案 X-0184 — 2026-12-28

| 項目 | 内容 |
|------|------|
| 記事ID | X-0184 |
| タイトル | プロンプトキャッシュ×モデルルーティング：LLMコスト最適化の実測と再現性 |
| メディア | note |
| 状態 | 初稿作成中 |
| 出典 | [Li et al., Findings of ACL 2026](https://aclanthology.org/2026.findings-acl.1881/) / [SHADOWPREFILL, arXiv 2611.13176](https://arxiv.org/abs/2611.13176) |

## パーツ一覧

- [01-intro](parts/01-intro.md) — 導入：ルーティングとキャッシュの関係
- [02-problem](parts/02-problem.md) — 問題：モデル切替が生む「スイッチ税」
- [03-solution](parts/03-solution.md) — 解決：SHADOWPREFILLが実現する先行キャッシュ
- [04-case](parts/04-case.md) — 実測：TTFT 44%削減・課金32%削減
- [05-action](parts/05-action.md) — アクション：自社のLLM運用に活かす

## 進捗

- [x] 構成の作成
- [x] 初稿パーツ作成
- [ ] 校正
- [ ] 配信
- [ ] アーカイブ

## 参考リンク

- [LLMRouterBench 論文](https://aclanthology.org/2026.findings-acl.1881/)
- [SHADOWPREFILL 論文](https://arxiv.org/abs/2611.13176)
- [X-0254: LLMRouterBench解説 — 40万クエリで検証するLLMルーティングの真実](../x-0254-llmrouterbench/x-0254-llmrouterbench.hub.md)
- [X-0183: Claude Code プロンプトキャッシュコスト分析](../x-0183-claude-code-prompt-cache-cost-analysis.md)