# 依頼追跡台帳（followup-ledger）

人や先方に依頼（確認・署名・印刷・郵送・返信・作業）を出したら、その時点で followup-ledger に載せる。完了条件・確認間隔・返答期限・再催促・最大催促回数・エスカレーション先を書く。報告だけで終わらせない。完了するまで追跡を止めない。前提が欠けて止まったら、その理由を台帳に書いてエスカレーションする。

## 使い方
- 追加: `node tools/followup-ledger.mjs add --id REQ-1 --to 佐藤 --channel beeper --chat <chatID> --scope internal --task "署名写真を送って" --done-when "署名入り写真" --done-pattern "." --interval 30 --due 2026-11-28T12:00:00+09:00 --renudge 60 --max-nudges 3 --escalate kim-inbox --owner-ai claude --owner-pc 011`
- 確認: `node tools/followup-ledger.mjs check`
- 完了: `node tools/followup-ledger.mjs complete --id REQ-1 --evidence "写真受領"`

台帳URLは `config/followup-ledger.json` の `url`。未送信台帳（unsent-ledger）は「送ったか」、こちらは「依頼が完了したか」。

## 勤務形態の前提（必須）

会社はフルリモートで、アシスタントは各地に住んでいる。依頼先が大阪や特定事務所にいる前提にせず、法務局・郵便局などは全国で使えることを前提に担当を決める。台帳の「担当者区分」に `cafe-solo` / `remote-assistant` / `staff` / `external`、「居住地・最寄り」に居住地と最寄り窓口、「作業場所」に `in-store` / `off-site` / `any` を書く。作業場所が空なら依頼内容から自動判定する。

大阪のカフェスタッフは一人勤務のため、店を離れる作業（コンビニ、郵便局、投函、法務局、裁判所、役所、配達、訪問、銀行など）を頼まない。`cafe-solo` に店外作業を載せると、催促せず「止まった」にし、店を離れられる各地のアシスタント等への付け替えをエスカレーションする。カフェスタッフには、書類が店にあるかの確認、店まで来た人への手渡し、メッセージへの返事など店内でできることだけを別行で頼む。

前提が欠けても黙って止めてはならない。必ず理由を台帳に書き、付け替えをエスカレーションする。旧 `OrgiastLahainaPrintFollowup-1126` がカレンダー未共有を理由に黙って止まった事例を繰り返さない。

- 担当PC: その経路で送れるPCを担当にする（Beeper は 000）。`check` は担当PC一致（または `any` / `--all-pcs`）の行だけ処理し、担当外は見張るだけ。
- 営業時間外: 22:00〜7:00（JST）は社内催促を送らず、7:00 以降へ延期する。

## 金さんの依頼は全件この台帳に書き、「済」の判断は金さんがする（金さん 2026-12-03）

この台帳が、金さんからAI（グロボ・各PCの Claude Code・ふわ・ドット）への依頼一覧の正本でもある。別のシートを作らない。

1. 金さんからの依頼は、例外なく全件、受けた時点で `add --kind ai --requested-by 金さん` で1行書く。小さい依頼・すぐ終わる依頼・会話の中の依頼も省かない。
2. 状態は AQ 列「金さん依頼の状態」に書く。値は 未着手／対応中／完了報告済み・金さん確認待ち／済 の4つだけ。
3. 作業が終わったら「完了報告済み・金さん確認待ち」にする。
4. 済にするかどうかは金さんが決める。シートに「済」と書き込むのはAI。金さんがチャットなどで「済」と判断を示したら、AIはその場で台帳を「済」に更新する。金さんの判断がないのに、AIの判断で済にすることはしない。`complete` も、金さんの判断なしに「済」にはしない。
5. 済になっていないものは、ふわが点検する。
6. R 列「状態」（依頼中・催促済み・承認待ち・完了・止まった・エスカレーション）はツールの催促用の機械状態で、金さんの依頼の状態とは別。R 列に上の4つの値を書かない。
7. 依頼元が金さんでない行（自動化・人への依頼など）は AQ 列を空にしてよい。


## 受けた依頼も同じ台帳に載せる（2026-11-28）

