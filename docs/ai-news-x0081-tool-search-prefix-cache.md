# AIニュース提案 X-0081: Tool Search と固定プレフィックスでキャッシュ最適化

> 2026-12-14。既存の同番号提案とは別内容のため、題名で区別する。

## 結論

ブース案件では見積・図面・部材リストのツールと Tool Search だけをセッション先頭に固定し、案件中に MCP を追加しない。その他のツール定義は検索対象へ遅延させ、図面修正などの反復中は同一バイト列をコンパクション境界まで維持する。

## 一次資料で確認した数値

MiniMax Code 技術報告の同一 M4 checkpoint 実験は、32 MCP-Atlas servers・162 tools の全定義を先頭へ入れる方式と Tool Search による遅延読込を比較している。

| 指標 | 全162 toolsをinline | Tool Search | 差 |
|---|---:|---:|---:|
| 入力tokens/session | 1,016k | 545k | 46.4%減 |
| 推定cost | 基準 | — | 43.8%減（95% CI: 26–64%） |
| pass rate | 88.5% | 93.0% | +4.5pt（非劣性） |

同報告の window freeze 実験では、変更後も byte-identical な prefix を持つ session が 0% から 100% になり、uncached input は 95.9% 減った。8 harness・230 tasks の比較では、同じ M4 checkpoint でも Claude Code 48.23M tokens/task、MiniMax Code 20.68M tokens/taskだった。これはベンダー自身による単一実験であり、一般的な優劣ではなく「モデルだけでなく harness を同条件で計測する」根拠として扱う。

開始前約46,168 tokensという値は元投稿の概算で、一次報告が明記するのは最初のrequestで削減された tool tokens 約43k。したがって本実装の判断根拠には一次報告の43kを使う。

出典:

- [MiniMax Code repository / technical report](https://github.com/MiniMax-AI/minimax-code/blob/main/docs/MiniMax_Code_Technical_Report.pdf)（§3.2, Table 3, §6.5, Table 15）
- [arXiv 2612.13801](https://arxiv.org/abs/2612.13801)

## オージャストへの適用

`config/booth-tool-prefix.json` を固定宣言の正本にし、次を `tools/tool-search-prefix-cache-gate.mjs` で検査する。

1. `booth.estimate`、`booth.drawing`、`booth.materials` を固定prefixに必須化する。
2. 案件中の各requestでツール名と順番が1byteでも変われば停止する。
3. Drive、メール、カレンダー、仕入先カタログなどは deferred catalog から必要時だけ検索する。
4. 未登録toolは「便利そうだから案件中にMCP追加」と解釈せず停止する。
5. ツール構成を変えるときは compaction 後に epoch を上げ、新しい固定prefixとして開始する。

確認コマンド:

```powershell
node tools/tool-search-prefix-cache-gate.mjs --check config/booth-tool-prefix.json
node tools/tool-search-prefix-cache-gate.mjs --check config/booth-tool-prefix.json --search "vendor catalog"
```

## 安全境界

- LLM/APIを呼ばない決定論的な検査であり、新規Claude API、SDK、モデル指定、自動fallbackを追加しない。
- 外部送信、支払い、削除、workflow変更を行わない。
- 数字はvendor-run benchmarkの再掲であり、本番削減率を保証しない。導入後はprefix一致率、uncached input、完了率を同じ案件群で比較する。

