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

## 定期実行と配布

1. 000 の定期処理で同期成功後に一度だけ `node tools/kimari-reader-build.mjs --json` を実行する。失敗した回は配布しない。標準出力の `changed` は前回生成との差、`files` は掲載 Markdown 件数、`hash` は生成物全体の SHA-256。変更なしでも終了コードは 0。
2. 配布先はフレームワークなしの専用 Vercel プロジェクト。運用開始時に本番の `READER_KEY` に十分長いランダムな URL 安全文字列を用意する。生成器には渡さない。承認済みの配布時に **出力フォルダを作業ディレクトリ** として `vercel deploy --prod` を実行する。public 単独で配布すると門がなくなる。
3. 定期処理では初回・変更時・前回配布失敗時に配布する。`.build-hash` は生成成功時に更新されるため、配布成功時の hash は出力先の外にも記録する。記録済みの値と一致し変更もなければ省略できる。合言葉の変更時は再配布し、旧デプロイへのアクセスも確認する。
4. 配布後は目次、相対リンク先、日本語名の手順、一覧を正しい合言葉で読み、Markdown の Content-Type と本文を確認する。未設定・不一致、直アクセスの /、/INDEX.md、/index.txt、掲載外は 404。成功・失敗とも noindex, nofollow と private, no-store を確認する。確認ログに合言葉を出さない。

[非公開化前の点検表](private-readiness-inventory.md) に、閲覧サイトでは代替できない導入・同期・外部配信経路をまとめた。
