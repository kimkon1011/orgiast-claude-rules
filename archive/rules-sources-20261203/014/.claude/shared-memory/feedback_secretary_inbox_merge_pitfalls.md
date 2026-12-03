---
name: feedback-secretary-inbox-merge-pitfalls
description: 秘書アプリ(inbox-items.json)の日次マージで踏んだ2つの罠と対処
metadata: 
  node_type: memory
  type: feedback
  originSessionId: a6eba230-799a-4dff-899d-75dcd04cb9fc
  modified: 2026-08-13T09:49:41.595Z
---

秘書アプリ(3フェーズ: 収集/返信検出/学習)で `inbox-items.json` をマージ・上書きする際の注意点。2026-08-06のセッションで実際に発生。

1. **上書き前に必ずバックアップを取る**。フルコンテキストを読まずに一部フィールドだけ抽出してから `JSON.stringify(kept)` で上書きすると、cap(20件)から漏れたアイテムの全文(reason の再検証履歴等)を失う。実際に `gmail-19fca4d5bf9ca9d3`(福岡様顧問料交渉、明日来訪という時限性あり)を機械的優先度ソートで一度ロストしかけ、Gmail から re-fetch して復元する羽目になった。
   - **How to apply**: 上書き系のNode/Bashスクリプトを書く前に `cp inbox-items.json inbox-items.json.bak-YYYYMMDD-HHmm` を必ず先に打つ。

2. **優先度(high→medium→low)→ステータス(pending→drafted→...)→cap20 の機械的ソートは、high が20件を超えた瞬間 medium/low を全滅させ、かつ drafted(返信下書き済み・対応一歩手前)より新しい pending を優先してしまう**。これは「返信下書きが用意済みで時限性のある案件」を「まだ下書きすらしていない案件」より先に切り捨てるという逆効果を生む。
   - **How to apply**: 機械的スライス結果を鵜呑みにせず、`kept`/`dropped` を必ず目視確認する。dropped 内に明確な期限(「明日来訪」「◯日締切」等)を持つ item があれば、優先度ランクを機械的に信じず手動で復元し、代わりに最も曖昧・最古・進捗のない item (今回は7/21の「実施計画書GO判断待ち9件まとめ」)を落とす方が実務的に正しい。

3. **秘書3フェーズは並行実行されることがあり、`inbox-items.json` はセッション途中で別ランに書き換えられる**。2026-08-13 に実際に発生: セッション冒頭で読んだ 20 件(最終更新 08-12)を土台に差分を組み立てて書き戻したところ、その間に別ランが 18:30 に同じ3フェーズを完走して 20 件へ更新済みで、氏家退職/KOMPEITO/KONGOU 等が**二重登録**された(23件)。Read 時点のスナップショットを前提にした「読む→組み立てる→上書き」は、間に数分でも別ランが入ると壊れる。
   - **How to apply**: 上書き直前に必ず `cp` でバックアップ(罠1)を取り、**その直前バックアップと自分が読んだ内容の item 数・updatedAt を比較**する。ズレていたら自分の差分を捨てて現行ファイルを土台に読み直す。実際この手順のおかげで `bak-YYYYMMDD-secretary` から byte-identical に復旧できた(`Get-FileHash` で一致確認)。**完走済みの別ランがある場合は再実行せず、その成果物を独立検証するだけに留める**(今回は Gmail `in:sent newer_than:14d` と Discord 全 guild REST 走査で「返信0件」の結論が一致したことを確認した)。
   - 併せて: 瞑想会のようなアラート item は「kim がコマンドを実行して解決」する種類があり、Discord に返信メッセージが残らない。この場合 Phase B の返信検出には掛からないので `status: replied` にせず、Bot の完了ログ等で事象解決を確認して `dismissed` にする(`actualReply` は入れない → Phase C の学習対象外)。
