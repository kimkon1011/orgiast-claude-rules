---
name: project-craftfix-offset-ledger
description: "クラフトフィックスの出展料立替→成功報酬請求時の相殺構造と、2026-09-18時点の未相殺残1,242,600円・未回収1,529,000円"
metadata:
  node_type: memory
  type: project
  originSessionId: 009374eb-9aab-45ad-bffc-690a68519d6e
  modified: 2026-11-20T05:39:23.308Z
---

株式会社クラフトフィックス（freee取引先ID 110252788 / 担当 米村 俊輝様 / yonemura_t@craftfix.co.jp、旧 @extlink.co.jp）との取引構造。**オージャストが展示会主催者へ出展料を立替払いし、成功報酬の合算請求書の中で精算する**。成功報酬は1件 830,000円（税抜）固定。

**2026-09-18 時点の確定値**（実物の請求書PDF＋見積書「管理画面」シート＋freee仕訳で突合済）:
- 請求（請求書PDFベース・税込）11,055,000 / 入金（freee）9,526,000 / **未回収 1,529,000**
  - 260320CRF: 請求書は税込4,873,000だが freee の売上計上は4,257,000。差616,000は未入金残としてすら存在しない＝**売上計上漏れ**
  - 260323CRF: 913,000が**未入金**（期限2026/8/31経過、freee未決済）
- **未相殺の出展料立替残 = 1,242,600円（税抜）／1,366,860円（税込）**
  - BWJ東京 951,000（出展料1,902,000の残り半金）＋ BWJ名古屋 291,600（出展料615,600−前払324,000）。ファベックスは残ゼロ
- 前払い費（半金）は出展料の半額。BWJ東京 951,000=(1,872,000+30,000)÷2、BWJ名古屋 324,000=割引前648,000÷2 で整合する

**注意すべき運用の揺れ**:
- 出展費の符号が請求書ごとに不統一。251231CRF は**控除（マイナス）**、260320CRF は**加算（プラス）**
- 251231CRF は2026/2/5版（税抜6,098,050）から行を削って**2026/2/22に再発行（税抜4,790,000）**。再発行版が正
- 社内台帳「株式会社クラフトフィックス様 請求・入金履歴一覧」は**誤記あり**。260323CRFを「出展料615,600を請求・入金完了」と記録しているが、実体はメッセフランクフルトへの支払で、クラフトへの請求は成功報酬913,000・未入金。251231CRFの行も欠落
- → **社内台帳ではなく請求書PDFと freee を正本とする**

**2026-10-23 状況**: 名古屋(260323CRF)は 9/29 に 556,600円(830,000−立替返金324,000+税)で再発行、keiri2@→楽楽請求 hjnngvrvkg-ifkkkta@mail.rakurakuseikyu.jp へ 9/29送付・10/8再送、期限10/31。freee は 913,000 未決済のまま（金額未修正・入金なし）。福岡イコール(260216CRF)は請求書PDF 10/14作成済(Drive 1FToCkk7BJ3Te5QAHKaR6q2AAh3gIKOcJ, 913,000, 期限11/30)だが送付ゼロ（seisaku-team@/kim@/nishi@/kaneko.sa@/m.kanau@ の送信済みを DWD 照会）・freee未登録。クラフト宛て請求の送付経路は keiri2@ の送信が seisaku-team@ の SENT に残るので `tools/gmail-search.mjs --user seisaku-team@orgiast.jp --query "rakurakuseikyu after:..."` で確認できる。

**2026-11-13 回収・訴訟戦略**: kim が訴訟を視野に回収を指示。戦略ノート Doc 1OYYN60M5Xgqm6BBYAcsBFtwMADiTB_pTI_55jgn6gHs（発言ログに積み上げる運用）。申込書 PDF 1ocGJxhPfl4hfBwwhV2xsJN0WiwrEqZl5（成功＝来場者との契約成立、時期・期間を問わない、除外は金利条件と信販BP経由の2つだけ、報告義務・監査権の条項は無い）。最重要の材料は BWJ大阪で報告3件に対しリード獲得表（1gLoqQHMkD0k71cgCXtLAzRqYvanFsB9xWgupnGNMYAs、先方11名が編集可・リンクを知る全員が閲覧可）では「完了」10件という差。ただし「完了」の意味は未確定。獲得表は凍結コピー 1zGj0QN5GTVoyCcKLf6aGjFVf8-L9JEp0hlw1mWmTu5g に保全済み。

