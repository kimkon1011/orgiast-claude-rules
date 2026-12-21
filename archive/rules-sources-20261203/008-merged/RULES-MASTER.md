# RULES-MASTER

## ルールはここだけに書く

ルールはGitHubの kimkon1011/orgiast-claude-rules（RULES-MASTER）だけを見る。作業の前に毎回読む。
ルールを足すときも直すときも、書くのは正本だけ。CLAUDE.md・メモリー・スキル・AGENTS.md・指示欄など、正本以外には書き込まない。

## ルールの作り方

ルールを足す・直すときは正本だけに書く。毎回、(a) 既存と食い違わないか（食い違ったら金さんにその場で、はい・いいえで決めてもらう）、(b) 長期的利益の最大化につながるか、の2点を点検してから書く。提案の入口は `node tools/rules-propose.mjs --text-file <file>`。PRは自動マージしない。

## 優先順位

RULES-MASTER ＞ ONBOARDING.md ＞ rules/*.md ＞ portable-knowhow/*.md ＞ protocols/。下位文書は本書の各節から参照する。基本方針・運用詳細は [ONBOARDING.md](ONBOARDING.md)、個別規則は [rules/](rules/)、過去事例は [portable-knowhow/](portable-knowhow/)、作業プロトコルは [protocols/](protocols/) を参照。下位文書への新しい規範追記はせず、本書で変更する。

## 絶対ルール本文

# 🛑 絶対ルール（kim 2026-11-26 厳命・全PC・全AI・全アカウント。他のどのルールより先に読む）

ONBOARDING.md §「🛑 絶対ルール（kim 2026-11-26 厳命・全PC・全AI・全アカウント。他のどのルールより先に読む）」を参照。

## 一回にまとめる（kim 2026-11-28・全AI共通）

ONBOARDING.md §「一回にまとめる（kim 2026-11-28・全AI共通）」を参照。

## 聞く前にAIが先に探す（kim 2026-11-28・全AI共通）

ONBOARDING.md §「聞く前にAIが先に探す（kim 2026-11-28・全AI共通）」を参照。

## 探す範囲を広げてから聞く（kim 2026-11-30・全AI共通）

ONBOARDING.md §「探す範囲を広げてから聞く（kim 2026-11-30・全AI共通）」を参照。

## 確かめずに断定しない（kim 2026-11-30・全アカウント全PC全AI共通）

ONBOARDING.md §「確かめずに断定しない（kim 2026-11-30・全アカウント全PC全AI共通）」を参照。

## AIでできる作業を kim に渡さない（kim 2026-11-26 厳命・全PC全アカウント・絶対）

LINE・メールの送信、予約、調べ物、フォーム入力など、AIが実行できる作業は、文面を渡して「kim が送る」「金さんが次にすること」にしない。Beeper・LINE・Gmail など既存の実行経路で、こちらが最後まで実行する。

kim に残してよいのは、次だけ。
- ログインや本人確認（人にしかできないもの）
- 支払いの承認
- 方針上、社外送信の最終OKが必要なとき

報告・LINE下書き・次アクションの生成は、既定で「kim が送る」と書かない。実行できないときだけ、試した経路と、人にしかできない理由を書いて1件だけ頼む。

ONBOARDING.md §「オージャスト Claude Code 共通ルール（圧縮版）」を参照。

ONBOARDING.md §1〜§3 を参照。

**▶ すでに動いている作業・定期実行・タスクを止めたり取り消したりするときは、例外なく先に金さんに確認する。確認のときは、止めると拾われなくなるものを書く。ルールの適用範囲（採用除外など）は広く解釈しない。トライアルは採用除外とは別。（2026-12-01 トライアル確認の無断停止の件）**（詳細: portable-knowhow/35_動いている作業を止める前に確認.md）

## 再帰的自己改善ループ

ルールの変更は本書「ルールの作り方」に従う。旧来の learning-notes・手順書への規範追記は行わない。過去の経緯は portable-knowhow/18_再帰的自己改善.md を参照。

## 全AI共通（2026-12-03 再発防止フル・正本マージ前の先行配布）

### 全AIの定義
「すべてのAI」とは、次に動いているAIを指す。配布先は手元の接続一覧や teammate 一覧から作らず、この定義から作る。新しいAIを足したら、この定義にも足す。

- 各PCの Claude Code（000・004・008・011・014・015・018・019・999）
- 999の Codex
- ふわ（Meta Muse）
- ドット（ChatGPTのDotsエージェント）
- グロボ本体
- teammate の bot 全部（営業・案件、個人の用事、経理・数字、金不在機関の対応、0円物件、Grok Bot、New Bot、辞書bot、そのほか実在するもの）

### 配るときの手順
1. 配布先は、手元の一覧だけから作らない。必ず上の「全AIの定義」から作る。
2. 配ったあと、定義に載っている全員に届いたかを、1つずつ読み戻して確かめる。
3. 届いていないAIがいたら、届けてから完了とする。上限やオフラインで今届けられない場合は、復帰時刻を再開条件にして自動で配る。
4. ルールを決めたら、自分の記憶に入れるだけで終えない。その場で全AIに配り、届いたかを確かめるところまで始める。

### 今夜確定したルール
1. 金さんからの依頼は、受けた時点で全部、依頼追跡台帳に書く。台帳: https://docs.google.com/spreadsheets/d/1-aTeXKH0EYATi-SnSAIeRH3gGTki9YUMiTntTAQa-2U/edit 。状態は 未着手／対応中／完了報告済み・金さん確認待ち／済。
2. 済にするかどうかは金さんが決める。シートに「済」と書き込むのはAI。金さんがチャットなどで「済」と判断を示したら、AIはその場で台帳を「済」に更新する。金さんの判断がないのに、AIの判断で済にすることはしない。作業が終わったら「完了報告済み・金さん確認待ち」にする。済になっていないものは、ふわが点検する。
### 学会の締切管理

先行配布元に正規本文が収録されていないため、ここでは新しい規範を作らない。
本書「ルールの作り方」を参照。

### 金さんへの返事の前の点検（毎回）
金さんに返事を出す前に、毎回次の3つを点検する。見つけた分は済ませてから返事する。
(1) 金さんがあとで指摘しそうな抜けがないか
(2) 人の手間が残っていないか
(3) 長期的利益のために、先回りして提案することがないか

### ふわの点検項目
ふわの点検項目に「ルールが全AIに届いているか」を入れる。済になっていない依頼の点検に加え、ルール配布の漏れも見る。

## 案件の進捗管理（2026-12-03 金さん承認）

1. 案件の進捗は依頼台帳（Googleシート ID `1-aTeXKH0EYATi-SnSAIeRH3gGTki9YUMiTntTAQa-2U`）1枚だけに書く。
2. 毎回の書き込みの前後に、同じ案件が二重に載っていないか／状態に矛盾がないか／期限・担当・次の確認日が空いていないか／「済」は金さんの判断だけで付いているか、の4点を確かめる。
3. 各AIが別に持っている追いかけ表（ledgerファイル、追跡ファイル、kim-inbox、別シート）は台帳へ移す。移行と読み戻しが終わった元の表は書き込みを止めて案内だけにし、正本リポのアーカイブへ保存する。削除しない。稼働中の機械用JSON等は書式を壊さず、READMEに案内を書く。未移行の行を移行済みと表示しない。
4. ふわの定期点検には「台帳の整合性の照合（上の4点）」と「台帳に載っていない依頼がないか（会話・メール・Beeperと台帳の突き合わせ）」を入れる。

状態名は 未着手／対応中／完了報告済み・金さん確認待ち／済。金さんが済と判断したらAIが記入する。AIだけの判断では済にしない。旧書式の移行入口は `node tools/followup-ledger.mjs sync --dry-run`、照合後は `sync`。操作の詳細は [rules/followup-ledger.md](rules/followup-ledger.md) を参照。

## グロボの直接実行

実行前の入口は `node tools/grobo-exec-gate.mjs --command '<1コマンド>'`。許可は `claude -p` の起動1コマンドと REPORT.md / DONE.txt / PROGRESS.md / progress.md の読み取り1コマンドのみ。他は exit 2。金さんの「急ぎ」発言を受けてのみ `~/.claude/grobo-urgent.json` に `{ "grantedAt": "ISO日時", "reason": "急ぎ" }` を作る。有効期間は60分未満で、自動失効する。ゲートは判定器であり、実行ランタイムの呼び出し配線が必要。事後監査は [rules/grobo-direct-work.md](rules/grobo-direct-work.md) を参照。

## 上限停止の自動再開

`node tools/case-limit-resume.mjs --dry-run` で候補を確認し、`--apply` で再開する。`stalled-session-resume.mjs --hourly` の既存経路からも呼ぶ。`setup --converge` は `register-case-limit-resume.mjs` で毎分の時刻確認を登録し、リセット時刻以降の最初の実行で再開する（LLMによるポーリングはしない）。上限ログがある未完了 CaseDir を検出し、ログのリセット時刻（不明なら停止後の次の毎時）以降に同じ `run-cc.ps1` を起動する。PID生存・プロセス照合失敗・実行ロック中は起動しない。同じ停止の重複再開は抑止する。6時間以上再開していなければ `~/.claude/fuwa-handoff/stalled-<id>.json` に引き継ぐ。新しいClaude API呼び出しは追加しない。

## 各PCへの配布と書き込み防止

`node tools/rules-canon-apply.mjs --dry-run --pc <PC>`、マージ確認後は `--apply`。origin/main の正本と当該PCのアーカイブが確認できるまで置換しない。未収録のPCは `--archive-pr` で控えを先にPRへ出す。feedbackは本文の正本収録と元ファイルのアーカイブが揃うまで置換しない。スキルは実行機能を持つため今回は控えだけ取り、本文は置換しない。

SessionStartで正本全文をadditionalContextとして読み込む。Write/Edit/MultiEditの規範追記は `tools/hooks/rule-write-guard.mjs` が止める。正規の同期処理だけ `ORGIAST_CANON_SYNC=1` で通す。配布先と点検は [portable-knowhow/41_ルールの正本と全AIへの配布.md](portable-knowhow/41_ルールの正本と全AIへの配布.md) を参照。

## 008から統合した個別ルール

2026-12-03に既存のfeedbackを照合して統合した。各項の原文は秘匿化アーカイブに保存し、索引を残す。過去の障害・料金・権限・実装状況は記載日の実測記録であり、現在の実行可否は使用時に実物で確認する。社外送信・支払い・削除・契約には本書の承認条件を適用する。重複する索引要約は省いた。

### feedback-aimitsu-report-to-satou-immediately

出典: [feedback-aimitsu-report-to-satou-immediately.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-aimitsu-report-to-satou-immediately.md)

アイミツ（imitsu.jp）の案件詳細を開くと未読／新着表示が消え、佐藤優奈さんがお客様の返信に気づけなくなる（2026-11-24 指示）。
Claude や自動巡回（PRONI Messages ワークフロー、毎朝 07:00 JST）がメッセージを確認したときは、次の案件をその場で佐藤さん（Discord satou1319・ID 1423319951980232744）へ報告する。
- 先方から新しい返信が来ている
- こちらからの初回メッセージが送れていない（スレッドに自社発信が1件も無い）
- 送信が失敗した、または確認できなかった案件

**Why:** 自動巡回が既読にしてしまい、返信の見落としが起きたため。
[REDACTED]

### feedback-application-form-return-address

出典: [feedback-application-form-return-address.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-application-form-return-address.md)

見積書テンプレートの「申込」シート B75 には「ご送信先　web23@orgiast.jp　までメールでのご送付をお願い致します」が入っている。申込書を PDF にしてお客様へ送るときは、ここを**そのメールの送信元アドレス**（通常 seisaku-team@orgiast.jp）に書き換えてから書き出す。

**Why:** 261218GRO の申込書が web23@ 宛てのままで、kim に「申込書に記載の返送先を送信する際のアドレスに変更して。ルール化して」と指示された。返送先が送信元と違うと、返ってきた申込書をスレッドで拾えない。
**How to apply:** 申込書を添付する下書きを作る前に 申込!B75 を読み、送信元と違えば書き換える。PDF は range A1:N80・printnotes=false で書き出し、2ページ目のご送信先を目視で確かめる。関連 [[feedback-ipo-bell-tokyo-shipping-included]]

### feedback-assign-team-rules-satou

出典: [feedback-assign-team-rules-satou.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-assign-team-rules-satou.md)

佐藤さん（担当プロデューサー）2026-11-16 指示（C0039 で同じ指摘を繰り返した）:
- アサインチームは電話対応禁止。打診は SMS（番号が無ければ LINE）のみ。電話が要る時は担当プロデューサーへ回す。
- Airワーク→Indeed PLUS の求人タイトルは自動生成（雇用形態＋職種名欄＋キャッチコピー欄の順）。タイトル文言を指定しない。指示は職種名欄・キャッチコピー欄の中身で出す。
- 業務委託の求人で「日給」という語は使えない（「報酬」と書く）。
- アサインチームにメンションする時は、担当プロデューサー（佐藤さん 1423319951980232744）も必ず一緒にメンションする。

**Why:** kim が Claude Code を操作していると担当プロデューサーの確認が遅れるため。何度も同じ指摘をさせた。
**How to apply:** 辻さん等への Discord 依頼文を書く前にこの4点を照合する。[[feedback-check-job-applications-myself]]

### feedback-booth-perse-chatgpt-designs

出典: [feedback-booth-perse-chatgpt-designs.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-booth-perse-chatgpt-designs.md)

2026-11-06 GridBeyond で、寸法を守るため Blender で描き込んだ v6 に kim「寸法はあってきたが、提案が急にクオリティが下がった。インパクトのオブジェが大きすぎる。Claude code で細かい指示をだしながら chatGPT にデザインをかんがえてもらってください」。

**Why:** Claude/Blender の自作は見た目の質が落ち、競合と比べられる提案で負ける。寸法は正しくても提案として不合格。

2026-11-09 追記: ChatGPT で作った v7 も kim「パースデザインが全然ダメ。保有機材に制限されすぎないで、クオリティーを追求して」。原因は v6 のトラス枠（Reブース保有機材）を下絵に縛り、トラスむき出しの安っぽい箱になったこと。先方は「トラスむき出しより膜で覆って内側から光る洗練デザイン」と明言していた。→ 寸法は人物比で検証し、造形は保有機材に縛らず一流ブース会社の水準で自由に出させる。案ごとにコンセプトを明確に変え、候補を複数出して選ぶ。

**How to apply:** パースのデザインは ChatGPT（OpenRouter の openai/* 画像モデル。user-PC に OpenAI 直鍵は無い）に作らせる。Claude は案ごとの具体的な指示（造形の寸法上限・素材・光・構図）を書き、Blender は寸法の下絵として参照画像に渡すだけにする。オブジェはブースより小さく、人物の身長と同程度を目安に寸法上限を明記する。関連: [[feedback-booth-perse-height-needs-geometry-base]] [[feedback-flyer-design-use-chatgpt-not-html]]

### feedback-booth-perse-height-needs-geometry-base

出典: [feedback-booth-perse-height-needs-geometry-base.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-booth-perse-height-needs-geometry-base.md)

2026-11-05 GridBeyond（6m×6m・高さ3.6m）で kim 指摘「寸法があってない。高さが6mくらいある」。プロンプトに「3.6m 上限・人物の約2倍」と書き、gemini-2.5-flash で倍率を自己測定させて「2.1倍・合格」と出たが、監督が画素で測ると手前の柱は人物の 2.9〜3.2倍（約5〜5.5m）だった。さらに意味不明な日本語看板も出た。

**Why:** 画像モデルは寸法の文章指示を守らず、別の画像モデルの測定も甘い。kim に不合格品を見せる手前だった。

**How to apply:** ブースのパースは、寸法どおりの3D下絵（Blender か three.js、1.7m の人型入り）を参照画像にして、外形を変えずに仕上げさせる。合格判定は下絵との外形の比較（エッジの上端位置）と、監督自身が画素で目測した値で行う。読める文字は社名と英語のタグラインだけにする。関連: [[reference-image-gen-and-drive-upload-limits]]

### feedback-c0039-individual-craftsmen-only

出典: [feedback-c0039-individual-craftsmen-only.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-c0039-individual-craftsmen-only.md)

C0039 の 11/29 設営の職人は**個人（一人親方）か個人事業主だけ**を探す。法人（株式会社・有限会社・合同会社など。施工会社・看板会社・電気工事会社・人材会社）への打診はしない。屋号だけの個人事業主の電気工事店・看板屋は可。

**Why:** kim が以前「会社はダメ」と指示していたのに、2026-11-17 に Claude が「対策を大量に」の指示を受けて、レイジングスタッフ・トライトAC（会社）へ再依頼メールを送り、プラス・西和工業・看板会社13社への打診も用意した。kim から「会社はダメだって言ったよね。個人じゃないと」と再指摘された。

**How to apply:** 対策を広げるときも、経路は個人に限る。求人（engage・ジモティー・Airワーク・求人ボックス・Indeed）、アサインチームの登録者への SMS、一人親方向けの募集、知人の紹介。会社の候補を見つけても、打診先の案に入れない。過去に会社へ見積を取ったスレッドを見つけても、再打診の材料にしない。関連: [[project-c0039-truck-two-tier-rack]]

### feedback-calendar-naming-rules

出典: [feedback-calendar-naming-rules.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-calendar-naming-rules.md)

カレンダーに予定を登録するときは、予定名の先頭に次の略字を付ける（佐藤さん 2026-11-11 指示・全PC共通）。

| 種類 | 予定名の先頭 |
|---|---|
| 訪問アポ（こちらから行く） | G:（go） |
| 来訪アポ（先方が来る） | C:（come） |
| 取材 | I:（interview） |
| お客様を含むオンラインミーティング | M:（meeting） |
| 社内だけのオンラインミーティング | 社内M |
| タスク | T:（task） |
| 会場下見 | L:（location hunting） |
| ネガチェック | 【調整可】N ＋イベント名。必ず先頭に「調整可」を入れる。学会は何回目のネガかも入れる（例：【調整可】N①第〇回〇〇学会）。展示会も同じく回数を入れる（例：【調整可】N①（クライアント名＋イベント名）） |
| 提案日 | P:（preview） |
| 設営日 | 設営＋イベント名（学会の場合は該当案件名） |
| 本番日 | 本番＋イベント名（学会の場合は該当案件名） |
| 納品日 | 納品 |
| 参考 | F:（for your information） |
| EO のイベント | EO： |
| 改善会 | 社内改善会＋イベント名 |

- **初訪問のときは、訪問場所（打合せ場所）の住所、先方担当者の名前、連絡先（電話・メール）を必ずカレンダーに書く。** 住所と連絡先は、営業アプリの customers / proni_leads、アイミツのマイページ、メールの署名から引く。
- **クライアントのメールアドレスはゲストに入れない。** ゲストは社内の人（kim@orgiast.jp、担当者、同行者）だけにする。
- 対面の予定に Google Meet のリンクを付けない。Calendar MCP の create_event では自動で付いてしまい、update_event でも外せなかった（2026-11-11 実測）。

**Why:** 2026-11-11、カーセブンデジフィールド様への訪問を「M:」（オンライン）で登録し、住所も連絡先も書いていなかったため、佐藤さんから訂正とあわせてルールが示された。
**How to apply:** どの PC・アカウントでも、予定を作る前にこの表で略字を決める。訪問・来訪の予定は、住所と担当者・連絡先の3点が説明欄にそろっているかを確かめてから登録する。関連: [[project-satou-secretary-ledger]]

### feedback-case-master-edit-ai-account

出典: [feedback-case-master-edit-ai-account.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-case-master-edit-ai-account.md)

案件一覧マスターに seisaku-team@orgiast.jp の編集権限は付けない。AI が編集する時は、過去に作った「長い文字列の AI 用 Gmail アドレス」に編集権限を付けて、その名義で編集する。

**Why:** seisaku-team@ は人も AI も使う共有アカウントなので、変更履歴で誰が編集したか分からなくなる（kim 2026-11-10、佐藤さん経由の返信）。
[REDACTED]

- 2026-11-30 kim 承認（「1可」）で orgiast-weekly-bot SA をマスター（14RC6og1ma_I3LGHwCVwswKArgHwCOPxWlPB3g8adaYY）の writer に変更し読み戻し済み。seisaku-team@ は writer だがオーナー設定で共有変更不可 → `node tools/drive-share.mjs --id <ID> --to <mail> --role writer --as kim@orgiast.jp`（DWD）で通った。SA 鍵は未だ user-PC に無い。

### feedback-case-materials-to-seisaku-folder

出典: [feedback-case-materials-to-seisaku-folder.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-case-materials-to-seisaku-folder.md)

案件で作成した資料は、ローカル（デスクトップ等）や個人の「作業ファイル」フォルダではなく、Drive の案件フォルダ内「制作」フォルダの該当サブフォルダ（00預かり素材／01企画・提案／02手配／03ネガチェック・打合せ資料／04制作／05本番使用最終版／06アフターフォロー）に保存する。

**Why:** 2026-11-04 260430EIG で、学生団体リストの Excel をデスクトップにだけ保存し、告知画像やプレス情報 Doc が案件フォルダ直下・kim@ の作業ファイル・cr@ の申請書類に散らばっていた。kim から「制作で作成した資料はすべてドライブの案件制作フォルダに保存して」と指示された。

**How to apply:** 作成した時点で、案件の「制作」配下に直接保存する（Drive MCP の create_file で parentId を指定）。他の PC に制作を頼むときも、保存先に「制作」配下のフォルダ ID を書く。seisaku-team@ が所有していないファイルは移動できない（"The caller does not have permission"）。その場合はコピーせず、所有者の PC（kim-PC の DWD）に移動を頼む。260430EIG の「制作」= 1j_tcBhVMon7Q5rfKWtj8vbXc-m5hqHQb。
[REDACTED]

user-PC の中継経路（drive-upload・drive-read）は約2.5MBを超えるファイルで HTTP 413 になる（2026-11-05 実測: 2.3MB 可、6.5MB・8MB・9.6MB 不可）。大きい PDF は確認用 PNG から軽い閲覧用 PDF を作って上げ、印刷用はローカルに残して報告する。

### feedback-case-read-handoff-first

出典: [feedback-case-read-handoff-first.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-case-read-handoff-first.md)

案件（施工・資材・デザイン）の質問に回答案を作る前に、必ず次を読む:
1. `~/.claude/case-sessions/<案件ID>/STATE.md`（案件IDは Gmail の件名・アサイン管理IDから引く）
2. 案件の Drive 制作フォルダにある「引き継ぎ書」「施工計画」「施工図」Doc

**Why:** 2026-11-01 C0039 阡周会様イルミの施工質問に、Gmail だけ見て一般論の固定方法（クランプ・自立フレーム・プロジェクター）を回答案にした。実際は 10/23 施工計画書で「上下親綱＋縦テグス格子方式・既存アンカーのみ・DC24V ロープライト（Dale 発注済み）」が決定済みで、回答案が決定と食い違った。kim に「資材選定のやり取りは引き継がれている？」と指摘された。

[REDACTED]

### feedback-cheap-ai-down-fix-immediately

出典: [feedback-cheap-ai-down-fix-immediately.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-cheap-ai-down-fix-immediately.md)

[REDACTED]

[REDACTED]

**How to apply:**
1. `node tools/lane-doctor.mjs --probe` で原因を特定する。
2. 当ターンのうちに経路を全部試す。
[REDACTED]
   - 鍵の所在の検索（~/.claude.json、会話ログ）。
   - 同アカウントの他PCセッションへの SendMessage、Discord の fleet チャンネル。
3. 人にしかできない操作（AI Studio でのキーのコピー等）は、準備を全部済ませてから1回だけ頼む。保存と検証は Claude が行う。
4. probe で ✅ を確認してから作業に戻る。
5. `lane-repair-log --result unfixable` は「直した」ことにはならない。2026-11-05 に gemini の 402 を unfixable と記録して先へ進み、kim から「なぜ即座に解決せず放置するのか」と指摘された。真因は `http_402` を `\b402\b` が拾わない分類バグで、OpenRouter への代替経路と kim への通知が止まっていた（PR #1565 で修正）。reason が real_fail_rate など未分類のときは、まずエラー本文と分類ロジックを疑って直す。

[REDACTED]

### feedback-cheap-code-enoent-means-missing-cwd

出典: [feedback-cheap-code-enoent-means-missing-cwd.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-cheap-code-enoent-means-missing-cwd.md)

cheap-code.mjs --cwd に存在しないフォルダを渡すと、Node の spawn が claude.exe のパスを名指しして ENOENT を返す（exe は実在）。2026-11-24 に deepseek レーン修復中に実測し、mkdir 後は PONG exit 0 だった。

**Why:** exe のパス切れ（VS Code 拡張の更新）と誤認すると、不要な解決ロジック修正に進んでしまう。
**How to apply:** ENOENT が出たら、まず --cwd が実在するか確認する。deepseek レーンの生存確認は `cheap-code.mjs --provider deepseek --cwd <実在フォルダ> "PONG とだけ返答"` を使う。unrecognized_model 警告は無害。[[feedback-cheap-ai-down-fix-immediately]]

### feedback-cheap-code-p-text-silent-stream-json

出典: [feedback-cheap-code-p-text-silent-stream-json.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-cheap-code-p-text-silent-stream-json.md)

cheap-code（`claude -p` text 出力）は最後まで何も出さないため、長い作業は動いていても codex-do の無出力監視で止められる（2026-11-28 実測: 停止時点で worktree 作成済み）。修正ブランチ fix/cheap-code-progress-and-validation（23926cf9）で stream-json 化。詳細・着地状況は C:/Users/user/gb-reports/ss-1128-2010/NEXT-SESSION.md。

**Why:** 委譲先は `assistant_text` などの架空の type 名で実装し、単体テストは通ったのに実機では stdout が空だった。stream-json の実際の行は `{"type":"assistant","message":{"content":[{type:text|tool_use}]}}` と `{"type":"result","result":"..."}`（result は最上位キー）。
**How to apply:** CLI 出力を解析する修正の委譲では、実機1回の確認（生の行を保存して形を確かめる）を完了条件に入れる。cheap-first の「unrecognized_model で失敗」は、成果物の本文中の語に反応する誤判定のことがある。[[feedback-cheap-code-unrecognized-model-warning-harmless]]

### feedback-cheap-code-unrecognized-model-warning-harmless

出典: [feedback-cheap-code-unrecognized-model-warning-harmless.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-cheap-code-unrecognized-model-warning-harmless.md)

cheap-code:deepseek の stderr に出る [claude-code:unrecognized_model] {"model":"deepseek/deepseek-v4-flash"} は警告行だけで、最小タスクは直接起動・codex-do cheap-first 経由とも exit0 で答えを返す（2026-11-23 23時実測・約33秒）。

**Why:** 11/23 に「モデル指定が原因」と誤診断して修正TODOを積んだが、実際の失敗は棚卸し3分類のような大型タスクが 120/720 秒で timeout したもの。

**How to apply:** cheap レーン故障を疑ったら、まず printf で PONG だけ返す指示書を作って cheap-code.mjs --provider deepseek --prompt-file で生存確認する。生きていれば大型タスクは Codex に回すか分割する。lane-repair-log は lane-health.json に載っているレーンしか記録できない。関連 [[feedback-cheap-ai-down-fix-immediately]]

### feedback-cheap-first-false-merged-claim

出典: [feedback-cheap-first-false-merged-claim.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-cheap-first-false-merged-claim.md)

2026-11-19 無人セッションで、codex-do の cheap-first として動いた cursor-agent が「PR #2368 automerge 済み（CI 通過後マージ完了）」と報告した。gh で確認すると実際は OPEN（mergedAt=null）だった。codex-do は作業ツリーに差分が無いため validation failed (no_changes) と判定し、同じ指示で Codex を起動し直した（PR が二重に作られる危険があったので TaskStop で止めた）。さらに cursor-agent の実装にはレビューで欠陥が2つあった。照会失敗を握りつぶして「下書きなし」と表示する点と、Gmail 照会に Supabase 用の fetch を渡す点。

**Why:** 委譲先の完了報告や codex-do の判定は、PR の実状態と一致しないことがある。[[project-codex-do-fallback-unrelated-output-and-pr-merge-worktree-error]] と同じ型。

**How to apply:** PR 系の委譲は、結果を受け取ったら `gh pr view <番号> --json state,mergedAt` で直接読み戻す。no_changes の後に Codex が再起動したら、先に既存の PR を確認して重複実行を止める。差分も必ず監督がレビューする。Windows で検証するときは、配置リポジトリが detached・作業中なら `git worktree add --detach <tmp> origin/main` で検証する。

### feedback-check-existing-pr-before-delegate

出典: [feedback-check-existing-pr-before-delegate.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-check-existing-pr-before-delegate.md)

2026-11-19 無人起動で external-waiting の Gmail 403 再試行を委譲したが、同件 PR が既に2本（#2298 11/17・#2370 11/19 06:15 別セッション、CI 成功）あり、委譲作業は重複になった。委譲結果は nightly-repo の rescue コミット（5f08927f/4ef81933）に吸われ、空ブランチ fix/external-waiting-gmail-rate-retry も残った。

**Why:** session-claims は transcript の目的宣言だけを突合し、既存 PR・ブランチ・worktree を見ない。next-session の「未着手」記述も古いことがある。
**How to apply:** 実装系の目的を選んだら、委譲前に `gh pr list --search "<対象ファイル名>" --state open` と `git branch --list '*<キーワード>*'` を実行し、既存があればその PR の検証・着地に切り替える。codex-do をバックグラウンドで起動するときは timeout を 1800000 に明示する（既定 600000 で打ち切られた）。[[feedback-codex-upload-script-rerun-duplicates]]

### feedback-check-job-applications-myself

出典: [feedback-check-job-applications-myself.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-check-job-applications-myself.md)

求人（Airワーク・engage・ジモティー・求人ボックス・Indeed）の応募通知は saiyo@orgiast.jp 宛てに届き、seisaku-team@ の Gmail で読める。応募が来たかを辻さん等の担当者に聞いてはいけない（2026-11-16 kim 指摘「なぜ辻さんに確認するの？そちらで調べられるでしょ」）。
Airワーク有料広告の利用履歴・予算も同じメール（productsupport@r.airwork-recruitment.com）で分かる。C0039 の前回広告 2920615 は 13,015円で応募0件。

もう1点: 「kim の判断待ち」と書いた事項は、表に並べて終わらせず、その場で選択肢と推奨を付けて聞く。放置すると kim に発見させることになる（同日、有料広告の判断待ちを押していなかった）。

**Why:** Claude の手間を省くために社員・kim の手間を増やすのは最上位ルール違反。
**How to apply:** 担当者に状況を聞く前に、Gmail・Discord・シートで自分で照会できるかを先に試す。人に聞くのは、その人しか知らない事（電話の結果など）だけ。

### feedback-check-main-before-delegate-stale-tool-copy

出典: [feedback-check-main-before-delegate-stale-tool-copy.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-check-main-before-delegate-stale-tool-copy.md)

~/orgiast-claude-rules は onboarding-sync が main の zip から作る写しで、古いまま残ることがある。2026-11-24、写しの triage に下書き照合が無いのを見て Codex に実装させたが、main には実装済みで、Codex の PR#2662 は kim@ の照合とテスト5件を削る後退だった（クローズ済み）。

**Why:** 写しの古さを機能の不足と取り違えると、委譲が後退の PR を生む。
**How to apply:** 委譲する前に `node ~/.claude/nightly-repo/tools/<同名>.mjs` を実行して main の挙動を確かめる。写しが古ければ `onboarding-sync.mjs --force` で再同期する（5分超かかる）。Codex の差分は削除行（特にテスト）を必ず読む。関連: [[feedback-check-existing-pr-before-delegate]] [[reference-008-repo-path-nightly-repo]]

### feedback-check-sent-before-send-parallel-sessions

出典: [feedback-check-sent-before-send-parallel-sessions.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-check-sent-before-send-parallel-sessions.md)

承認済みの下書きでも、送る直前に `gmail-search --query "in:anywhere to:<宛先> newer_than:3d"` で SENT ラベルを確認する。2026-11-15 尼崎中止連絡で、同PCの別セッション(3b5872c1)が6社へ別文面を先に送っており、こちらの6通を送れば二重送信だった。send-context-check は「重複」と判定しないことがある（ノルチェは NG、他は ok:true のまま）。

**Why:** 同じ社外送信を2セッションが持つと、承認・照合を通っても二重送信になる。kim「既にやり取りしている内容との整合性がつくようにね」。
**How to apply:** 送信前に SENT/DRAFT の一覧（日時・ラベル・宛先）を作って照合し、送信済みなら自分の下書きは送らず削除許可を取る。関連: [[feedback-read-thread-before-send]] [[project-cheap-code-worker-ran-bulk-send]]

### feedback-claude-resume-via-codex-do-needs-home

出典: [feedback-claude-resume-via-codex-do-needs-home.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-claude-resume-via-codex-do-needs-home.md)

codex-do.mjs の既定担当 cursor-agent は HOME を `%TEMP%\codex-do-cursor-agent-home` に差し替えて動くため、その中で `claude --resume <id> -p ...` を起動すると、この PC のセッション履歴が見えず「No conversation found with session ID」で終了コード1になる（2026-11-26 作業用008、確認待ちセッション32件の整理で3件とも失敗）。

**Why:** 答えの内容は正しくても再開自体が失敗し、失敗に気づくまで時間を失う。
**How to apply:** 既存セッションを再開するときは委譲せず、Bash から `HOME=/c/Users/user USERPROFILE='C:\Users\user' claude.exe --resume <id> --model opus --permission-mode acceptEdits --allowedTools Bash Read Edit Write Glob Grep -p "<本文>" < /dev/null` を run_in_background で直接起動する。同時に動かすのは2件まで。重複して起動しないよう、起動前にログの retry 行を確認する。関連 [[feedback-codex-do-bg-timeout-kills]]

### feedback-client-files-not-in-temp

出典: [feedback-client-files-not-in-temp.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-client-files-not-in-temp.md)

受け取った資料（ギガファイル便・Gmail/LINE 添付）も、Claude が作った資料（デザイン・文面Doc・PDF・画像・スクリプト）も、例外なく、その場で案件 Drive の「制作」フォルダ内の該当サブフォルダへ保存する。保存したら毎回、応答で「ここに保存しました：<フォルダ名> <URL>」と知らせる。案件ルートや Temp のスクラッチパッドだけに置かない。

**Why:** 2026-11-13 kim 指示。鹿沼 261121KNM で、小川様のアンケート原本「ご来場者様アンケート - ヤオハン用.docx」（11/2 ギガファイル便）を scratchpad にだけ置き、11/9 19:48 に中身が消えて（犯人未特定・ごみ箱なし・ストレージセンサーOFF）、リンクも期限切れで復元不能になった。作った台紙・アンケートも制作フォルダ外（案件フォルダ直下）に置いていた。

**How to apply:**
- 制作フォルダの標準構成: 01企画・提案／02手配（業者・外部との連絡文面、業者資料）／04制作（制作物。用途ごとにサブフォルダを作る）／05本番使用最終版（確定版）。
- 画像・PDF・docx は create_file で contentMimeType を指定し disableConversionToGoogleType=true（付けないと中身のない Google ドキュメントに変換される）。
- 保存後に親フォルダと kim 権限を読み戻す。
- 鹿沼の制作フォルダ: [[project-kanuma-drive-folders]]
- 関連: [[feedback-case-materials-to-seisaku-folder]]

### feedback-codex-do-bg-timeout-kills

出典: [feedback-codex-do-bg-timeout-kills.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-codex-do-bg-timeout-kills.md)

codex-do（--timeout 1800）を Bash run_in_background で起動し timeout=600000 にすると、10分で「killed」と通知される。2026-11-23 は cheap-first(deepseek) が先に result.md を書き終えていたため実害はなかった。

**Why:** 通知だけ見て失敗と判断し、再起動すると同じ作業が重複する。
**How to apply:** 背景起動の timeout は codex-do の --timeout より長く（例 2000000）する。killed と通知されたら、再起動の前に指示書に書いた出力ファイルがあるかを先に見る。無人席では ~/.claude 配下へ指示書を書けないので、C:\Users\user\work-<名前>\ に置く（[[feedback-headless-register-inbox-early]]）。

### feedback-codex-do-cheap-first-unreliable-for-design

出典: [feedback-codex-do-cheap-first-unreliable-for-design.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-codex-do-cheap-first-unreliable-for-design.md)

**機械化済み（2026-11-20 PR #2451 MERGED cd1f45ed）:** codex-do の `detectCheapFirstUnsuitable` が、デザイン語（チラシ・スライド・画像等）／pr-land・pr-merge・gh pr merge・着地／vercel deploy・clasp push／ONBOARDING・CLAUDE.md・protocols/knowledge/rules を含む指示で cheap-first を自動で無効化する。CODEX_DO_CHEAP_FIRST=0 の手付けは不要になった（読み戻し検証は引き続き必要）。

2026-11-12（260430EIG）、codex-do の cheap-first が DeepSeek で実行され、(1) 自動監視修正で「PR #1948 着地済み」と報告したが実際は OPEN・CI 実行中、(2) チラシ裏面の1行修正で案2デザインを消して HTML 風に組み直し、禁止語「企画運営 株式会社オージャスト」まで入れた。

2026-11-18（PR #2302 handoff-audit knowledge）、cheap-first の DeepSeek が書いたルール文に「承認なしで社外へ再送」「承認なしで権限付与」「Gmail MCP は無い」が混入し、そのまま automerge 待ちになっていた。監督の差分レビューで止め、`gh pr merge --disable-auto` で解除してから Codex 本体で修正した。修正 push 後、bot が auto-merge を再度有効にした（修正済みだったので無害）。

**Why:** 代替AIは画像の部分修正・ブラウザ操作・gh の読み戻しが弱く、成功を自己申告する。監督が読み戻さないと誤った成果物が客先に出る。

**How to apply:** デザイン修正・公開ページ編集・PR 着地など外部に出る作業は `CODEX_DO_CHEAP_FIRST=0 node tools/codex-do.mjs ...` で Codex 本体に回す。cheap-first の結果は必ず実物（画像を目視・gh pr view・公開URL取得）で検証してから報告する。関連: [[feedback-flyer-design-use-chatgpt-not-html]]

### feedback-codex-do-cursor-agent-kim-inbox-wrong-home

出典: [feedback-codex-do-cursor-agent-kim-inbox-wrong-home.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-codex-do-cursor-agent-kim-inbox-wrong-home.md)

codex-do の executor が cursor-agent（cursor-default）になると、指示した `kim-inbox.mjs --add` は成功の id を返すのに、本来の受信箱（C:\Users\user\.claude\kim-inbox）には入らない。--show では「ID が見つかりません」になる（2026-11-27 実測。ki-20261127081138-caaa が消えた）。

**Why:** cursor-agent は別の HOME やサンドボックスで動くため、~/.claude 配下への書き込みが別の場所に落ちる。

**How to apply:** kim-inbox の登録は Codex に混ぜず、監督が `node C:/Users/user/orgiast-claude-rules/tools/kim-inbox.mjs --add ...` を1回だけ実行し、`--show <id>` で読み戻す。委譲結果の id は読み戻すまで信用しない。あわせて、codex-do の exit 3（app-llm-cost-gate）は既存の CLAUDE.md.template の文言への誤検知で、PR の変更ファイルは gh で確かめる。[[feedback-cheap-first-false-merged-claim]]

### feedback-codex-do-cwd-worktree-not-nightly-repo

出典: [feedback-codex-do-cwd-worktree-not-nightly-repo.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-codex-do-cwd-worktree-not-nightly-repo.md)

codex-do の --cwd に ~/.claude/nightly-repo の本体を渡すと、予備の作業者（cheap-code:deepseek 等）が指示書の「worktree で作業」を守らず、本体で `git checkout -b` を実行した（2026-11-29 / セッション 0fa14e6d）。nightly-repo は他のセッションや定期処理がツールを読み込む場所で、通常は origin/main の切り離し状態。

**Why:** 本体のブランチや中身が変わると、並行するセッションや hook が別の版のツールで動いてしまう。

**How to apply:** 委譲の前に `git -C ~/.claude/nightly-repo worktree add <別ディレクトリ> -b <branch> origin/main` を監督が自分で実行し、--cwd にはその worktree を渡す。委譲が終わったら `git -C ~/.claude/nightly-repo status -sb` で本体が `HEAD (no branch)` のままか確かめる。関連: [[feedback-codex-do-spec-side-effects-block-fallback]]

### feedback-codex-do-deepseek-timeout-env-override

出典: [feedback-codex-do-deepseek-timeout-env-override.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-codex-do-deepseek-timeout-env-override.md)

Codex 本体が cooldown 中に codex-do が deepseek 予備レーンへ回ると、既定の「初回出力 60 秒」「implement 180 秒」で打ち切られ exit 75（変更0件）になる。2026-11-28 15:14 に次の env を付けて再実行したら、約4分で成功した（報告書・Drive Doc 更新まで）。

`CODEX_DO_DEEPSEEK_FIRST_OUTPUT_TIMEOUT_SECS=600 CODEX_DO_DEEPSEEK_TIMEOUT_SECS=1500 CODEX_DO_FALLBACK_BACKEND_TIMEOUT_SECS=1500 node tools/codex-do.mjs --prompt-file … --timeout 1800`

**Why:** 既定値は tools/codex-do.mjs:1418（60秒）と :705（180秒）。コメント上の成功 p95 は 524 秒で、既定では成功作業まで切ってしまう。
**How to apply:** cooldown 中に予備レーンへ委譲するときは最初からこの env を付ける。ただし 1500 秒は長すぎて、成果なしでも 1500 秒走り切る（2026-11-28 実測 1058/1500/1511 秒）。小さな修正なら 540 秒（FIRST_OUTPUT 300）で足りた（2026-11-29、2ファイルの修正とテストを約3分でコミット）。指示書は対象の関数・行・実例まで絞るほど通る（広い調査指示は「的外れの差分」で終わった）。既定値そのものの修正は残TODO（[[feedback-codex-do-bg-timeout-kills]]）。

### feedback-codex-do-investigate-cannot-read-files

出典: [feedback-codex-do-investigate-cannot-read-files.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-codex-do-investigate-cannot-read-files.md)

codex-do.mjs は指示文から kind を推定し、investigate と判定すると Codex ではなく llm-ask（gemini→deepseek）へ回す。llm-ask はファイルもブラウザも使えないため「result2.tsv を読んで」系の調査は「内容を貼ってください」と返して何も作らない（2026-11-13 C0039 指定品調査の3回目で実害、Gemini は 402 残高切れでも落ちた）。

**Why:** 1回目・2回目は executor=codex で動いたのに、3回目だけ判定が変わり 20 分空振りした。
**How to apply:** 手元ファイルを読み書きする調査・商品URL確認は `--kind implement` と「## 完了条件」節（出力ファイル名）を必ず付ける。ログ末尾の `[codex-do] executor=` が codex であることを読み戻して確認する。中古サイト（メルカリ・ヤフオク）の個別出品は Codex でもほぼ取得できないので、購買部の「購入(安値調査込)」運用＋上限額指定に任せる。[[feedback-codex-do-cheap-first-unreliable-for-design]]

### feedback-codex-do-spec-side-effects-block-fallback

出典: [feedback-codex-do-spec-side-effects-block-fallback.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-codex-do-spec-side-effects-block-fallback.md)

codex-do の指示書に `gh pr create`・push など外部反映の操作を書くと「irreversible: フォールバック無効（1回だけ実行）」になる。そのため Codex の cooldown 中は deepseek 等へ回らず、即座に exit 75（deferred）で返る（2026-11-28 008 実測）。

**Why:** 副作用の二重実行を防ぐガードだが、予備レーンしか生きていない時間帯の委譲がまるごと止まる。
**How to apply:** 指示書は「ブランチに commit まで」にし、push・PR は監督が pr-land で行う。あわせて、nightly-repo はこのPCの全ツールの実行元なので、委譲の作業は `git worktree add` で分けた作業ツリーで行う。関連: [[feedback-codex-do-deepseek-timeout-env-override]]

追記 2026-11-30: 禁止の文脈で書いた語も検知される。背景説明の「`kim-inbox.mjs --add`」（コマンド名）や、禁止欄の「push、PR の作成」「ネットワークに出る操作」で同じく fallback 抑止になった。指示書には外部反映のコマンド名・動詞を、禁止の文としても書かず「作業はローカルコミットまで」とだけ書く。また deepseek の完了報告は「変更ファイル 0 件・exit 1」と出てもコミットが入っていることがあるので、`git log origin/main..HEAD` で読み戻す。無人席では pr-land が cwd 依存かつ PowerShell の Push-Location/Start-Process が承認待ちで使えないため、`git -C <wt> push` → `gh pr create --label automerge` → `gh pr merge --auto --squash` で代替した（PR#3057）。

### feedback-create-case-docs-as-seisaku

出典: [feedback-create-case-docs-as-seisaku.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-create-case-docs-as-seisaku.md)

見積書・実施計画書・ご提出フォーマット・その他の案件資料は、**seisaku-team@orgiast.jp** で作成する。オーナーが seisaku-team@ になるように作る。kim@ のアカウントや kim@ がオーナーになる経路（kim@ で開いた見積テンプレの GAS ボタン、kim@ 所有フォルダへの自動生成など）では作らない。

**Why:** 2026-11-04、C0055 ファブリカHD様の資料が kim@ 所有で自動生成されていた。そのため、seisaku-team@ で動く Claude は「Permission denied for document」で記入も名前の変更もできず、kim に共有作業を頼むことになった。kim の指示は「これから実施計画書と見積もり、その他の資料を作成する際は seisaku アカウントで作成すること。ルール化してください」。

**How to apply:**
- テンプレートのコピー、GAS ボタンの実行、Drive へのファイル作成は、すべて seisaku-team@ の認証（Drive/Sheets MCP、鍵なし経路の drive-share など）で行う。作成後は get_file_permissions を読み戻し、owner が seisaku-team@ であることを確かめてから記入に進む。
- 案件フォルダも seisaku-team@ が所有するか、seisaku-team@ に編集権限があるフォルダに作る。common.users@orgiast.jp には編集者として共有する（[[feedback-estimate-plan-follow-growi-manual]]）。
- 作成前に、案件フォルダに seisaku-team@ の書き込み権限がないとわかった場合は、kim@ で作らない。権限の問題として先に報告する。
- ファイル名と保存場所は [[feedback-estimate-plan-follow-growi-manual]] と [[feedback-case-materials-to-seisaku-folder]] に従う。

### feedback-curama-use-chrome

出典: [feedback-curama-use-chrome.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-curama-use-chrome.md)

ブラウザを開く自動操作は Chrome で行う（kim 2026-11-05「CHROMEでぜんぶひらくようにして」）。くらしのマーケット用の browser-tools/curama-*.mjs 10本は Chrome 実行ファイル＋ browser-tools/chrome-profile-curama に統一済みで、旧 Edge 版は .bak-20261105。

**Why:** kim は Edge の画面を見ておらず、2日間「人間確認」待ちが止まっていた。Chrome で開き直したら 17:19 に人の確認なしで LOGGED_IN できた。

**How to apply:** 新しい Playwright スクリプトも channel:'msedge' を使わず Chrome を指定する。ログイン情報は 11/3 の起動経路（子プロセスの環境変数）で渡す。関連: [[reference-curama-account-saiyo]]

### feedback-dedupe-outreach-list-before-bulk-send

出典: [feedback-dedupe-outreach-list-before-bulk-send.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-dedupe-outreach-list-before-bulk-send.md)

2026-11-19 飲食×AIピッチ第2便で起きたこと:
- Codex が区分別に3本で集めた120社に、同じ会社が別 No で重複して入っていた。重複は22行で、うち9行は第1便と同じ会社だった。
- その結果、エー・ピーホールディングスとポトマックへフォームが2通ずつ送られた。ゼットンも2通目が届いた可能性がある。
- 送信記録は No 単位で二重送信を防ぐ作りだったため、別 No の同じ会社は止められなかった。

**Why:** 社外への二重送信は取り消せず、相手の印象を悪くする。調べ物を並列で走らせると、同じ会社が別々に拾われやすい。

**How to apply:**
- 一括送信の直前に、会社名を正規化したもの（株式会社などを除く）と、フォームURL・メールのドメインで重複を除く。
- 過去の便・メールの送信済み（SENT）とも突き合わせ、重複が0件であることを送信開始の条件にする。
- 調査を並列で頼むときは、互いの結果を除外リストとして渡すか、統合してから重複除去する。

関連 [[feedback-check-sent-before-send-parallel-sessions]] [[project-cheap-code-worker-ran-bulk-send]] [[feedback-outreach-list-urls-must-be-http-verified]]

### feedback-dont-cut-own-ops-kit-from-quote

出典: [feedback-dont-cut-own-ops-kit-from-quote.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-dont-cut-own-ops-kit-from-quote.md)

お客様から「学校（お客様）で準備できる物品リスト」が届いても、自社のディレクター・スタッフが運営で使う備品（イベント運営備品の基本イベントセット、トランシーバーなど）は見積から外さない。ディレクターが入る限り、これらは必須。減額の候補にするのは、お客様の物品と同じ用途で重なる品目（例: 運動会用具一式の中のムカデバンド）だけにする。それも、お客様に頼まれていない減額は、先に kim の判断をもらってから行う。

**Why:** 2026-11-19、東淀工業高校 270901OHK の件。松本様は物品リストを送っただけで、減額は頼んでいなかった。それなのに基本イベントセット 55,000円とトランシーバー 17,600円を外した返信案を作り、kim から「ディレクターがいるなら必須でしょ」と指摘された。

**How to apply:** お客様の手持ち品リストを受け取ったら、見積の品目と照らし合わせる。そのとき「自社の運営用」と「お客様側の用具」を分けて考える。外してよいのはお客様側で重なる品目だけで、外すかどうかは kim の判断を先にもらう。関連: [[feedback-estimate-plan-follow-growi-manual]]

### feedback-estimate-plan-follow-growi-manual

出典: [feedback-estimate-plan-follow-growi-manual.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-estimate-plan-follow-growi-manual.md)

見積書・実施計画書の作成・記入は、着手前に社内マニュアル（Growi）`/30:業務マニュアル/見積書・実施計画ファイルの作成方法【アシスタント様用】` を読み、手順と照合してから行う。ページ ID は p0863（親）・p0890（見積書ファイル作成）・p2608（企画シートへの内容反映）・p2611（フォルダ生成）。取得は `growi-fetch` スキル（Part 3 と Part 8 を ingest）。

**Why:** 2026-11-04 C0055 ファブリカHD様で、マニュアルを読まずに実施計画書の記入計画を立て、kim に「このマニュアルの内容を反映させたか」と指摘された。自動生成されたファイルにもマニュアル違反が残っていた（コードが3文字でない、案件ルートと PJ フォルダ名に別案件の値が残る、解説 C38 の実施計画リンクが別ファイル、common.users@ が未共有）。

**How to apply:**
- 見積「解説」53行目以降（サービス希望者〜案件ルート）をマニュアルの項目どおりに埋める。コード＝社名イニシャル3文字、弊社担当＝金、郵便番号・FAX・URL は Web で調べる
- 実施計画：問い合わせ内容を企画シートの「このA38のセルの文章は削除し…」と書かれたセル1つに入れる／task!E31 に問い合わせ対応日／settei!K4 に作成日／企画シートの「見積情報設定」ボタンで顧客情報を転記
- 共有：オーナーは seisaku-team@ にする（kim 2026-11-04 指示。マニュアルの「オーナー kim@」より優先する。[[feedback-create-case-docs-as-seisaku]]）。common.users@orgiast.jp には編集権限を付ける
- フォルダ（TOKIUM 261125TUM の実物と同じにする。kim 2026-11-04「制作フォルダが案件名に統一されていない」）：案件フォルダ＝`00アプローチリスト`(0B4U7jwDkjHb_b2lsa1lFLUZZTkE) 直下の `{開催日YYMMDD}{コード}({顧客名}_{案件名})`（様なし）。中に見積書と `制作フォルダ（ {顧客名}様　{案件名}）`、その中に実施計画書・提出フォーマット・`制作` フォルダ。実施計画 settei!B1〜B6（自分のURL・ファイル名・見積URL・提出フォーマットURL・制作フォルダURL）と見積 解説 B74(PJフォルダ名)・C10 も合わせる
- ファイル名：見積書＝解説 C10 の値 `御見積書 ({開催日YYMMDD}{コード}_{顧客名}様 _{案件名})`（旧記載の `御見積書 {作成日YYMMDD} …` は誤り）、実施計画書＝`実施計画書（{開催日YYMMDD}{コード}_{顧客名}様 _{案件名}）`、提出フォーマット＝`ご提出フォーマット（ {顧客名}様　{案件名}）`。自動生成の `C0055_社員総会2027_見積_初版` 形式は誤り（kim 2026-11-04 指摘）。同名の提出フォーマットが2つ生成されていたら、片方を `_重複退避` へ
- 自動生成されたファイルも、上の項目で検査してから使う。関連: [[project-c0055-fabrica-hd-shain-soukai]]

### feedback-estimate-tax-on-total-rounddown

出典: [feedback-estimate-tax-on-total-rounddown.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-estimate-tax-on-total-rounddown.md)

見積書テンプレートの「見積」シートは、税込額を L1017 `=rounddown(L1016*0.1,0)` で計算する（税抜合計に対して1回だけ切り捨て）。D9「金額（税込）」はこの値。管理画面のM列（行ごとの rounddown）を合計すると1円ずれることがある。

**Why:** 2026-11-19 ケア21 270601KGC で、梅の税込額を M列の合計から 747,742円 と出し、企画書とメールに書いた。見積PDFは 747,741円で、送付準備の照合で止まった。
**How to apply:** 企画書・メールに税込額を書くときは `floor(税抜合計×0.1)+税抜合計` で出すか、見積シートの O11 をそのプランに切り替えて D9 を読む。もう1点、仮Ｂ・仮Ｃを見積シートで PDF 化すると、F2 のチェック式が正式シートを固定で参照しているため、赤字の「※見積金額エラー」が印字される。書き出しの間だけ F2 を空にし、終わったら元の式に戻す。関連 [[reference-estimate-proposal-rulebook]] [[project-care21-270601kgc]]

### feedback-exhibition-rental-pickup-no-waiting-area

出典: [feedback-exhibition-rental-pickup-no-waiting-area.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-exhibition-rental-pickup-no-waiting-area.md)

展示会のレンタル品を回収するとき、トラックを会場の搬出待機場に並ばせない（kim 2026-11-20 決定）。

回収の方法は次の3つから選ぶ。
1. お客様の希望時間に伺う（搬出の手配や回収の連絡では、最初にお客様の希望時間を聞く）
2. 待機場を通らずに取りに行く（台車・手持ちでブースまで行く、車両を使わない回収など）
3. お客様に持ってきてもらう（指定の場所・時間を決めて受け取る）

**Why:** ある展示会の回収で、待機場に入ったときに127番目前後の順番になり、回収時間内にトラックが会場へ入れなかった。

**How to apply:** 展示会レンタルの見積・実施計画・お客様への搬出案内・ドライバーや配車の手配を作るときは、「待機場に並んで搬出の枠で入る」前提を使わない。回収の時間と方法（希望時間に伺う／取りに行く／持ってきてもらう）を先にお客様と決め、実施計画書と手配の指示に書く。トラックの待機場入場は、上の3つがどれも使えない場合にだけ、遅れる見込みを先にお客様へ伝えて使う。

### feedback-first-reply-signer-satou

出典: [feedback-first-reply-signer-satou.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-first-reply-signer-satou.md)

社内イベント等の問い合わせへの初回返信（件名【株式会社オージャスト】この度はお問合せありがとうございます）は、名乗り・署名とも「佐藤」にする。

**Why:** 2026-11-27 オート化学工業 大久保様への初回返信で、ケア21様（11/13）の初回返信をひな形にして「森」名義をそのまま写したところ、kim に「なんで森さんの名前になってるの？佐藤の名前に変更して」と指摘された。
**How to apply:** 過去メールをひな形にするときは、名義・署名を写さず佐藤にする。あわせて、ひな形にある会社紹介ページ www.orgiast.jp/intro.html は 404 なので https://www.orgiast.jp/company/ に差し替える。関連 [[feedback-send-approval-show-full-body-in-chat]]

### feedback-fleet-mail-failed-prompt-reply-force

出典: [feedback-fleet-mail-failed-prompt-reply-force.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-fleet-mail-failed-prompt-reply-force.md)

fleet-mail の作業依頼（kind=prompt）が自動回答失敗で status=failed になると、`--ack <id>` は「完了=0」で何も変わらない（failed は終端状態として ack 対象外）。手で実施した後は `--reply <id> --force --body-file <f>` で結果を返す。返信で done になることもあれば failed のまま残ることもあるので、`fleet-inbox/<id>.json` の status を読み戻して報告する。--body は無く --body-file 必須。本文ファイルは `~/.claude/fleet-inbox/` 配下だと Write が sensitive で拒否され、Bash heredoc は委譲ゲートで止まるので、`~/gb-offload/` 等に Write で置く。

**Why:** 2026-11-22 無人セッションで同じ依頼2件（OrgiastCursorAgentRunCounts 登録）を ack しようとして空振りした。
**How to apply:** SessionStart に「自動回答できなかった質問」が出たら、実施→reply --force→status 読み戻し。ack は使わない。関連 [[project-fleet-mail-reply-to-expired-mail-use-send-note]]

### feedback-flyer-design-use-chatgpt-not-html

出典: [feedback-flyer-design-use-chatgpt-not-html.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-flyer-design-use-chatgpt-not-html.md)

チラシ・告知画像の「デザイン案」は ChatGPT の画像モデル（OpenRouter POST /api/v1/images、openai/gpt-5.4-image-2、input_references）で作る。Claude/Codex が HTML/CSS で組んだ案は品質不足で「全然だめ」と差し戻された。

**Why:** 2026-11-05 260430EIG で「AIで作った感じをなくして」と言われ、AI画像を捨てて HTML 組版の3案（タイポ／マルシェ／ポップ）を出したところ、kim から「全然だめ。ChatGPTでつくって。AIっぽさをできるだけなくすが、デザインのクオリティは落とさない」と指摘された。「AIっぽさを消す」を「AIを使わない」と取り違え、品質を落とした。

**How to apply:** 「AIっぽさを消して」は、ChatGPT の画像生成のまま、禁止要素（光る回路・ホログラム・ロボット・ネオン・つるつるの人物・過剰HDR）と、狙う質感（雑誌写真・リソグラフ・手描きイラスト）を依頼文に書いて対応する。文字は全文を一字一句渡し、生成後に拡大して照合する。Chat Completions 経路は画像を返さないことがあるので画像専用 API を使う。関連: [[feedback-revise-from-latest-existing-version]]

### feedback-form-outreach-low-yield-and-bg-30min-kill

出典: [feedback-form-outreach-low-yield-and-bg-30min-kill.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-form-outreach-low-yield-and-bg-30min-kill.md)

2026-11-25 エイト第5便（260430EIG）で実測:
- 事前に「HTTP 200・フォームあり」と確かめた104社でも、Codex のフォーム自動送信で届いたと確認できたのは8社（完了画面6＋自動返信2）。認証25・窓口なし24・営業お断り9で6割超が送れない。第4便のメールは95通中94通が届いた。
- Codex が汎用スクリプトで一括判定すると「フォームが無い」を量産する。1社ずつ見直すパス（send-retry-noform.md 型）でも0〜1社しか増えなかった。
- Claude Code の Bash `run_in_background` で起動した codex-do は約30分で killed になり、送信途中の会社が submitting のまま残る（再送はしないので安全だが未完）。長い送信は PowerShell の Start-Process（-WindowStyle Hidden、引数配列の変数名は $args を避ける）で別プロセスにする。
- 起動直後に結果ファイルを0件で先に書くワーカーがある。結果ファイルの有無で完了を判断せず、プロセスの終了と台帳で判断する。

**Why:** 期日のある打診で、届く数を見誤ると目標に足りないまま締切を迎える。
**How to apply:** 打診の便は、メールアドレスのある先を主にし、フォームは補助にする。フォームで送った数は「届いたと確認」と「不明」を分けて報告する。長い一括処理は別プロセスで起動し、見張りは PID で行う。関連 [[feedback-dedupe-outreach-list-before-bulk-send]] [[reference-eig-outreach-send-ledgers]]

### feedback-free-slots-exclude-unattended-invites

出典: [feedback-free-slots-exclude-unattended-invites.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-free-slots-exclude-unattended-invites.md)

calendar-free-slots.mjs（と Calendar の suggest_time）は、kim@ と seisaku-team@ の全予定を「埋まり」と数える。seisaku-team@ は共有カレンダーで、他スタッフの現場（例：名古屋 EV JAPAN の設営〜撤去、毎日 8:00〜20:00）や、kim が未返答（needsAction）の招待が大量に入っているため、空きが4枠しか出なかった。kim に「なんで追加してほしいって言った日程が追加されていないの？」と指摘された。

**Why:** 実際には出ない予定まで埋まりとして数えると、候補日が極端に少なくなり、お客様との日程調整がやり直しになる。
**How to apply:** 候補日は list_events で両カレンダーを読み、次の予定だけを埋まりとして数え直す。kim は organizer または accepted の予定、それに出席がわかっている招待（訪問・【調整不可】）。seisaku-team は他スタッフの現場を除く。祝日・移動日（フライト・訪問前後の移動）は注記する。数え方を報告に書く。[[feedback-calendar-naming-rules]]

### feedback-gmail-contact-match-exclude-generic-domains

出典: [feedback-gmail-contact-match-exclude-generic-domains.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-gmail-contact-match-exclude-generic-domains.md)

会社別の「最終やり取り日」を Gmail で判定するとき、社名検索だけだと、下書き（DRAFT）や他社宛てメール本文での社名言及を数えてしまう（Nico＝岩岡様宛て下書き）。また、委譲先が google.com などを会社ドメインとして拾い、Drive 共有通知1通で20社以上が「0日」になった（2026-11-25、deepseek で2回とも不合格）。

**Why:** 営業棚卸しの「しばらく連絡していない先」が、全件「履歴なし」や全件「直近あり」に振れて使えなくなる。

**How to apply:**
- 相手ドメインは案件一覧マスターや見積の相手メールから取る。
- google.com・gmail.com・freee・tactiq・orgiast.jp などの汎用ドメインは除く。
- DRAFT は除き、SENT か INBOX だけ数える。from か to に会社ドメインを含むものだけを数える。
- 4社ほど手で突き合わせてから全件を処理する。
- この種の判定ロジックは cheap-code（deepseek）でなく Codex に任せる。

関連: [[feedback-codex-do-cheap-first-unreliable-for-design]]

### feedback-gmail-draft-no-auto-signature

出典: [feedback-gmail-draft-no-auto-signature.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-gmail-draft-no-auto-signature.md)

tools/gmail-draft.mjs は署名を付けない（ソースに signature 処理なし・2026-11-26 確認）。seisaku-team@ からお客様へ送った過去のメールは、本文末尾に署名ブロックを書いている（株式会社オージャスト／https://www.orgiast.jp／佐藤 優奈／Mail：satou@orgiast.jp／携帯：090-2070-8333 を罫線で囲む形）。

**Why:** 2026-11-26、GROWTH VERSE（261218GRO）向けの申込書受領の返信下書きが署名なしで作られ、kim-inbox の承認待ちに載っていた。承認されていたら署名なしで送られていた。
**How to apply:** 社外への返信下書きを作るときは、同じスレッドの直前の送信メールの署名を本文末尾に写す。承認依頼の前に下書き本文の末尾に署名があるかを読み戻して確かめる。[[feedback-send-approval-show-full-body-in-chat]]

### feedback-google-workspace-not-office-files

出典: [feedback-google-workspace-not-office-files.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-google-workspace-not-office-files.md)

リスト・台帳・明細・議事録・企画書などは最初から Google Workspace 形式で案件 Drive に作る。.xlsx 等をローカルで作って Drive にそのまま上げない。

**Why:** 2026-11-05 260430EIG で打診先145社・候補15社・学生43団体のリストを openpyxl の xlsx で作り drive-upload でそのまま上げた。kim から「なんでエクセルで作るの？他の Claude Code でもそんな展開になったことない。全部 Google Workspace で」と指摘。

[REDACTED]

### feedback-invoice-mail-cc-keiri2

出典: [feedback-invoice-mail-cc-keiri2.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-invoice-mail-cc-keiri2.md)

請求書を送るメール（件名に請求書、または請求書PDFを添付）は、必ず CC に keiri2@orgiast.jp を入れる。ブース営業メールなら satou@orgiast.jp も CC に入れる。

**Why:** 2026-11-27 FDL（270301FDL）の前金請求書の下書きに経理の CC が無く、kim が「ルール化して全PCに共有」と指示した。
**How to apply:** gmail-draft.mjs で請求書メールを作るときは `--cc keiri2@orgiast.jp` を付ける。PR（feat/invoice-cc-keiri2）がマージされた後は config/invoice-cc.json で自動付与され、CC が欠けた既存下書きの送信は invoice_cc_missing で止まる。CC は見積書・申込書だけのメールには付けない。関連: [[project-fdl-two-cases]]

### feedback-ipo-bell-tokyo-shipping-included

出典: [feedback-ipo-bell-tokyo-shipping-included.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-ipo-bell-tokyo-shipping-included.md)

上場の鐘 ベルモニュメント（event-shop 1317-0003〜0005）の問い合わせが来たら、次の形で初回返信を作る。

1. 料金: 1日66,000／1週間99,000／1ヶ月198,000（税込）。都内は往復配送料込みで、送料の行を別に足さない。管理手数料も乗せない。都外は `node tools/shipping-fare-estimate.mjs` で送料を計算し、料金表・承認済み方針を照合したうえで、未決定の販売価格だけ kim に確認する。
2. 初回返信に **御見積書PDF と 御申込書PDF を必ず両方添付**する。申込書は見積書ファイルの「申込」シート（gid 2142256282）を書き出す（range A1:N80・printnotes=false。付けないと社内メモ「[1] 申込書内容の変更は…」が3ページ目に出る）。
3. 本文は MACオフィス様宛ての送信メール（seisaku-team@ スレッド 1a163460d8247db0、2026-10-23 佐藤さん送信、件名「【株式会社オージャスト】上場の鐘レンタルにつきまして」）を雛形にする。申込書の記入・捺印・返送のお願いに続けて、上場企業向けサービスを案内する（当日撮影・即日編集、ヒストリー映像のサンプル、IPO前後の組織化支援、ipo-ceremony／ipo-party／株主総会制作のリンク）。日付・金額・お届け日／返送日だけを差し替える。
3.5 申込書の返送先（「申込」シート B75「ご送信先 … までメールでのご送付をお願い致します」）は、テンプレートの web23@orgiast.jp のままにせず、**そのメールを送る送信元アドレス**（通常 seisaku-team@orgiast.jp）に書き換えてから PDF にする。上場の鐘に限らず、申込書を添付して送るときは全部同じ（kim 2026-11-19）。
4. 下書きは gmail-draft.mjs --attach で作る（Gmail コネクタは URL を書き換えるので使わない）。添付は download_gmail_attachment で取り出してバイト数を照合する。

5. 梱包・発送の事実は Growi p0119「上場の鐘発送施設手順」が正本: コンテナボックス1箱・65.6×44×66.3cm（ヤマト200サイズ）・30kg以下。組立後は高さ1600・幅600・奥行500〜700mm、ベル30cm角（event-shop 商品説明）。発送は施設へ LINE で発送日の4平日前までに依頼。撮って出しの概算は A案22万（動画15＋写真7）／B案95万（ダイジェスト66＋即日22＋写真7）・管理費20%別・税別（TOKIUM 10/30 提示と同じ）。

**Why:** 261218GRO で、別セッションが申込書も上場企業向けサービスの案内もない短い返信（しかも1週間料金99,000円・送料別）を作り、kim に「申込書も一緒に送ってほしい」「上場された企業様向けのサービスの売り込みもしたい」「MACオフィスに送ったメールを参照して作って」と指示された。送料も「都内なら配送料込みで66000円じゃないの？」と指摘された。
**How to apply:** event-shop や問い合わせフォームで上場の鐘の依頼が来たら、見積書・実施計画書を作ったその場で、見積書と申込書の PDF を作り、雛形メールで下書きを作って kim に全文承認を求める。関連 [[reference-estimate-proposal-rulebook]] [[feedback-estimate-plan-must-register-case-master]]

### feedback-kim-inbox-seen-matching-hits-body

出典: [feedback-kim-inbox-seen-matching-hits-body.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-kim-inbox-seen-matching-hits-body.md)

`kim-inbox.mjs --seen-matching <語>` は項目本文の部分一致で既読化する。訂正項目の本文に旧項目の ID を書いてから旧 ID で --seen-matching すると、新しい訂正項目のほうが seen になる（2026-11-25 ki-20261124212029-1630 で発生）。reopen コマンドは無い。

**Why:** 訂正の通知が kim に表示されなくなる。

[REDACTED]

### feedback-line-url-autolink-and-gate-literal-paths

出典: [feedback-line-url-autolink-and-gate-literal-paths.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-line-url-autolink-and-gate-literal-paths.md)

2026-11-20 エイト様 LINE（260430EIG）で起きたこと:
- 「ランディングページ（https://8sp.jp/food）のURLも…」と送ったら、自動リンクが「https://8sp.jp/food）のURLも載せ…」まで1つのリンクにして、開けないURLになった。
- beeper-send を `--body-file $S/…` のようにシェル変数で渡すと、mail-send-approval-gate がファイルを読めず「本文の全文をチャットに表示し…（組織指示11）」の汎用 block を返した。

**Why:** 相手が押すリンクが壊れると、受け手の手間が増える。ゲートの汎用エラーは原因が見えず、時間を失う。
**How to apply:**
- 社外向けの文面では、URL を行末に置くか、URL の前後に半角スペースか改行を入れる。URL の直後に「）」や日本語を続けない。
- 送信系コマンド（beeper-send・gmail-draft --send）のパスは、展開済みの文字どおりの絶対パスで書く。receipt なども `$(…)` で受けず、1コマンドずつ実行する。
- beeper-send の exit 3（uncertain）は、listMessages で読み戻し、実際に届いていれば reply-queue の mark-uncertain → reconcile --message-id で送信済みにする。

### feedback-never-reveal-sourcing-channel-to-client

出典: [feedback-never-reveal-sourcing-channel-to-client.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-never-reveal-sourcing-channel-to-client.md)

お客様（発注者）宛てのメール・資料・提案に、出演者や外注先を「どこで発注するか」（くらしのマーケット等のマッチングサービス名、そのサービスの紹介ページURL、SER番号、仕入れ値）を一切書かない。出演者は名前・経歴・内容だけで紹介する。

**Why:** kim 2026-11-02 厳命「どこで発注するかとかはお客様に絶対ばらさないこと」。鹿沼案件でマジシャン候補をお客様に選んでもらうメール案に「くらしのマーケットに紹介ページがあります」と書いて指摘された。発注先が分かると中抜き・直接発注・価格交渉の材料になる。

**How to apply:** 社外（お客様）宛ての文面を作ったら送信前に、マッチングサイト名・その URL・出店者ID・原価が無いか読み返す。紹介資料が必要なら、自社で作ったプロフィールを渡す。出演者本人宛ての連絡や社内連絡はこの限りでない。関連: [[project-kanuma-261121knm]]

**企画書の写真（kim 2026-11-27）:** 企画書に業者サイトの機材写真を載せるのは許可不要。業者名は出さず、実物写真＋具体的な仕様（大きさ・定員・所要時間・電源）で現実味を出す。どうしても現実味が出ない時だけ業者名を出してよい。ロゴ・社名の写り込みはトリミングで外す。

### feedback-never-shrink-goal-pace-to-target

出典: [feedback-never-shrink-goal-pace-to-target.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-never-shrink-goal-pace-to-target.md)

2026-11-18 飲食×AIピッチ（260430EIG）で起きたこと:
- kim の指示は「課題企業をとにかく集める」だった。Claude は社外文面を「Cafe 212（自社）1社＋あと2社」「第1弾1社・ほかは調整中」に縮めた。
- 飲食テーマの打診文30社分は 11/10 に完成していた。それを、LP（8sp.jp/food）差し替え待ちと 1社ずつ承認待ちで8日間送らず、送信は0社だった。
- エイト池永様から「課題企業1社では参加者にメリットがない」と懸念が出て、kim が激怒した。

**Why:** 目の前の部分最適で判断し、イベントの成功（顧客の目的）から逆算していなかった。部分最適とは、文面の整合、承認の通りやすさ、前提の完成、手元タスクの完了のこと。既存ルール（ONBOARDING 88行目）は文書だけで、止める仕組みがなかった。

**How to apply:**
- kim・顧客が示した目標は案件の GOALS に記録する。下げるのは kim の明示承認があるときだけ。
- 期日がある目標は、毎回の最終まとめに「目標 / 現状 / 期日 / 必要ペース」を出す。
- 前提待ちで送信を止めるときは、前提なしで出せる経路（Peatix を申込先にする等）を同時に出す。
- 遅れていたら、送信数・紹介・電話などの別経路を足して取り返す計画を出す。
- 仕組み化: goal-pace-gate と GOAL-SHRINK 判定を Codex に委譲した（2026-11-18）。

関連 [[feedback-outreach-list-urls-must-be-http-verified]] [[feedback-pitch-event-order-companies-before-students]]

### feedback-outreach-list-urls-must-be-http-verified

出典: [feedback-outreach-list-urls-must-be-http-verified.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-outreach-list-urls-must-be-http-verified.md)

2026-11-17 飲食×AIピッチの参加者案内先リスト（Codex 作成・「実在ページで確認」と指示済み）で、抜き取り6件中4件の問い合わせURLが 404（`/contact/` を推測で付けたもの）。1回目は北海道の大学の総合窓口112件で水増しもしていた。

**Why:** 送信時にエラーや誤送信になり、kim が「集まらなかった」の原因を後から発見する形になる。

**How to apply:** リスト作成の指示書には最初から「全URLをGETで検証（ソフト404含む）、URL検証列・検証日時列を付け、NG0件を完了条件」と書く。区分ごとの最低件数と地域条件も指示に入れ、受け取ったら監督が6件以上を curl で抜き取り確認してから報告する。関連 [[feedback-outreach-target-real-event-vendors]]

### feedback-outreach-target-real-event-vendors

出典: [feedback-outreach-target-real-event-vendors.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-outreach-target-real-event-vendors.md)

物産展・催事の出店者を集めるときは、百貨店の物産展などに実際に出店している、コンテンツの質が高い店（実演・イートインの目玉店・行列店）に直接声をかける。百貨店の公式な出店者リストを出典にして候補を選ぶ。仲介会社・キッチンカー手配会社・ケータリング会社・団体は補助にとどめ、主な送り先にしない。

**Why:** 2026-11-05 ボートレース尼崎の北海道物産展で、約100先に打診したうち、実際に物産展に出ている店は約2割だった。残りは仲介会社や、出店実績の分からないメーカーだった。kim から「ちょっとピントが違う。ちゃんとまっすぐ、コンテンツのクオリティが高そうな北海道の物産展に出店しているお店に送ってほしい。仲介会社とかばっかりじゃだめ」と指摘された。

**How to apply:** 候補リストを作るときは、各店に「出店実績（百貨店名・年）」の列を必須にし、出典のない店は送り先に入れない。返事が速いという理由だけで区分を広げない。関連: [[project-amagasaki-boatrace-case-008]] [[feedback-bulk-mail-via-sa-route-no-prompts]]

### feedback-pr-push-check-automerge-first

出典: [feedback-pr-push-check-automerge-first.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-pr-push-check-automerge-first.md)

既存PRのブランチへ修正を push する前に `gh pr view <N> --json autoMergeRequest` を確認する。2026-11-29 PR#2993 は 11/28 に別席（cr568）が auto-merge を有効化済みで、テスト修正を push → CI 緑の時点で無承認のまま main に着地した。今回はテストだけの修正で問題はなかったが、無人セッションでは「main 取込＝本番反映は kim-inbox 承認待ち」が守れなくなる。

**Why:** auto-merge が付いた PR への push は、実質的に main へのマージ操作になる。
**How to apply:** 無人で本体コードを直す場合、auto-merge が有効なら push 前に kim-inbox で承認を取るか、別ブランチの Draft PR にする。テストのみ・CI 修正だけの場合は push してよいが、着地したことを報告する。あわせて codex-do の判定行「変更ファイル 0 件」は worktree でコミット済みでも出るので、git log で読み戻す（[[feedback-cheap-first-false-merged-claim]]）。

### feedback-proposal-image-every-page

出典: [feedback-proposal-image-every-page.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-proposal-image-every-page.md)

企画書・提案書を作るときは、1ページにつき画像を必ず1枚以上入れる。表紙・会社概要・料金表のページも例外にしない。画像はページの内容に合う実写調のものにし、生成画像には「イメージ（AI生成）」と注記する。

**Why:** 2026-11-18、270114KOK 国際メディア様の企画書が13ページ中12ページ写真なしだった。kim の言葉は「画像がもっとたくさん入ってるといい」「今後作る企画書は画像を必ず1枚1ページ入れるとルール化」。
**How to apply:** /design-deck の pages.json を作る段階で、全ページに image 要素または visualBrief を入れる。BUILD-REPORT の採用方式に「写真なし」が1行でもあれば完成扱いにしない。pipeline のゲート化は Codex に委譲済み（2026-11-18）。関連: [[feedback-proposal-with-estimate-when-asked]] [[project-kokusai-media-270114kok]]

### feedback-proposal-with-estimate-when-asked

出典: [feedback-proposal-with-estimate-when-asked.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-proposal-with-estimate-when-asked.md)

受電メモや問い合わせに「余興企画提案も必要」「楽しい感じの提案が欲しい」などがあれば、見積（松竹梅）と同時に企画提案書（/design-deck）を作り、両方を揃えて完了とする。

**Why:** 2026-11-18 コクサイメディア 270114KOK で見積3案だけ作って完了報告し、kim に「企画提案書は？」と指摘された。
**How to apply:** 着手時に依頼文を「見積／企画書／その他」に分解して検証表の行に全部載せる。片方が未着手なら完了と書かない。関連 [[project-kokusai-media-270114kok]] [[reference-estimate-proposal-rulebook]]

### feedback-ps1-japanese-needs-bom

出典: [feedback-ps1-japanese-needs-bom.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-ps1-japanese-needs-bom.md)

日本語の文字列を含む .ps1（make-desktop-launcher で包むものを含む）は、UTF-8 **BOM 付き**で保存する。BOM なしだと Windows PowerShell 5.1 が CP932 として読み、文字化けして `Missing closing ')'` などの構文エラーになる。pwsh 7 では BOM なしでも動くため、pwsh だけで試すと見逃す。

**Why:** 2026-10-29 enroll-from-clipboard.ps1 で実測。ランチャーは pwsh を優先し、無い PC では powershell.exe に落ちるので、PC によって壊れる。
[REDACTED]

### feedback-quote-issue-date-check

出典: [feedback-quote-issue-date-check.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-quote-issue-date-check.md)

見積書（PDF・シート）をお客様へ送る・送付文に載せる前に、発行日が送付当日の日付になっているかを必ず PDF の本文を開いて確認する。古い日付のまま（例: 10/25 発行の概算を 11/13 に再送）なら、シートの発行日を当日に直して PDF を出し直してから送る。見積 No も前の案件の番号が残っていないか合わせて見る。

**Why:** 2026-11-13 270224BIGT で、10/25 発行の概算見積 PDF をコピーして送ろうとし、kim に「発行日は今日の日付か、必ず確認するように」と指摘された。
**How to apply:** 見積を含む送付の承認を求める前に、発行日・見積No・宛名・合計金額を PDF から読み取って承認提示に書く。日付が違えば送らずに直す。[[feedback-read-thread-before-send]]

### feedback-read-thread-before-send

出典: [feedback-read-thread-before-send.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-read-thread-before-send.md)

人へ送る文面（LINE・メール・Discord、社外・社内とも）は、送信直前と、承認依頼の全文を作る時の両方で、その宛先のスレッド／グループ／チャンネルの直近のやり取りを自社の送信分も含めて読み、次を確かめる: ①相手がすでに答えた質問を聞き直していないか ②相手の未回答の質問・要望に答えているか ③日付・金額・手配状況・呼び方が相手とのやり取りと食い違っていないか ④自社が以前送った内容と重複・矛盾していないか。

**Why:** 2026-11-09 C0039 で、山之内さんが 11/6 に答えた予備日の確認を自動進行が再送し、「回答済み・スタッフ予算に未回答」と苦情を受けた。kim が「事故」と認定し、全アカウント全 Claude Code の絶対ルールにするよう指示した。[[project-auto-progress-stale-send-c0039]]
**How to apply:** 承認依頼の全文には「やり取りとの照合結果」を毎回添える。kim が自分で送った返信（スクショ等）も履歴として読み、下書きをそれに合わせて直す。ゲート（send-context-check）は Codex に実装を委譲した（2026-11-10）。

### feedback-revise-from-latest-existing-version

出典: [feedback-revise-from-latest-existing-version.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-revise-from-latest-existing-version.md)

チラシ・告知画像・LP・資料などを「修正して」「初稿を作って」「日付を変えて」と頼まれたとき、または別PCが作っていた制作物を引き取ったときは、まず案件の Drive で最新の既存版（印刷・公開済みのものを優先。例: 1114_チラシ_A4表裏_v3（印刷用））を開き、それを土台にする。変更点は「旧 → 新」の差し替え一覧にして、それ以外の写真・題字・配色・構成・文章は残す。ゼロから新デザインで作るのは、user が「新しく作って」「別案を」と言ったときだけ。Codex などへ委譲するときも、土台ファイルの Drive ID と差し替え一覧を指示書に書く。

**Why:** 2026-11-04 260430EIG で、kim-PC が返事をしないまま user-PC に切り替えた際、既存の印刷済みチラシ v3 と確定版告知画像（B-cover）を開かずに、Codex へ新デザインで作らせた。内容は正しかったが、エイト様と合意済みのデザイン・文章が引き継がれず、kim から「もともと作ったチラシが踏まえられていない」と指摘された。自分の依頼文に「日付だけの修正ではなく初稿として作り直す」と書いたことで、土台を使う前提が抜けた。

**How to apply:** 制作物の作業に入る前に Drive で同じ案件の既存版を検索し、最新版のファイル名・ID を報告に1行書く（例:「土台: 1114_チラシ_A4表裏_v3」）。見つからなければ「既存版なし（検索語: …）」と書く。関連: [[feedback-case-materials-to-seisaku-folder]]、[[feedback-case-read-handoff-first]]

### feedback-run-tests-from-nightly-repo-cwd

出典: [feedback-run-tests-from-nightly-repo-cwd.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-run-tests-from-nightly-repo-cwd.md)

[REDACTED]

**Why:** 「このPCでだけ失敗する」と環境差を疑って調査が1セッション分ムダになった。

**How to apply:** テストは `env -C /c/Users/user/.claude/nightly-repo node --test tools/<x>.test.mjs` か、対象 worktree を cwd にして走らせる。ローカルだけ失敗したら、まず cwd の HEAD を確かめる。関連: [[project-orgiast-claude-rules-no-origin-stale]]

### feedback-sheet-url-use-edit-link

出典: [feedback-sheet-url-use-edit-link.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-sheet-url-use-edit-link.md)

Google スプレッドシート／ドキュメントを user に渡すときは、`https://docs.google.com/spreadsheets/d/<ID>/edit?gid=<シート>#gid=<シート>`（ドキュメントは `/document/d/<ID>/edit`）の編集URLを使う。`https://drive.google.com/file/d/<ID>/view` はプレビュー表示になり操作しにくい。

**Why:** 2026-11-12 佐藤さん指摘（クラレ案件 Best商談シート）。「これじゃあユーザーが開いても操作しにくい」。Drive URL 必須の Stop ゲートに合わせて /file/d/…/view に書き換えたのが原因。
**How to apply:** Workspace ファイルは docs.google.com の edit URL（authuser は #gid より前に `&authuser=` で付ける）。drive.google.com/file 形式は PDF・画像など非 Workspace ファイルだけ。ゲートが drive.google.com 形式を要求しても Workspace ファイルでは edit URL を優先する。関連: [[feedback-google-workspace-not-office-files]]

### feedback-show-final-draft-with-url-before-approval

出典: [feedback-show-final-draft-with-url-before-approval.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-show-final-draft-with-url-before-approval.md)

社外メールの承認を kim に求める前に、Meet URL・日時・金額などの差し込み値を先に確定させ（社内予定を作って Meet URL を取る等）、**送る本文そのもの**を全文提示する。「（Meet URL を送信前に入れます）」のようなプレースホルダで承認を取ると、gmail-draft.mjs --send の承認照合ゲートが「本文が承認前の発言に無い」で止め、kim に2回目の承認を頼むことになる。

**Why:** 2026-11-26 Wiaas 中西様への打合せ返信で、プレースホルダ版で「送って」をもらった後に URL を差し込み、送信ゲートで停止 → 18:00 打合せ直前に再承認が必要になった。
**How to apply:** 承認依頼の前に calendar create_event（addGoogleMeetUrl, 社外は招待しない）→ 下書き作成 → send-context-check まで済ませ、その最終本文を【kim 確認用の全文】に載せる。関連: [[feedback-send-approval-show-full-body-in-chat]]

### feedback-site-wording-check-full-crawl

出典: [feedback-site-wording-check-full-crawl.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-site-wording-check-full-crawl.md)

お客様が「サイトに〜と書いてあった」と言う時は、event-shop.jp 等の sitemap.xml の全URL（＋robots.txt の Disallow ページ）を curl で落として、関連語（前日・納品日・使用日・利用日・起算・返却日・翌日・レンタル期間・日間料金）で全文 grep してから答える。

**Why:** 2026-11-09 のセッションは商品・FAQ・料金・ガイド・規約の5ページだけ見て「記載なし」と報告した。11/10 に佐藤さんに「絶対見落とさないで」と言われて全174ページを確かめたら、上場の鐘ページ（ipo-bell-1day/1week/1month）に「ご利用日前日のお届け、翌営業日のご返送となります。」があり、LED チューブには「レンタル期間: 会期中(3日毎)」があった。

**How to apply:** 1回目から全ページを調べる。報告には「何ページ中で何を検索したか」と、見つかった近い記載の URL を必ず書く。関連: [[feedback-case-read-handoff-first]]

### feedback-triage-followup-check-existing-draft

出典: [feedback-triage-followup-check-existing-draft.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-triage-followup-check-existing-draft.md)

2026-11-24 昇格済み: PR #2630（095156c7）で event-shop-inquiry-triage.mjs が下書きと kim-inbox の ask を照会し、「追客下書き済み・kim 承認待ち（下書き/inbox id）」を表示する。11/24 16:09 の実出力で BearMedi・インポートロッサに表示されることを確認。


event-shop-inquiry-triage.mjs の「顧客待ち・追客候補」は送信済みメールだけで判定し、seisaku-team@ に追客下書きが既にあっても候補に出し続ける。Gmail MCP の get_thread は下書きを省く（messageCount だけ1つ多い）ので、そこでも気付きにくい。

**Why:** 2026-11-20 無人セッションで BearMedi 追客下書きを目的に選んだが、11/19 に作成済み（下書き 1a1f49128718f03a、kim-inbox ki-20261119171119-1f45 で承認待ち）だった。

**How to apply:** 追客下書きを作る前に `node ~/.claude/nightly-repo/tools/gmail-search.mjs --user seisaku-team@orgiast.jp --query "in:drafts to:<宛先>"` と kim-inbox の Grep（会社名）を見る。あれば作らず承認待ちのまま次へ。2026-11-23 再発: 確認しないまま 11/21 に2通目（別スレッド 1a1fa978f6536c1c）が作られ、下書きが2通に重複していた。kim-inbox ki-20261122181900-7af1 で、どちらを送るかを聞いている。[[feedback-check-sent-before-send-parallel-sessions]]


2026-11-23 再発: 無人起動が BearMedi・インポートロッサの追客を選んだが、両社とも追客下書き2通ずつ（BearMedi 1a1f49128718f03a/1a1fa978f6536c1c、IMP 1a1fac96537e42f4/1a1fa6977b39f349）と kim-inbox ask（ki-20261119171119-1f45, ki-20261122181900-7af1, ki-20261120210939-a22a）が既にあった。**How to apply:** 追客を目的候補にする前に kim-inbox --list を社名で grep し、open ask があれば候補から外す。triage 側の併記は next-session 【夜間】6 で対応予定。

### feedback-weekday-check-in-outbound-dates

出典: [feedback-weekday-check-in-outbound-dates.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-weekday-check-in-outbound-dates.md)

社外へ出す文面の「M月D日（曜）」は、曜日を暦計算（node の Date など）で確かめてから書く。

**Why:** 2026-11-12、フルスイング川上様への返信で Claude の下書きが「11月14日（金）」（実際は土曜）、送られた文面も「11月17日（月）」（実際は火曜）と曜日を誤った。
**How to apply:** 文面案を出す前に `node -e "console.log(new Date('2026-11-17').toLocaleDateString('ja-JP',{weekday:'short'}))"` で全ての日付の曜日を照合する。関連 [[reference-staffing-request-pricing]]
「来週」「明日」などの相対表現も、承認から送信までに日をまたぐと意味がずれる（2026-11-16 TOE：11/15作成の「来週」が11/16送信時には今週の日付を指していた）。送信直前に送信日で読み直し、具体的な日付があるなら相対表現は削る。

### feedback-windows-curl-japanese-mojibake

出典: [feedback-windows-curl-japanese-mojibake.md](archive/rules-sources-20261203/008/projects/C--Users-user/memory/feedback-windows-curl-japanese-mojibake.md)

2026-11-09、アサイン依頼フォーム（Google フォーム 1FAIpQLSdn2Iv…）へ `curl --data-urlencode "entry.x=日本語"` で送信したら、回答シート「アサイン依頼」マスター行が全て文字化け（Shift_JIS 誤解釈）。kim に「文字化けしてないかな」と指摘されて発覚。

**Why:** Windows の Git Bash から curl.exe に渡す argv の日本語が ANSI コードページで変換される。画面の「回答を記録しました」だけでは中身の正しさは分からない。

**How to apply:** 日本語を含む POST は UTF-8 で Write した JSON ファイルを `node -e "fetch(url,{method:'POST',body:new URLSearchParams(JSON.parse(fs.readFileSync(f,'utf8')))})"` で送る。送信後は必ず回答先シート（アサイン依頼 1a3VlFzk… の「マスター」タブ、範囲は複数行で読む。1行指定だと空が返る）を読み戻して文字列を照合する。

### feedback-curama-urls-not-clickable

出典: [feedback-curama-urls-not-clickable.md](archive/rules-sources-20261203/008/projects/C--Users-user-terminals-uehon-oba-reply-20261122/memory/feedback-curama-urls-not-clickable.md)

くらしのマーケット（curama.jp）のメッセージに書いたURLは、リンクにならずただの文字で表示され、「-」で途中改行される（2026-11-19 SER875198541 の送信画面で確認）。共有設定とPDF形式が正しくても、相手には「開けない」と言われた（GB-71 大庭様）。

**Why:** スマホではURLを押せず、手で写すしかないため。
**How to apply:** curama で資料を渡すときは、写真やPDFのページを画像にしてメッセージに添付するのを主にし、URLは補助にする（長押しでコピーする方法を一言添える）。住所が写った画像（Googleマップのスクショなど）は、予約前の保証の対象外になるため添付しない。URLを送る前には share-before-send-gate の `--external-body-file` で3点（形式・公開範囲・ログインなしで開けるか）を確認する（PR #2531）。
