# HANDOFF

## TASK_ID
x0094-shared-history-first

## OBJECTIVE
AIニュース提案 X-0094「共有履歴を毎回リクエスト先頭へ」の再計測ツールを1件作る。
プロンプト（トークン内容）とモデル（料金レート）はどのモードも完全に同一のまま、
「共有履歴（施工マニュアル・防火規定・部材カタログ）を毎回リクエスト先頭へ移す」＋
「全コールをコールド起動しない」の2レバーだけで1ジョブ（オージャストのブース見積1件・10コール）の
見積金額を前後比較する。外部APIは呼ばない（純粋なトークン会計・計算のみ）。

## BACKGROUND
- 出典の投稿の主張: プロンプトとモデルは変えず、共有履歴だけ毎回先頭へ移し、全コールのコールド起動を
  なくしただけで、1ジョブの費用が $121.60 → $66.26（−45.5%）になった。
- プロンプトキャッシュ（Anthropic方式・当リポジトリの X-0075 / X-0095 資料と同じ方式）は
  接頭辞一致で動く。共有履歴がリクエスト末尾にあると、毎回変わる質問トークンで1ターン目から
  接頭辞が切れ、キャッシュが一切効かない。先頭へ移すと [共通指示][共有文書][履歴][今ターンの質問] の順で
  毎回先頭が一致し、2コール目以降がキャッシュ読取（−90%）になる。
- ただし先頭へ移すだけでは不十分: 毎コールコールド（キャッシュ破棄・TTL切れ・新セッション）だと
  全ストリームを毎回キャッシュ書込（定価＋25%）で払い、むしろ前より高くなる。
  「先頭固定」と「コールド起動しない」はセットで初めて効く。この分解を見せるため4モードを出す。

## CONTEXT
- 作業リポジトリ: この --cwd 自身（orgiast-claude-rules）。既存の類似ツールのスタイルを踏襲すること:
  - `tools/x0095-cache-router.mjs`（コメント・関数構成・export の書き方の参考）
  - `tools/is-entry.mjs`（CLI の `isEntry(import.meta.url)` ガード。必ずこれを使う）
  - 料金は X-0075 / X-0095 資料で使っている Anthropic Sonnet クラスの公表値（下記レート表）。
- テストは `node:test`。期待値は本体から export された定数を import して導出しつつ、
  数値の算術自体はテスト内に独立に書く（本体実装を呼び出して“正しい”にしない）。
- この指示書（PROMPT-x0094-shared-history-first.md）は編集しない。再委譲しない。
  テストの期待値を緩めない。断定できない箇所は推測せず ISSUES に書く。

## SOURCE_OF_TRUTH
- トークン構成・レート・ジョブ構成はすべて本指示書の INPUT の定数のみ。外部ファイルから読まない。
- 既存ツールの実装は「スタイルの参考」であり、ロジックの正本ではない。本指示書が正本。

## INPUT
ジョブモデル（1ジョブ = オージャストのブース見積1件。10コールを1本の連続セッションで順に実行）:

```
コールの内訳（CALL_PLAN・順序固定）:
  図面Q&A×4（図面Q1〜Q4）、仕様確認×2、部材選定×2、見積文言×1、当日差替×1  → 計10コール

1コールあたりのトークン構成:
  SYSTEM        2,000   共通指示（両順序で常に先頭）
  SHARED_DOCS  49,000  共有履歴（施工マニュアル18,000＋防火規定9,000＋部材カタログ22,000）
  QUESTION        800   そのターンの変動分（小間サイズ・色・当日差替など。コールごとに全部異なる）
  ANSWER (出力) 6,000   各コールの回答（見積文言・部材回答は長文）
  履歴は蓄積する: コール i の入力に含まれる履歴 HISTORY(i) = (i-1) × (QUESTION+ANSWER) = (i-1)×6,800

リクエストストリームの並び:
  ordered   : [SYSTEM][SHARED_DOCS][HISTORY(i)][QUESTION]   ← 共有履歴を毎回先頭へ
  misordered: [SYSTEM][QUESTION][HISTORY(i)][SHARED_DOCS]   ← 共有履歴がリクエスト末尾（投稿の「前」）

料金レート（100万トークンあたり・Anthropic Sonnet クラスの公表値）:
  INPUT        $3.00   （キャッシュなし入力）
  CACHE_WRITE  $3.75   （キャッシュ書込＝定価＋25%）
  CACHE_READ   $0.30   （キャッシュ読取＝定価−90%）
  OUTPUT       $15.00  （出力。両モードで同一）
```

キャッシュ会計の取り決め（このモデルの前提・doc にも書く内容なので厳密に）:
- misordered ではブレークポイントが接頭辞の発散（質問トークン）より後ろにしか置けず、
  読取は1トークンも起きない。書込も行わない（効かない書込に料金を払う harness は通常ない）。
  よって warmth に関係なく全入力が INPUT レート。
- ordered+warm（連続セッション・TTL内）: コール1は [SYSTEM][SHARED_DOCS][QUESTION]=51,800 トークンを
  CACHE_WRITE。コール i≥2 は、直前コールまでの会話状態
  state_len(i) = SYSTEM+SHARED_DOCS+(i-1)×6,800 = 51,000+6,800(i-1) が接頭辞として一致 → CACHE_READ、
  新しく延びる分（直前コールの回答 ANSWER(i-1)＋今回の質問 QUESTION(i)＝6,800）を CACHE_WRITE。
