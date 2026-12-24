---
name: project-meishi-thanks-mail-coverage-gap
description: 名刺フォーム連動GASは seisaku-team@ に「先日は○○にてご挨拶させて頂きありがとうございました」の下書きを作るだけで送らない。2026-10-29 に未送信172名分を下書き化。営業アプリ customers.email は OCR 誤りが多く、名刺画像での確認が要る
metadata:
  node_type: memory
  type: project
  originSessionId: bcd831c3-55f0-439d-9cb0-182a95953e08
  modified: 2026-11-02T09:35:15.980Z
---

2026-10-29 実測と対応。

- **名刺フォーム（forms.gle/4JrkDa53…）連動の GAS は、お礼メールを下書きとして作るだけ**。件名は「先日は{会場名}にてご挨拶させて頂きありがとうございました」、署名は登録者（百瀬かなう等）。誰も送らないと下書きのまま残る（10/29 時点で 240件残存。うち132件は同じ宛先に別ルートで送信済みの重複）。
- 送れていた展示会（メディカルジャパン東京・SMART ENERGY WEEK・FOODEX関西・ファベックス等）は、澤山名義の「【御礼】…名刺交換のお礼（Reブース／株式会社オージャスト）」や「ご挨拶のお礼」で別途送っていた。
- 10/29 に seisaku-team@ へ下書き172通を作成（JAPAN IT WEEK 秋 55通＝10/21-23 幕張・澤山名義、他展示会117通＝「ご挨拶が遅くなり」＋Reブース案内）。送信は kim 承認待ち。一覧: セッション bcd831c3 scratchpad の drafts-summary.md。作成スクリプト build-drafts.mjs / fix-drafts.mjs。
- **customers.email（Claude Vision OCR）は誤りが多い**: faritomi（正 f-aritomi）、mkc.miyagi（正 mk.miyagi）、s-uyamada（正 s-yamada）、y.imai（正 y_imai）、y.seno@enebank（正 enerbank）、会社名ごと崩れる例（BELL-TECH→正 セルテック）。GAS 下書き側の OCR は会社名が整っているが先頭に余計な文字が付く誤りがある（mkohei.、xy.、xt-、e-mail.、gmeil.com）。食い違いは名刺画像（business_card_url を DWD seisaku-team・既定 Drive スコープで取得。drive.readonly は DWD 未許可）を見て確定する。
- 「フォーム営業 送付管理シート」由来の customers は名刺交換していないことがある。ただし GAS 下書きがあれば名刺交換の証拠になる。
- 突合の罠: お礼の一斉送信は宛先＝自社・相手は BCC。to: 検索は BCC も拾うが、To ヘッダ照合では見落とす。GAS 下書きは DRAFT ラベルで送信済みではない。

- 2026-10-30 送信結果: Wedia が /wp-json の Basic 認証を外した（フォーム復旧）後に 172通送信・失敗0。不達6通のうち3通は「同じ名刺を OCR 崩れアドレスで別人扱い」した重複（山崎実業 辻村・SPIC 李・テルモ 高本は正アドレスへ送信済み）、大黒工業 横内は 8/7 に百瀬が正アドレスへ送信済み、タイムワールド増田は名刺の tomoaki_masuda@ へ再送、カクトク島津は名刺の marketing@ が社外受信不可のグループで送信不能。**送信後は必ず mailer-daemon の不達を照会し、名刺画像で直す。**

- 2026-11-02 返信対応: 172通への返信は5件（セキュアイノベーション 高良様＝11/4 16:00 オンライン打合せ確定・送信済、NSD 藤野様＝お礼返信済、日研 宇佐見様＝休業通知で窓口は本多様＝既に11/10アポ済、キャトルグラース井口様＝了承のみ）。**サポリス（黒葛原様）案件は kim が別アカウントで対応する**（11/2 kim「サポリスは別のアカウントでやるから」）。seisaku-team@ 受信にサポリスの返信があっても、このPCでは返信・下書きをしない。**返信の照会は件名で引く**（`after:… -in:sent subject:"名刺交換のお礼"` 等）と数秒。受信全件をスレッド突合すると3,000通超で10分以上かかった。

**Why:** kim「他の展示会は送信完了してるんだっけ？」に対し、件名・BCC・DRAFT の罠で3回判定を誤りかけた。
**How to apply:** 展示会お礼の状況確認は、customers と seisaku-team@ の in:sent（to: 完全一致・BCC含む）＋ GAS 下書き（in:draft subject:"にてご挨拶させて頂き"）の3者で突合する。下書き作成時は名刺画像と GAS 下書きで宛先を検証する。
