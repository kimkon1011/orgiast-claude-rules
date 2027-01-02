# CLAUDE.md を入口に切り替える手順

## 適用範囲

既定の `config/claude-entry.json` は `{"enabled":false,"pcs":[]}`。通常の同期も CLI の `--apply` も、設定を変えるまではどの PC も入口化しない。`enabled: true` は全 PC が対象になる。`false` のときは `pcs` に含まれた PC だけが対象。対象の判定には `tools/lib/pc-number.mjs` の `resolvePcNumber` の戻り値を使う。PC を特定できない場合は個別適用しない。設定ファイルがない場合や、`pcs` に書式の不正な要素が1つでもある場合は、`enabled: true` でも無効になる。

- 番号は3桁の文字列か0〜999の整数で指定し、数値として比較する。環境変数 `ORGIAST_PC_NUMBER` による番号指定が優先される。
- `titleLabel` は英字で始まる2〜16文字の半角英数字とハイフンで、大文字小文字を含めて完全一致したときだけ対象になる。たとえば `000KimPC` で戻り値が `KimPC` なら `{"enabled":false,"pcs":["KimPC"]}` を使う。`ORGIAST_PC_NUMBER=000` を指定した場合は `"000"` が一致する。

入口に載せる10行の正本は `rules/constitution.md`。行末の LF / CRLF を揃え、指定文の SHA-256 と照合する。`rules/absolute-rules.md` と `CLAUDE.md.template` は既存の案内文。`config/rules-source-map.json` は既存の正本収録履歴で、今回の行対応表とは別。`kimari/kenpo.md` は直接編集する正本。`tools/board-to-github.mjs` の生成物ではない。

憲法を正式に変更するときは、`rules/constitution.md` と `tools/claude-entry-build.mjs` の `constitutionSha256`（LF 改行、末尾に改行1つ）を同時に更新する。

## ローカルでの検証

```sh
node tools/claude-entry-build.mjs --input /tmp/example/CLAUDE.md
node tools/claude-entry-build.mjs --input /tmp/example/CLAUDE.md --out /tmp/example-preview
node --test tools/claude-entry-build.test.mjs tools/claude-entry-readers.test.mjs
```