**2026-11-13 対面打合せ**（Plaud 録音 → tldv「11-13 📝カンペ: 鈴木さんと打合せ」id 6af6d1da861a6d0012d20bb1。題名に「クラフト」が入らないため名前検索では見つからない。Speaker 6=kim、Speaker 4=先方担当（米村様の後任））。先方は、報告義務がある [20:02]、展示会リストの継続管理はできていない [16:11]、展示会のフラグで案件を追える [37:18] の3点を認めた。福岡は「トラブルが完了するまで待って」と言われた。次回は約2週間後に Zoom（木曜か金曜の15時か16時）。宿題は当社側にあり、獲得表から追う案件を選んで渡す。戦略ノートの5章に、時刻付きで全件を記録済み。

**2026-11-15 訂正（重要）**: 「BWJ大阪 完了10件・未報告7件」は誤り。獲得表原本の8版（2/21〜10/24、Drive revisions の xlsx exportLinks で取得）とも大阪の「完了」行は同じ4行で、エカラ／エクラ（中野様）は同一店の二重入力 → 実質3社（muu nail／有限会社エイチジー／エクラ）＝報告3件＝251231CRF の大阪分3件。岩本さんの10は「完了」セル数（3+1+3+3）。先方の説明では「完了＝信販等が通り契約が最後まで完了、完了なら請求可」（kim 聞き取り、書面なし。申込書は「契約成立」なので書面化は弁護士と相談してから）。原本の共有は実際は「リンクを知る全員が**編集可**」。teitoutekitotsu@gmail.com＝kim 談「ていとうこうた」さん、原本の編集者（kim 所有なので Drive の共有検索には出ない）。

**2026-11-19 東京・リスト**: 東京(2026/5/18〜20)のリードは獲得表原本ではなく別ファイル「リード獲得表（ﾋﾞｭｰﾃｨｰﾜｰﾙﾄﾞ東京）」1YhnIwXROa32P0b1-sWVP5P57b7J41rtM0AbFMj1Spbc（福岡・名古屋も別ファイル）。東京3,167件中、先方入力欄の記入は結果1の27件だけ（NG26・既存客1）、接触日・接触者は全件空欄。確認依頼リスト Sheet 1KWswuj_QOfuBUMjWWjl6XzbqmVi8Y1mim9U11h74hr4（大阪12行＋東京全体）。戦略ノートは 11/16 に5人（kim/cr/nishi/r96490955/seisaku-team@）へ限定。坂口様への確認メールは kim 指示で送らない。11/20 kim「データで渡す・澤山さんに次回MTG設定を依頼して追いかけて」→ 澤山さんへ Bot DM（ch 1561720652002500663）で依頼。kim は 11/27朝〜12/6 インド不在のため候補は 11/24 11時・11/25 15時/16時・11/26 14時、合わなければ12/8以降。auto-progress check session-2076fd36-sawayama-craftfix-meeting.mjs で返信を追跡。リストの社外送付は日時確定後に全文承認を取って送る。凍結コピー（kim 承認 11/19、制作フォルダ）: 東京 1FKvbRSlEHbxhdqzYPCL0ZwekontMQ1Ifu-oDoRKTcts／福岡 1JGwfgX6IzXx6sdGtlo7-r3P5qvmreq92II6f-6bYNYM／名古屋 1SnneAPEKdFHkko8f9xr0-F8sWI5iFFord1A2bRydqW8。

成果物: 「株式会社クラフトフィックス様 請求・入金・出展料相殺 全履歴（freee突合済 最終版 20260918）」
https://docs.google.com/a/orgiast.jp/spreadsheets/d/1v2pVUVWFZ0IKjBSZ_Pg4h4iyLmbo2W-YRgUpmrHrYxs/edit

関連: [[project-orgiast-dealsheet-profit-caveat]]（クラフトフィックス赤字▲900万）[[reference-freee-query-tool]] [[verify-large-google-sheets-read-truncates]] [[gas-gmail-attachment-via-dwd]]