- ordered+cold（全コールをコールド起動）: 読取ゼロ。毎コールの全ストリーム
  SYSTEM+SHARED_DOCS+HISTORY(i)+QUESTION = 51,800+6,800(i-1) を CACHE_WRITE。

## OUTPUT（成果物）
1. `tools/x0094-shared-history-first.mjs`（新規）
   - 純粋計算。ネットワーク・API・新依存ゼロ。node: 標準モジュールのみ。
   - export するもの（テストと CLI 両方から使う）:
     - `CONSTANTS`（上記トークン構成・レート・CALL_PLAN）
     - `buildRequestStream(callIndex, ordering)` → `[{label, tokens}, ...]`
       （ordered なら [system, shared_docs, history, question]、misordered なら
        [system, question, history, shared_docs] が末尾。history は0のとき省略してよい）
     - `simulateJob({ordering, warmth, calls})` → 詳細内訳
       `{calls, inputTokens, cacheWriteTokens, cacheReadTokens, outputTokens, totalCost}`
       （input/cacheWrite/cacheRead は「トークン数」で返し、totalCost はドル。内訳が自明に検算できる形）
     - `runAllModes({calls})` → `{before, orderOnly, warmOnly, after, reductionPct,
        claimed: {beforeCost: 121.60, afterCost: 66.26, reductionPct}, verdict}`
       （before=misordered、orderOnly=ordered+cold、warmOnly=misordered+warm、after=ordered+warm。
        各モードは simulateJob の結果。reductionPct は 1 − after/before を百分率。
        verdict は reductionPct >= claimed.reductionPct なら
        「投稿と同等以上の差（投稿 −45.5%）」、未満なら「差は出たが投稿より小さい」）
   - CLI: `node tools/x0094-shared-history-first.mjs [--calls N] [--json]`
     - 既定: 4モードの表（コスト・削減率・投稿主張との比較・verdict）を見出し付きで出す。
     - `--json` は runAllModes の結果をそのまま JSON で出す。
   - コメント・出力は日本語。冒頭に X-0094 の一行説明と使い方を書く（x0095-cache-router.mjs の体裁）。
2. `tools/x0094-shared-history-first.test.mjs`（新規）
   - `node --test` 形式。assert を try/catch に入れない。
   - 検証内容:
     a. 期待値（既定10コール・テスト内で独立に算術で導出）:
        - before  = $3.3720（824,000×3/1e6 ＋ 60,000×15/1e6）
        - orderOnly = $3.9900（824,000×3.75/1e6 ＋ 0.90）
        - warmOnly = $3.3720（before と同一であること）
        - after   = $1.55325
          （51,800×3.75/M ＋ 765,000×0.30/M ＋ 61,200×3.75/M ＋ 60,000×15/M）
        - reductionPct ≒ 53.93（1 − 1.55325/3.372）
        - verdict は「投稿と同等以上」（53.93% ≥ 45.51%）
        ※ 上記のトークン合計はテスト内で CONSTANTS から総和を組み立てて作ること（数値の直置きを最小化）。
          私が検算済みの値なので、ずれたら実装かテストのどちらかが間違っている。ISSUES に書くこと。
     b. calls=2 の小ケースを独立算術で:
        before=$0.5112, orderOnly=$0.594, warmOnly=$0.5112, after=$0.41709
     c. 構造: ordered のストリームは [system, shared_docs, ...] で始まり misordered では
        shared_docs が末尾であること（ラベルで確認）。
     d. ordered+warm は2コール目以降 cacheRead>0 かつ cacheWrite>0、misordered+warm は
        cacheRead===0（順序が壊れたまま温めても読取が起きないこと）。
     e. `--json` 出力が JSON.parse 可能で、before/after/reductionPct を含むこと
        （CLI を spawn するか、CLI 出力関数を export して使う。spawn しない作りでよい）。
3. この2ファイルのみ作成。他のファイルは変更しない。

## CONSTRAINTS
- `git` コマンドは実行しない（commit・branch 操作は監督が行う）。
- 既存テスト・既存ツールを変更しない。`node --test tools/x0094-shared-history-first.test.mjs`
  以外のテスト一斉実行は不要（時間制約）。
- Node 18+ で動く ESM。BOM なし UTF-8。

## HUMAN_GATE
NONE

## DONE_CRITERIA
1. `node --test tools/x0094-shared-history-first.test.mjs` が全パス（pass 0 fail 0）。
2. `node tools/x0094-shared-history-first.mjs` が4モードの表と verdict を出す。
3. `node tools/x0094-shared-history-first.mjs --json` が有効な JSON を出す。
4. `node tools/x0094-shared-history-first.mjs --calls 2 --json` の before が 0.5112。
5. 変更が上記2ファイルのみ（git status で確認）。

## REPORT_TO
STDOUT に RETURN FORMAT（TASK_ID / STATUS / RESULT / ARTIFACTS / VERIFICATION / DECISIONS / ISSUES / LEARNING / NEXT）。