- 入力省略時は `ORGIAST_HOME` またはホームの `.claude/CLAUDE.md`。既定の dry-run は検査結果だけを表示する。`--out` を指定すると、そのディレクトリに入口と参照一式を出す。入力先とは分ける。同じ結果を再出力できる。
- この PC で有効な場合は、`--input /tmp/example/CLAUDE.md --apply` で適用できる。`--restore` は無効化後も利用可能。戻すときは同期を実行しない環境で無効化し、同じ入力に `--restore` を使う。戻るのは**初回移行前**の本文。移行後の同期分は以前の参照先に残る。入口に手編集があれば退避・照合してから戻す。
- 入口は UTF-8 で 5,120 バイト以下。参照先は `~/.claude/rules-ref/<世代>/`。自動ロードされる `rules/` は使わない。入口から毎セッション自動で取り込むのは基本理念（`@~/.claude/orgiast-mission.md`）だけ。共有知見の目次（`~/.claude/shared-memory/MEMORY.md`）は調査や実装の前に読むよう入口に明記する。8場面の Markdown、組織の同期分 `organization.md`、`line-map.json` が同じ世代に入る。対応表の `files` には空の場面も含む参照ファイル名を世代ハッシュの計算順で保存する。`rows` の各行の例は `{"sourceLine":7,"file":"messages.md","line":2}`。どちらも1始まりで、元ファイルの順に並ぶ。
- コードフェンスの外にある見出し（`#`〜`####`）または `**▶` で始まる行から、次の開始行の直前までを1ブロックとする。空行、番号付き手順、箇条書き、コード例も含め、同じファイルに元の順序で連続して置く。最初の開始行より前の本文も1ブロックとする。
- 本文のない見出しは次のブロックに、末尾なら直前のブロックに付ける。境界コメントだけでは分割せず、開始行の前の `<!-- BEGIN ... -->` は次のブロックに、`<!-- END ... -->` は直前のブロックに含める。閉じていないフェンスも末尾まで残す。
- 見出しまたは▶の題名にキーワードがあれば、入口の表で最初に該当する場面を選ぶ。▶の題名は最初の「。」か閉じの `**` まで。題名で決まらなければ、同じ行の続きも含む本文全体でキーワードの一致件数が最多の場面を選ぶ。同数なら表の上の場面を優先し、一致がなければ「その他」（`other.md`）に置く。
- 対応表から全行を復元し、空行、重複行、BOM、混在改行、末尾空白、末尾改行の有無も含めて入力と照合する。各ブロックの参照先が1ファイルの連続行であることも検査する。欠落、分散、入口の上限超過などを検出すると、書き込み前に終了コード1で終了する。
- 初回の原文は `rules-ref/backups/<原文のSHA-256>.md` に控える。世代名は参照内容と対応表のハッシュ。書き込みと読み戻しを済ませ、元ファイルの変更を再確認してから同一ディレクトリの一時ファイルを rename する。旧世代は消さない。失敗時に未使用の世代や一時ファイルが残る場合がある。複数プロセスの同時実行を完全に排他する仕組みはない。
- 入口の識別行には世代、初回の控え、識別行を除く入口本文の SHA-256 を順に記録する。読み取りと復元では保存済みの本文を照合し、憲法や案内文の更新は次の同期で反映する。
- 行単位で分類した旧世代も、保存済みの世代ハッシュと入口の内容を照合してから原文を復元する。再適用で振り分けが変わると、初回の控えを維持したまま新しい世代に切り替わる。
- 参照、控え、dry-run の出力は個別指示を含む。公開リポジトリや共有フォルダに出さない。実機の世代の保管期間と、バックアップからの復元結果は展開前に確認する。

## 1台で試す手順

1. 対象端末でリポジトリ直下から `node --input-type=module -e "import {resolvePcNumber} from './tools/lib/pc-number.mjs'; console.log(resolvePcNumber())"` を実行する。台帳と照合してから、その番号またはラベルだけを `pcs` に加える。例は `{"enabled":false,"pcs":["007"]}`。対象端末と対象外端末で同じ番号やラベルが解決されないことを確認する。
2. 同期が重ならない時間に、対象端末で `node tools/claude-entry-build.mjs` で原文を検査する。設定とコードが揃ったら `node tools/onboarding-sync.mjs --rules-only` で同期する。入口先頭の世代、同世代の `line-map.json` と `organization.md`、`rules-ref/backups/` の控えを確認する。対象外の端末は通常のままであることも確認する。
3. 同じ同期をもう一度実行し、入力が同じなら入口の世代が変わらず、変更一覧に `.claude/CLAUDE.md` が出ないことを確認する。再度 `node tools/claude-entry-build.mjs` を実行して、現行世代の検証を通す。
4. 復元試験には非公開の一時フォルダを使う。バックアップ ZIP から `.claude/CLAUDE.md` と `.claude/rules-ref/` を同じ階層に展開し、`node tools/claude-entry-build.mjs --input <一時フォルダ>/.claude/CLAUDE.md` で確認する。そのコピーだけに `--restore` を付けて実行し、初回の控えとバイト単位で一致することを確かめる。実機の入口は維持する。
5. 次回のビーコンと fleet-status で `absolute-rules-tema` の4項目を移行前と比較する。fleet-selfcheck の制作・営業ナレッジと索引、fleet-agent の自動取り込み・明示参照も確認する。共有知見の目次は `自動取り込み=no / 明示参照=yes` が期待値。監査や棚卸しの読取失敗も確認する。
6. 戻す場合は同期と重ならないようにし、`enabled` を false に保って `pcs` から番号またはラベルを外す。設定だけでは元の本文に戻らない。同期を再開する前に対象端末で `node tools/claude-entry-build.mjs --restore` を実行し、原文との一致を確認する。移行後の更新分は旧世代に残るので必要分を照合してから通常同期に戻す。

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
| `tools/backup-claude-to-drive.ps1` と `tools/restore-claude-from-drive.ps1` | 通常のミラーで参照世代を含め、除外対象の backups のうち `rules-ref/backups/<SHA-256>.md` だけを別途コピーする。復元時はプロファイルを動かす前に入口本文のハッシュ、同じ世代の対応表と、そこに記録された全場面・組織同期分の存在を確認する。参照内容と対応表の世代ハッシュは Node の dry-run で照合する。 |
| 手書き部分、再帰的自己改善ループ、DIRECT-REQUEST-LEDGER-RULE | 今回のリポジトリ調査で後者2つ専用の実行時書き込み元は特定できなかった。原文を保存する。配布前に端末固有のスクリプト、旧版のコピー、手動追記手順を照合する。 |

