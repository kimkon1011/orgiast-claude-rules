# API（LLM）コスト最適化・スプレッドシートタブ参照 詳細

ONBOARDING.compressed.md §2.8 / §2.8.6 の詳細。

## 2.8 API（LLM）コスト最適化 — 機能・品質を変えずに安くする

Claude API 従量課金を「機能・品質を保ったまま」下げるための恒久ルール。新規アプリ設計時・既存改修時に必ず適用する。

### 2.8.1 タスク難易度でモデルを階層化（最大の削減レバー）

| タスク種別 | 使うモデル | 単価(入力/出力 per MTok) |
|---|---|---|
| 分類・要否判定・ラベリング・日付/項目抽出・OCR・短縮・整形 | Haiku 4.5 | $1 / $5 |
| 顧客向け文章生成・返信案・マッチング・要約（品質が体験に直結） | Sonnet 4.6 | $3 / $15 |
| 経営判断・最高品質コピー・長時間エージェント | Opus 4.8 / Fable 5 | $5/$25 ・ $10/$50 |

- 「抽出・分類」系は Haiku で Sonnet とほぼ同等品質。high-volume の分類パスを Haiku にするだけで単価 1/3。
- モデルは必ず env で上書き可能にする（`CLASSIFIER_MODEL` / `ANTHROPIC_EXTRACT_MODEL` 等）。品質劣化時に即ロールバックできる形にしておく。
- 迷ったら「その出力をユーザーが直接読むか」で判断。読まない中間処理＝Haiku、読む＝Sonnet 以上。

### 2.8.2 prompt caching は「TTL(5分)内に同一プレフィックスが再送される」時だけ効く

- 効く: ポーラー/ナイトリーの連続ループ、バースト的アクセス（5分 TTL 内に prefix 再利用）。cache read は約 0.1x。
- 効かない/逆効果: 単発 cron・低頻度 API（1日数回）。cache write は 1.25x なので read が来なければ割高 → 付けない。
- 実装: 安定プレフィックス（システムプロンプト・固定 DB・テンプレ・マニュアル本文）を先頭に置き、その最後のブロックに `cache_control: {type:'ephemeral'}`。動的値（日時/ID/ユーザー入力）は必ず後ろ。
- 検証: `usage.cache_read_input_tokens` が 0 のままなら silent invalidator（system 内の `Date.now()`、非ソート JSON、tools 変更）を疑う。

- 監査ツール: `node tools/cache-audit.mjs <dir>` で「system/tools が 4000 文字以上あるのに `cache_control` が無い」呼び出しを静的検出できる。識別子経由（`const SYSTEM = …; system: SYSTEM`）も追える。
- ヒット率の常時監視: `tools/claude-cost-reporter.mjs` がヒット率を出し、50% 未満で ⚠️、20% 未満で 🚨 を出す（対象トークンが十分ある時だけ評価）。2026-08-18 実測はヒット率 94.4%。

### 2.8.3 非同期でよい一括生成は Batch API（50%オフ）

- 応答を即時に要さない生成（一括告知文・大量分類・埋め込み）は `messages.batches` で全トークン半額。EOラーニングの4チャネル告知文が実例（submitBatch/pollBatch）。
- リアルタイム UI 応答が要るものは通常 API、裏の一括処理は Batch、と使い分ける。

- 夜間キューから流す: `node tools/batch-enqueue.mjs --provider anthropic "指示"` で積み、`tools/batch-run.mjs` が Message Batches API でまとめて処理する（100件ごとに分割、常時50%オフなので off-peak 判定の対象外）。

### 2.8.3.1 成功率とコストを毎回測ってから落とす（パレート最適）

Anthropic 公式 cookbook `cost_optimization` の考え方。**モデル格下げ・委譲先変更は最後**にやる施策であり、
その前に「成功率が落ちないこと」を数字で確認する。`node tools/eval-harness.mjs` がその計測を行う。

- `--provider <name>` … ゴールデンタスク15問を実行し、`成功率 / 1タスクあたり$ / 平均ms` を出す。
- `--all` … `tools/eval-providers.json` の全候補を回す。キーが無い provider はスキップ。
- `--pareto` … パレート表と、カテゴリ別の「落として安全な最安/最速」推奨を出す。
  同じ推奨が `~/.claude/cost-directive.md` の `### 品質ゲート` にも入り、SessionStart で監督が毎回読む。
