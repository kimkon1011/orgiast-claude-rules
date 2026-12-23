---
name: feedback-local-path-is-not-a-deliverable
description: ローカルパス（特にデスクトップ）は成果物の置き場ではない。kim が読む/他人に渡す文書は Drive「作業ファイル」直下に上げて authuser 付き URL で渡す
metadata: 
  node_type: memory
  type: feedback
  originSessionId: e935bf27-d127-42fe-8d89-7106ee0bed25
  modified: 2026-10-07T00:09:35.832Z
  count: 2
---

**成果物をローカルパスで案内した時点で未完了。** kim が読む文書・他人に渡す文書は Google Drive「作業ファイル」（folder ID `1uA0J3kPfL7O5t0Ro1jSfi2xDEJE-Y0si`、kim マイドライブ直下）に上げ、`drive.google.com/file/d/{ID}/view?authuser=kim@orgiast.jp` で渡す（§2.9）。

ローカル（scratchpad / Temp）は**中間生成物の置き場**。HTML の下書きやビルド途中のファイルはそこでよいが、完成品はそこで止めない。

**Why**: 2026-09-24、温根湯物件の FAX 送付状4枚と秘書チーム向け依頼書を PDF にして、**デスクトップの `温根湯_FAX送付状` フォルダに置いて完了報告した**。kim から「いつも Google Drive や Google ドキュメントの URL で渡すルールだったはず。なぜローカル保存になったか調べて再発防止を」と指摘された。

実害は2つ。**kim はモバイル(Galaxy)併用で、PC のデスクトップに置いたファイルはスマホから開けない**（CLAUDE.md にも「kim=モバイルは URL よりドライブアプリ＋ファイル名が最確実」とある）。そして今回の秘書チーム依頼書は**秘書に渡すための文書**だったのに、ローカルファイルは共有できず、kim が手動で Discord に添付するしかない状態にしていた。渡すための文書を渡せない形で作った。

原因は3層あった:
1. **CLAUDE.md の圧縮でルールが落ちていた**。圧縮版の §2.9 は「Driveの移動・知識の正本管理を守り」としか書かれておらず、「新規作成は作業ファイル直下」が消えている。圧縮版だけを見て判断した。原文は `rules-extracted/drive-operations.md`
2. **自分で書いた memory が逆の指示をしていた**。同日に [[feedback-paper-deliverable-render-to-pdf]] へ「出力先はデスクトップの専用フォルダ」と書いた。[[feedback-handoff-must-be-one-click]]（デスクトップに `.lnk` を置く話）を**成果物ファイルの置き場にまで誤って拡大適用**した。あれは「ダブルクリックで起動するもの」の話であって、閲覧・印刷・共有する成果物の話ではない
3. **hook が検出できなかった**。`tools/doc-link-drive-guard.mjs` は `.pdf` を対象にしていたが、`[label](path.pdf)` という **markdown リンク形式しか見ていなかった**。バッククォート囲み（`` `C:\...\x.pdf` ``）と裸の絶対パス、拡張子のないフォルダ言及は素通りした

**How to apply**:
- 成果物を作る前に「これは誰が開くか」を決める。kim か他人が開くなら置き場は Drive
- PDF/docx/xlsx を作ったら、そのターンの中で Drive まで上げる。「あとで上げる」にしない
- 秘書チーム・社外など**第三者に渡すもの**は、Drive に上げたうえで共有範囲も確認する
- ローカルパスを本文に書くのは、中間生成物で kim が開く必要がない場合だけ。その時は `[LOCAL-PATH-OK]` を添える

**再発（2026-10-07 メディカルジャパン出展者証PDF）**: Desktop に保存して SendUserFile とローカルパスで完了報告した。kim「ユーザーに渡すものはすべて Drive にアップしてリンク。案件データは案件の制作フォルダへ」。原因は3つ。①9/24 に足した `findBareLocalDocPaths` が stop-gate-runner に**配線されていなかった**（markdown リンク検出しか動いていなかった）。②`user-burden-gate` が「完成品＝コードブロック・URL・**デスクトップ上のファイルパス**」を要求し、Desktop パスを貼るよう**hook 自身が誘導**していた。③ONBOARDING（全PC配布）に明文が無く、memory は kim のPCだけにあった。加えて、サブエージェントへの指示で私が保存先に Desktop を指定していた。対策として、PR fix/deliverables-to-drive で①②を修正し、ONBOARDING §2.9 に恒久ルールを入れ、`tools/drive-upload.mjs` を新設した。**案件データの置き場は案件の制作フォルダ**（Drive で顧客名や案件コード C00xx を検索。例: メディカルアーツ＝`C0040 株式会社メディカルアーツ_第9回 メディカル ジャパン 東京`）。委譲の指示にも保存先＝Drive の該当フォルダを書く。

**機械化**: `tools/doc-link-drive-guard.mjs` に `findBareLocalDocPaths` / `formatBarePathMessage` を追加（2026-09-24）。バッククォート囲み・裸の Windows 絶対パス・Desktop/Documents/Downloads 配下のフォルダ言及を検出する。`AppData/Local/Temp` などの scratchpad は中間生成物として除外。既存の `findLocalDocLinks` は変更していないので従来のテストはそのまま通る。