## 文言を読む検査と hook

入口の適用設定にかかわらず、`tools/lib/claude-md-source.mjs` は入口が指す世代のハッシュと行対応表、入口の文面を検証する。通常は元の本文をそのまま返す。入口では元の順に復元した本文と組織同期分を読む。欠落・破損時は例外になり、旧世代や控えへの自動切り替えはしない。

| 読み手 | 現在の検査 |
| --- | --- |
| `tools/setup-manifest.json` → `tools/setup.mjs`、clean-install | `rules:claude-md` は `orgiast`、`rules:goal-pace`、`rules:claude-md-mission`、`rules:discord-dm-line` は `RULES-MASTER` を要求。失敗時の修復先は onboarding-sync。入口に正本の案内を残し、新規テストで4項目を照合。 |
| `tools/lib/tema-rules.mjs` → `fleet-beacon.mjs` → `fleet-status.mjs` | 絶対ルールの開始・終了内に手間チェック、サインイン委任、送信前の整合性、カード注意の4文言を要求。復元本文でも境界外の一致は通さず、読取失敗は fail。 |
| `tools/fleet-selfcheck.mjs` | 復元本文で「制作・営業ナレッジ」を含む行を探す。索引の存在とサイズは別の項目で確認する。 |
| `tools/fleet-agent.mjs` | `CLAUDE.md参照=yes/no` は実際の CLAUDE.md の @ 指定。入口では共有知見の目次への @ なしの参照と、復元本文・組織同期分に残る参照を「明示参照」として報告する。読取失敗も表示する。 |
| `tools/prompt-memory-guideline.mjs`、`tools/doctor-prompt-audit.mjs`、`tools/local-rules-inventory.mjs` | UTC 当日の日付は毎回読み込む CLAUDE.md だけを検査。監査は入口と現行世代の各 Markdown を実ファイルの行番号で報告。棚卸しは入口・復元した本文・組織同期分を別々に照合し、管理ブロックの境界を維持する。旧世代と控えは数えない。 |
| `tools/onboarding-sync.mjs`、`tools/claude-md-dedupe.mjs`、`tools/claude-md-block.mjs`、`tools/rules-canon.mjs` | 同期自身も境界コメント、既知文、案内全文、追加規則の語句を比較する。入口を旧本文と誤認しないよう、復元本文か専用の組織同期先を使う。 |
| `tools/hooks/rule-write-guard.mjs` → `tools/rules-write-gate.mjs` | PreToolUse でパスと書き込み内容を判定。生成物の `~/.claude/rules-ref/` は対応表・控えを含め直接編集を拒否する。ビルダー経由の同期・再同期は新しい世代を直接書き出せる。 |

`tools/audit.py`、`tools/audit.ps1` は行数とサイズ、`tools/event-claude-md-review.mjs` はプロジェクト側の行数と変更有無を調べる。`tools/report-length-gate.mjs` は応答を検査する。これらは入口の特定文言の一致を要求しない。`tools/rule-consistency-audit.mjs`、`tools/render-claude-template.mjs --check` はテンプレート側を確認する。全体展開の前に上記の1台試験を行う。