人に頼んだもの・グロボが受けたもの・Claude Code が受けたもの・自動化の成果監視を、同じ台帳に `--kind human|globo|claude-code|automation` で載せる。新しい台帳・シートに分けない。

完了は実物（追跡番号・公開URL・返信本文・成果物パス）で確認する。`--evidence-kind tracking-number|public-url|reply-text|file` と `complete --id <ID> --evidence <実物>` を使い、exit 0 や approved だけでは完了にしない。

前提欠落・成果ゼロは「止まった」にし、理由と金さんだけができること（`--kim-only`）、付け替え先（`--reassign-to`）を記録する。`--prereq file:<絶対パス>` で前提を検査し、`--outcome-source insta-queue:<dir>` または `json:<file>` で成果を確認する。別PCからの観測事実も `outcome --id <ID> --job-result 0 --pending-approved <件数>` で記録する。

朝の報告は `report --morning`。`--kim-inbox` 指定時だけ社内の info として同日1件を登録する。毎朝07:30 JSTの `OrgiastFollowupLedgerMorning` から実行する。

再発事例: 2026-11-24 承認の Instagram 自動投稿が 015 のトークン無しで投稿0のまま、誰も報告しなかった。

## 「AがわかったらBをする」は決めた時点で条件と次の手を台帳に登録する（2026-11-30）

「Aが決まったら／返事が来たら／入金されたらBをする」と決めたら、その場で `node tools/followup-ledger.mjs add --id <ID> --task <B> --after "<Aの条件>" --then "<Bの次の手>" --detect <判定方法> --due <期限> [--depends-on <依存行ID>] [--mode auto|manual]` で条件と次の手を1行にして登録する。会話や STATUS に「待つ」と書くだけにしない。
- 条件が成立したら `check` が検知してすぐ kim-inbox に起動指示を積み、起動した担当が実行して金さんに報告する。検知方法が人の確認になる場合は `cond-confirm --id <ID> --evidence <実物>` で成立を記録する。曖昧な条件は登録せず exit 2 で止まる。
- 依存する行の片方を閉じるとき、もう片方の次の手が未起動なら `complete` は止まり、内容を確認して `--ack-dependent` を付けたときだけ閉じられる。セッション終了時は `close-session.mjs` が `wait-check` で待ち事項に条件つき行が無い STATUS を警告し（exit 3）、確認済みなら `--ack-dependent` で進む。
- 手動確認: `node tools/followup-ledger.mjs wait-check --recent-hours 24`（`--status <STATUS/フォルダ>` で指定、`--strict` で警告時 exit 4）。

再発事例: 2026-11-28 内藤さん件。「Aが決まったらBをする」を台帳に登録せず、片方をクローズして次の手が落ちた。

## 途中で止まった作業は終了時に台帳へ入れる（2026-11-28 GB-229）

中断・金さん待ち・残件あり・インシデント・exit 非0・上限停止で終えた作業は、終わらせた時点で必ず `node tools/ledger-open-item.mjs open --id <ID> --task <残件> --owner-pc <PC> [--kim-wait] [--due "YYYY-MM-DD HH:MM"] [--evidence-path <STATUS/REPORT>]` で台帳に入れる（冪等。同じ id は更新）。channel=manual で登録し、催促メッセージは送らない。期限が無ければ、金さん待ちは翌営業日09:00 JST、それ以外は翌日09:00 JST。claude -p の wrapper は `templates/run-cc-ledger-snippet.ps1` を終了処理に入れる。入れ忘れても 008 の `followup-ledger check`（hub PC のみ）が gb-reports の STATUS/REPORT/EXIT と巡回 STATUS-<PC>.md を `node tools/ledger-open-item.mjs scan` で走査し、同じ作業の行が無い未完了を登録する。他PCの gb-reports は 008 から読めないため、各PCの終了時登録が必須。詳細は portable-knowhow/20_止まった作業を台帳に入れる.md。

再発事例: 2026-11-26 神原さんのグループ外し作業で common.users の約100人を誤削除し、19:30 に「100人未復旧・金さん待ち」で止まったのに台帳に行が作られず、11/28 まで2日間だれも追わなかった。
