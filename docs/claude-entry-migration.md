# CLAUDE.md を入口に切り替える手順

## 適用範囲

`config/claude-entry.json` の `enabled` は既定で `false`。CLI の適用に加え、下表の同期処理もこの値を読む。**共有リポジトリで true にすると、次の同期が移行を始め得る。** 今回は配布設定、hook 登録、定期タスクを変更しない。試験には別の一時コピーと例文を使う。

入口に載せる10行の正本は `rules/constitution.md`。行末の LF / CRLF を揃え、指定文の SHA-256 と照合する。`rules/absolute-rules.md` と `CLAUDE.md.template` は既存の案内文。`config/rules-source-map.json` は既存の正本収録履歴で、今回の行対応表とは別。`kimari/kenpo.md` は `tools/board-to-github.mjs` が生成する別文面なので、配布前に生成元との整合を確認する。

## ローカルでの検証

```sh
node tools/claude-entry-build.mjs --input /tmp/example/CLAUDE.md
node tools/claude-entry-build.mjs --input /tmp/example/CLAUDE.md --out /tmp/example-preview
node --test tools/claude-entry-build.test.mjs
```

- 入力省略時は `ORGIAST_HOME` またはホームの `.claude/CLAUDE.md`。既定の dry-run は検査結果だけを表示する。`--out` を指定すると、そのディレクトリに入口と参照一式を出す。入力先とは分ける。同じ結果を再出力できる。
- 一時コピー内で有効にした場合のみ、`--input /tmp/example/CLAUDE.md --apply` で適用できる。`--restore` は無効化後も利用可能。戻すときは同期を実行しない環境で無効化し、同じ入力に `--restore` を使う。戻るのは**初回移行前**の本文。移行後の同期分は以前の参照先に残る。入口に手編集があれば退避・照合してから戻す。
- 入口は UTF-8 で 5,120 バイト以下。参照先は `~/.claude/rules-ref/<世代>/`。自動ロードされる `rules/` や入口からの自動取り込みは使わない。8場面の Markdown、組織の同期分 `organization.md`、`line-map.json` が同じ世代に入る。対応表の例は `{"sourceLine":7,"file":"messages.md","line":2}`。どちらも1始まりで、元ファイルの順に並ぶ。
- コードフェンスの外にある見出し（`#`〜`####`）または `**▶` で始まる行から、次の開始行の直前までを1ブロックとする。空行、番号付き手順、箇条書き、コード例も含め、同じファイルに元の順序で連続して置く。最初の開始行より前の本文も1ブロックとする。
- 本文のない見出しは次のブロックに、末尾なら直前のブロックに付ける。境界コメントだけでは分割せず、開始行の前の `<!-- BEGIN ... -->` は次のブロックに、`<!-- END ... -->` は直前のブロックに含める。閉じていないフェンスも末尾まで残す。
- 見出しまたは▶の題名にキーワードがあれば、入口の表で最初に該当する場面を選ぶ。▶の題名は最初の「。」か閉じの `**` まで。題名で決まらなければ、同じ行の続きも含む本文全体でキーワードの一致件数が最多の場面を選ぶ。同数なら表の上の場面を優先し、一致がなければ「その他」（`other.md`）に置く。
- 対応表から全行を復元し、空行、重複行、BOM、混在改行、末尾空白、末尾改行の有無も含めて入力と照合する。各ブロックの参照先が1ファイルの連続行であることも検査する。欠落、分散、入口の上限超過などを検出すると、書き込み前に終了コード1で終了する。
- 初回の原文は `rules-ref/backups/<原文のSHA-256>.md` に控える。世代名は参照内容と対応表のハッシュ。書き込みと読み戻しを済ませ、元ファイルの変更を再確認してから同一ディレクトリの一時ファイルを rename する。旧世代は消さない。失敗時に未使用の世代や一時ファイルが残る場合がある。複数プロセスの同時実行を完全に排他する仕組みはない。
- 行単位で分類した旧世代も、保存済みの世代ハッシュと入口の内容を照合してから原文を復元する。再適用で振り分けが変わると、初回の控えを維持したまま新しい世代に切り替わる。
- 参照、控え、dry-run の出力は個別指示を含む。公開リポジトリや共有フォルダに出さない。実機での世代の保管期間、バックアップ経路、復元時の整合は配布前に確認する。

## 書き込み元と切り替え

リポジトリ内の実行コード、設定、テンプレート、手順を対象に調査した。PC 固有の hook やリポジトリ外の定期処理は未調査。

