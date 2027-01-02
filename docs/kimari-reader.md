# 決まりの閲覧サイト

ふわ・グロボには、承認済みの非公開経路で次の形の目次URLを渡す。

```text
https://<プロジェクト>.vercel.app/k/<合言葉>/INDEX.md
```

「表のリンクはこの目次のURLから相対パスで開く。URL全体を返信や記録に転載しない」と添える。同じ階層の `index.txt` に掲載パスが並ぶ。合言葉を知る人は全掲載文書を読める。URL は履歴やアクセスログに残り得る。公開短縮URL、リポジトリ、チケットに登録しない。

## 000 で生成する

最新の main と同期した作業ツリーのルートで Node.js 22 以上を使う。未追跡ファイルも対象なので、配布専用の作業ツリーで実行する。

```sh
node tools/kimari-reader-build.mjs
node tools/kimari-reader-build.mjs --out .reader-out --json
node --test tools/kimari-reader-build.test.mjs
```

既定の出力先は `.reader-out/`。専用の空フォルダを選ぶ。前回の public に掲載外のファイルが残っていた場合、旧 public を出力先の隣の退避フォルダに移す。退避分は配布しない。

- `public/` には INDEX.md と kimari、portable-knowhow、protocols、rules の直下の通常の .md ファイル、および一覧だけを置く。サブフォルダ、シンボリックリンク、config、tools、日報、RULES-MASTER.md は含まない。元の GitHub リンクのうち掲載対象へのリンクだけを相対化する。
- 本文のメール、電話、クエリの token・key・secret などを伏せる。任意の `KIMARI_READER_MASK_FILE` はリポジトリ・出力先の外にある UTF-8 JSON のパス。文字列配列または `{"names":["置換対象の語"]}` を指定する。未指定・ファイルなしなら追加置換なし。不正な形式では生成に失敗する。
- 名簿にない人名、ファイル名、自由記述の秘密は自動では保護できない。初回配布前に一覧と本文を点検し、名簿を使う運用では定期実行時にも読み込み可能か確かめる。

## 写しへの切り替えと戻し方（既定は切）

1. 写しの取得対象の端末で `node tools/kimari-reader-build.mjs --preview-private --json` を実行する。設定が切でも試算でき、ファイルは書かない。`counts` は件数、`lists` は採用（`adopted`）、採用のうち掲載本文が変わるもの（`changed`）、検査で保留（`held`）、本文に差がある一般化版・未移行（`generalized`）、公開だけ（`publicOnly`）、非公開だけ（`privateOnly`）の番号を示す。`held[].kinds` で検出の種類を確認する。`private_reference` は非公開だけの番号への参照。番号一覧は手元でのみ扱い、ログや PR に貼らない。
2. 有効化の前に `changed` の本文を1件ずつ見比べ、公開側だけにある追記は先に正本へ入れる。`config/rules-source.json` の `readerEnabled` だけを `true` にする PR で切り替える。既存の `enabled`・`pcs` の対象端末で、公開済みの決まりの題・使う場面・本文だけを差し替える。保留・一般化版・未移行は公開版を維持する。戻すときは `readerEnabled` を `false` にする PR を出す。
3. 反映後は `node tools/kimari-reader-sync.mjs --dry-run --json` の `source`・`version`・`counts` を確認する。写しの未取得・検証失敗・最終成功から48時間超、公開だけが2%超、公開検査の名簿（`config/staff-locations.json`、`config/internal-senders.json`、`~/.claude/private/public-text-names.json`。最後のファイルは `PUBLIC_TEXT_PRIVATE_NAMES` で変更可）が読めない場合、検査時の例外では、全件を公開版に戻して `reason` を返す。同期用の伏せ字名簿は引き続き必須。

## 000 の定期処理（15分ごと）

Windows の `OrgiastKimariReaderSync` は 000（kim-PC）限定。登録は監督が 000 で `node tools/register-kimari-reader-sync.mjs` を実行する。登録後は `%USERPROFILE%\.claude\nightly-repo` から次の処理が走る。

```sh
node tools/kimari-reader-sync.mjs --json
```

予定の確認には `node tools/kimari-reader-sync.mjs --dry-run` を使う。JSON に結果と終了コードを出し、生成物・公開記録・同期待ちの記録の更新、公開、HTTP 確認、受信箱への通知を行わない。

- 入力は上記の nightly-repo（`--repo` で変更可能）。HEAD がローカルの origin/main と同一か、その祖先なら処理を進める。fetch・pull は別の同期処理に任せる。
- HEAD が origin/main に含まれない場合、前回公開したコミットより古い場合、掲載対象または `config/rules-source.json` に未コミットの変更がある場合は「同期待ち」とする。掲載対象の未追跡ファイルや Git の無視対象ファイルも含む。旧形式の公開記録にコミットがなければ前回との履歴比較は省く。
- 名簿は `KIMARI_READER_MASK_FILE`、未設定なら `%USERPROFILE%\.claude\private\kimari-reader-mask.json` が必須。合言葉の控えは同じ private フォルダの `kimari-reader-key.txt` に置き、Vercel の本番環境変数 `READER_KEY` と揃える。
- 出力先は `%USERPROFILE%\.claude\telegram-desk\reader-site`（`--out` で変更可能）。事前に .vercel で kimkon-s-projects / orgiast-kimari-reader に関連付けておく。公開するのは middleware を含む出力フォルダ全体。引き継ぎ用の HANDOVER.md は public の外に生成する。
- 出力先の隣に `reader-site.lock` と `reader-site-deploy.json` を置く。出力先を変更した場合もフォルダ名にそれぞれ `.lock` と `-deploy.json` を付ける。実行中は重複起動を見送り、30分を超えたロックは回収する。
- 生成物に変更がなく、前回確認済みの hash と一致する場合だけ公開を省略する。公開記録には hash、公開時の HEAD、使用した配信元と写しの版、時刻、デプロイ先 URL、確認結果を保存する。公開後は合言葉付きの目次が 200、直接の /INDEX.md が 404 か確認する。確認が済んでいない場合は次回再試行する。
- 正常・同期待ち・実行中・変更なしは終了 0、名簿なしは 2、公開後確認失敗は 3、その他の失敗は 1。Git の履歴や変更の確認に失敗した場合も終了 1。確認失敗時はすでに公開されているため、直アクセスの制限と合言葉の設定を点検する。
- 同期待ちの開始時刻は出力先の隣の `reader-site-wait.json` に保存し、同期条件を満たしたら消す。3時間を超えて待ち続けた場合と失敗時は kim-inbox に info を送る。`reader-site-notify.json` に種類別の最終通知時刻を保存し、同じ種類の通知は6時間に1回までとする。

## 手動での配布確認

合言葉を変更したときは生成物が変わらないため、承認後に出力フォルダで `vercel deploy --prod --yes --scope kimkon-s-projects` を実行し、旧デプロイへのアクセスも確認する。

配布後は目次、相対リンク先、日本語名の手順、一覧を正しい合言葉で読み、Markdown の Content-Type と本文を確認する。未設定・不一致、直アクセスの /、/INDEX.md、/index.txt、掲載外は 404。成功・失敗とも noindex, nofollow と private, no-store を確認する。確認ログに合言葉を出さない。

[非公開化前の点検表](private-readiness-inventory.md) に、閲覧サイトでは代替できない導入・同期・外部配信経路をまとめた。