- タスクセットは `tools/eval-tasks.seed.jsonl` が正本で、`~/.claude/eval/tasks.jsonl` へ3方向マージで自動同期される
  （手で直したタスクは据え置き、未編集のものだけ更新）。`--refresh-tasks` で全面上書き。

**計測を歪める3つの罠**（2026-08-18 に実際に踏んだ。必ず分けて数えること）:
1. **API エラー（429/404/503）を品質不合格に混ぜない。** 混ぜると gemini 13.3% / mistral 26.7% のような
   偽の低スコアが出て、安く十分な委譲先を誤って排除する（正しく測ると 100% / 91.7%）。
2. **出力の切断（`max_tokens` 不足）を品質不合格に混ぜない。** reasoning 系モデルは本文の前に思考トークンを
   吐くので、`max` が小さいと本文が0トークンになる。`finish_reason` を見て `切断` として別立てにする。
3. **期待値が正解を弾いていないか疑う。** 全モデルが必ず落ちる設問は識別力ゼロ。個票
   `~/.claude/eval/runs/*.jsonl` にモデル出力と judge の判定理由を残し、必ず中身を見て切り分ける。

### 2.8.4 入力トークンを削る

- `max_tokens` は用途相応の最小に（分類は数十〜数百）。暴走出力の上限にもなる。
- 大きい context は必要分だけ送る（例: weekly-bot は 200K 字で切詰め）。全文を惰性で渡さない。
- メール本文等は先頭 N 字にスライスし、要約で足りるなら全文を渡さない。

### 2.8.5 現状の適用状況（2026-07 時点、本リポジトリ群）

| アプリ | 施策 |
|---|---|
| メール処理アプリ | 分類を Haiku 4.5 化（返信案は Sonnet 維持）。system prompt caching 済 |
| aujust-sales-automation | 日付抽出・名刺OCR を Haiku 化。返信/要約/出展予測は Sonnet 維持。連続ループの system prompt に caching |
| 学会協賛メディア | 学会DB候補リスト（全ユーザー共通の固定 prefix）を caching |
| orgiast-weekly-bot | 経営判断ツールのため Opus 維持（品質優先、単発 cron で caching 不適） |
| EOラーニング企画アプリ | 既に最適化済（Opus Batch + Sonnet + Haiku 階層 + caching） |
| exhibition-japan（EXPO INDEX） | ANTHROPIC_API_KEY 未設定でフォールバック動作＝現状課金なし。有効化時は Sonnet + caching |

由来: 2026-07-05 kim「これまで作ったアプリの API 料金を機能変わらず安く」→ 全 API 消費アプリを棚卸しし上記施策を適用、コスト最適化を恒久ルール化。

## 2.8.6 スプレッドシートのタブ参照は「名前」を「URLのgid」より優先する（絶対ルール、2026-07-23 新設）

user がシートのタブを名前で言及している場合（例:「下記の『task済シート』に…」）、貼られた URL の `#gid=` パラメータを無条件に信用しない。URLは古い/別タブを開いていた時にコピーされた可能性が常にある。

必須手順:
1. 対象スプレッドシートの全タブ名一覧を取得する（Sheets API `spreadsheets.get` の `sheets[].properties.title` / `sheetId`、または Drive UI 下部のタブバー）
2. user が言及したタブ名（例:「task済シート」）と、取得した全タブ名を必ず突き合わせる
3. URL の gid が指すタブ名と、user が言及した名前が一致しない場合は、名前が一致する方を正として使う（URL の gid は無視してよい）
4. Drive の `read_file_content` は大型・複数タブのスプレッドシートに対して gid を無視し、どのタブかのマーカーも付かない、切り詰められた一部データしか返さない（実機で複数回確認済み）。複数タブの大型シートは必ず Sheets API（`spreadsheets.values.get` に `'タブ名'!範囲` を明示）で名前指定して読む
5. 集計結果が明らかに不自然（想定と桁違い、ゼロ・巨大値の混在等）な場合は、「間違ったタブを読んでいないか」を最優先で疑い、タブ一覧を取り直して名前照合からやり直す

やってはいけない例 (2026-07-22 実際の事故): user が「task済シート」と名前で指示 + URL(gid=979612331 貼付) → タブ一覧取得で `task済シート(1815788147)` という名前が明確に一覧に出ていたにもかかわらず、URLのgidをそのまま信用して別タブ（`アシスタント様 一覧`、複数の表が混在した構造）を集計 → 不自然な数字が出て初めて誤りに気付いた。タブ一覧は取得済みだったのに、名前で照合するという最も基本的な確認を怠ったのが根本原因。