| 経路 | 有効時の処理と注意点 |
| --- | --- |
| `tools/onboarding-sync.mjs` の SessionStart、`tools/setup.mjs`、`tools/rules-canon.mjs --converge` | RULES-MASTER がある通常経路は `convergeRuleNotices` に集約。新規作成、旧案内の置換、管理ブロックへの追記に先立ち、CLAUDE.md だけを分岐。案内・追加指示は `organization.md` に同期し、元本文は保持する。別の入口やメモリーは従来どおり。 |
| `tools/rules-canon-apply.mjs` → `tools/lib/rules-canon.mjs` | source-map がある場合は上記に合流。旧形式は原文と収録済みアーカイブの照合を維持し、案内を組織の参照ファイルに置く。アーカイブ収集や公開処理は移行には使わない。 |
| `tools/onboarding-sync.mjs` の正本なし経路（通常・`--rules-only`） | 対応表から復元した本文に対し、絶対ルールと共通ルールを更新して再分割する。`tools/claude-md-dedupe.mjs` は既知の重複を扱う変換関数。単独では書かない。 |
| `tools/onboarding-sync.ps1` | 冒頭で Node 版に委譲して終了する。見つからない場合も終了する。後半の旧 `WriteAllText` 2か所は到達不能。再利用するなら先に入口対応が必要。 |
| `tools/claude-md-block.mjs` | 手動の `orgiast-block` 挿入・更新。復元本文で境界とアンカーを探し、再分割。既存ブロックを二重に追加しない。 |
| `tools/render-claude-template.mjs`、`manifest.json`、`skills/rules-sync/SKILL.md` | レンダラーの出力はリポジトリのテンプレートだけ。手順書は未設置時だけコピーを指示。未変更。初期導入でも次の同期前に入口を用意するには、初期化手順を新しい生成経路に統一する。 |
| `tools/restore-claude-from-drive.ps1` | プロファイル単位の復元のため未変更。旧版を復元すると入口も戻る。`tools/backup-claude-to-drive.ps1` と対で参照世代・控えの包含と整合を試験し、不足時は元本文から再生成する。 |
| 手書き部分、再帰的自己改善ループ、DIRECT-REQUEST-LEDGER-RULE | 今回のリポジトリ調査で後者2つ専用の実行時書き込み元は特定できなかった。原文を保存する。配布前に端末固有のスクリプト、旧版のコピー、手動追記手順を照合する。 |

## 文言を読む検査と hook

| 読み手 | 依存と次の対応 |
| --- | --- |
| `tools/setup-manifest.json` → `tools/setup.mjs`、clean-install | `rules:claude-md` は `orgiast`、`rules:goal-pace`、`rules:claude-md-mission`、`rules:discord-dm-line` は `RULES-MASTER` を要求。失敗時の修復先は onboarding-sync。入口に正本の案内を残し、新規テストで4項目を照合。 |
| `tools/lib/tema-rules.mjs` → `fleet-beacon.mjs` → `fleet-status.mjs` | 絶対ルールの開始・終了内に手間チェック、サインイン委任、送信前の整合性、カード注意の4文言を要求。入口のみでは未反映扱いになる。配布前に復元本文で同じ境界検査を行い、ブロック外の一致は通さない。 |
| `tools/fleet-selfcheck.mjs` | 「制作・営業ナレッジ」を含む行を探す。参照先の該当行と実際の索引を確認する検査へ移す。 |
| `tools/fleet-agent.mjs` | 共有メモリーの自動取り込み文字列の有無を報告。入口では no になる。明示参照と自動取り込みを別々に報告する。 |
| `tools/prompt-memory-guideline.mjs`、`tools/doctor-prompt-audit.mjs`、`tools/local-rules-inventory.mjs` | 順に当日のUTC日付、過剰確認・強制委譲、管理ブロックと見出し・本文の照合を行う。参照本文が検査対象から漏れるため、現行世代だけを追加で読む。 |
| `tools/onboarding-sync.mjs`、`tools/claude-md-dedupe.mjs`、`tools/claude-md-block.mjs`、`tools/rules-canon.mjs` | 同期自身も境界コメント、既知文、案内全文、追加規則の語句を比較する。入口を旧本文と誤認しないよう、復元本文か専用の組織同期先を使う。 |
| `tools/hooks/rule-write-guard.mjs` → `tools/rules-write-gate.mjs` | PreToolUse でパスと書き込み内容を判定。CLAUDE.md と従来の rules は対象。rules-ref は同じ対象に入らない。保護範囲の変更前に正当な同期と誤書き込みの両方を試験する。 |

`tools/audit.py`、`tools/audit.ps1` は行数とサイズ、`tools/event-claude-md-review.mjs` はプロジェクト側の行数と変更有無を調べる。`tools/report-length-gate.mjs` は応答を検査する。これらは入口の特定文言の一致を要求しない。`tools/rule-consistency-audit.mjs`、`tools/render-claude-template.mjs --check` はテンプレート側を確認する。配布前に上記の未対応項目を解消し、隔離した端末で同期、再同期、復元、監視結果を通して検証する。
