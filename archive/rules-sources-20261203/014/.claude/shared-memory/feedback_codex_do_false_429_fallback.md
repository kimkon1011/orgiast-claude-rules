---
name: feedback-codex-do-false-429-fallback
description: codex-do.mjs は出力に「429」が含まれるだけで usage limit と誤判定し、Codex が完走した後に gemini-cli へフォールバックして「作業ツリー未変更」と報告する（成果は残っている）
metadata:
  type: feedback
---

# codex-do の usage-limit 判定は `/429/i` の裸マッチで誤爆する

2026-09-07 実測: Codex が当日チェックリスト実装を完走し最終報告まで出したのに、
`[codex-do] Codex usage limit detected: 429 at index 68053. Context: "src/CaseList.js:429:function ..."`
と出て gemini-cli にフォールバックし、「フォールバックは作業ツリーを1行も変更していません」で終わった。
**Codex の成果ファイルは全部残っている**。「429」は grep 出力の行番号だった。

**Why**: `tools/codex-do.mjs` の usage-limit パターンに `{ name: "429", regex: /429/i }` があり、
行番号・ID・トークン数などに含まれる 429 を全部拾う。

**How to apply**:
- codex-do のログ末尾が fallback でも、まず `git status` で Codex の成果を確認する。捨てない。
- 修正するなら `/\b(HTTP\/\d\.\d\s+)?429\b(?=.*(rate|limit|quota|too many))/i` のように
  文脈語と組ませる（orgiast-claude-rules の別セッションで対応）。
- 関連: [[feedback-codex-prompt-file-not-argv]]

## 追記 2026-09-10: 逆パターン — フォールバックが commit / push / PR まで全部済ませることがある

同じ偽 429 フォールバックで、上とは**逆向きの誤読**をした。`executor=fallback:gemini-cli` のログ末尾が
「コマンドを列挙しただけ」に見え、`git status -s` が**空**だったので「実装ゼロ」と報告したが誤り。
実際はフォールバック先が**実装・commit・push・PR作成（#290）まで完了**させていた。
`git status` が空だったのは**コミット済みだから**で、未着手だからではない。

未実施だったのは**テスト実行と検証だけ**だった（`node --test` を回すと 30 pass / 0 fail、
実データ空撃ちも期待どおり）。つまりフォールバックは「何もしない」ことも「全部やる」こともあり、
**どちらであるかを git status 単独では判別できない**。

**How to apply**: フォールバック完了通知を受けたら、`git status` だけで判断せず次を順に見る。

```bash
git log --oneline -3                      # ローカルにコミットされていないか
git branch -r --contains <sha>            # 既に push されていないか
gh pr list --state all --head <branch>    # PR まで作られていないか
```

コミット済みだった場合、残っているのは**検証**なので、テストと実データでの空撃ちを自分で回してから
マージ判断へ進む（作り直すと二重実装になる）。[[feedback-execute-verify-before-done]]
