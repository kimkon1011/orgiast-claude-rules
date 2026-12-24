---
count: 2
name: feedback-construction-manual-modules
description: 施工手順書の標準手順（アンカー・LEDUP・クランプトラス・床タイル）は図解入りの「モジュール（部品）」として保存し、毎回それを取り込んで直す。ゼロから書かない（cr 2026-10-18 指示）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 947959f0-9d5a-4ff5-9ed7-5ac00e17e811
  modified: 2026-10-19T10:48:14.780Z
---

施工手順書の標準手順は、案件ごとに書き起こさず、**図解入りのモジュール（部品）を取り込んで使い、直す時はモジュール側を直す**。

**Why:** cr 2026-10-18「アンカーの打ち方とか詳しく書かないと。過去に作った施工手順書があるでしょ。モジュール化して、毎回一から作ってクオリティの低いものにならないようにして。過去に詳しく分かりやすく書いたものが引き継がれるように」。W2 v8 までは案件ごとに書き直していて、過去手順書（260623MAK v7/v16・260702DEC v12・2601007MED v1・260909GRE v5・パーソル LEDUP 組立て書）の図解と部品記号レベルの手順が落ちていた。

**How to apply:**
- 置き場: `~/.claude/tools-local/construction-slides/modules/<name>.json`（slides 配列＝そのまま手順書に展開される）＋ `modules/<name>/figs/*.png`。spec では `{"type":"module","name":"<name>"}`（`only`/`skip` で title 部分一致の絞り込み）。
- 4本: `floor-tile-400`（kw:床タイル）、`anchor-m10`（kw:アンカー・`venueParams` で会場値を差し替え）、`truss-clamp-200`（kw:トラス・昇降機の操作と足元固定 diagram-anchor を含む）、`ledup-big`（kw:LEDUP・①〜⑧と #1〜#8 の対応表・組立15手順・撤去9手順）。
- Drive の部品スライド: フォルダ「施工手順書_標準モジュール（図解・全案件共通）」`15MfMAyhne0ncMzeOzwgQNZYSpNdwCIJW`（cr@ 所有・リンク閲覧可）。`node specs/make-module-decks.mjs` → `build.mjs specs/module-<name>.json` → `upload.mjs --update <slidesId>` で更新。
- パネル生成との共通化（2026-10-18 本番反映済み・PR kimkon1011/booth-production-app#47 master マージ済み）: 台帳行の `source` に `module:<slidesId>` を書くと、生成器 `_Phase2_buildConstructionPlanSlides` がノウハウ文面スライドの直後に区切り1枚＋モジュールの全スライド（表紙除く・NOT_LINKED）を取り込み、Doc に「図解モジュール: <URL>」行を足す（`src/ConstructionKnowhowModules.js`）。台帳の登録: KH-0001→`1S-Ui-btigf571HKFIjnKwmRQE188Jr5owuAt_E86rQA`、KH-0005→`1rcMbpZgsub2qApyyj36XucyIpYC90p9dXXtLNFogeVc`、KH-0009→`1EjEElQ9JENaKqpFuxT-IiRy7OhCGJ_DRcBfLgfjJ1xo`、KH-0010→`1Rp-m3W1s43oPFjFcGBPWx2IGtfxOo6wxgX0CiL8CR64`（`source` の先頭に `module:<id> / 元の出典`）。キュー `ConstructionKnowhow_moduleRows []` で一覧できる。モジュール Slides を更新しても ID は同じなので台帳はそのまま。
- 図版の取り方: 他人所有の pptx/PDF は aujust-sales-automation 枝 `auto/20261018-w2-figures` の `scripts/fetch-list.json` に {fileId,name,render} を書いて push → GHA(DWD) が取得・Google スライド変換 PDF 化 → `gh run download`。ローカルで `python -I gha/place-figs.py` の要領で割合トリミングして figs/ へ。
- 元資料で食い違う点（アンカー深さ 50/60mm、床タイルの基点、LEDUP の記号体系）はモジュールの表に「会場・案件で確認」として残し、片方に決め打ちしない。
- **同じ誤りが2度出た原因と再発防止（cr 2026-10-19）**: 原因①＝メーカー図（パンズ骨組み図）をそのまま貼り、矛盾（#3 の⚡・「2m」）をキャプションだけで訂正した→現場は図を見るので直らない。原因②＝資料ごとに記号体系が違い、事実の表（facts）を作らずにスライドを書いた。対策＝図は描き込んで消す/自作図に置き換える（frame-map.png は注記版、原図は frame-map-original.png）、モジュール JSON に `facts` と `lint`（禁止表現の正規表現）を持たせ build.mjs の lintModule が組版時に止める。台帳にもルール登録。
- **LEDUP は「現場判断ゼロ」の指示書にする（cr 2026-10-19 現場指示）**: 電源は ⑧（#8 左下）だけで ③（#3）に無い（パンズ組立書 手順2・6。パンズのフレーム図は #3 側にも⚡があり誤解の元＝モジュール表・図キャプション・台帳に明記済み）。資料の正本は `modules/ledup-big/sources/`（pans/ にパンズ公式15本＝ https://www.penguin.ad/download/ 、growi-p0493-LEDUP.md）。今後の LEDUP ノウハウはすべて `modules/ledup-big.json` と台帳 kw:LEDUP に貯める（他の場所に書かない）。
- **トラスは例図で済ませない（cr 2026-10-19・全案件・台帳にも登録）**: モジュールの MED 例図は `skip:["組み方の全体図"]` で外し、案件固有の `diagram-plan`（小間・壁位置・アンカー・ピット）＋面ごとの `diagram-truss`（`width/height/cols/rows/posts/anchorCols`、mm。長さ別の色・本数凡例・寸法線は自動）＋部材表（面別・在庫・レンタル・過不足）＋組む順番 steps を手順Bに入れる。元資料は設計の「トラス展開図」pptx（seisaku-team@ 所有→GHA DWD で取得・render:true で PDF）とアイテムリスト（3904〜3909 の備考のレンタル本数で採用案を裏取り。W2 は L200 +4／L1200 +7／L1500 +1 が案B＝中段梁なしに一致）。実例 `specs/make-v10.mjs`。
- **全作業をモジュール化し、試行錯誤は受け皿に貯める（cr 2026-10-19）**: 「あらゆることにモジュールを作り、試行錯誤のノウハウをためる」。受け皿＝各モジュール JSON の `knowhow`（試行錯誤ログ）と `open`（未確定のこと）で、build.mjs が末尾スライドに自動で出す。操作は `knowhow.mjs add/open/resolve/fig/new/publish`（publish が組版→同じ URL で Drive 更新→PNG まで）。一覧は `modules/index.json`。cr が後で伝える予定: アコーディオンカーテン・木製支柱・屋内合成紙の試行錯誤（3本とも 0.1 で未確定事項を登録済み）。
- **LEDUP 転倒防止は全案件必須（cr 2026-10-19 MNW 現場「風で倒れる」）**: 高い構造物に針金で結ぶか、足と床タイルを針金で結ぶ。ledup-big の `require` に入れたので消すと組版が止まる。台帳にも絶対ルールで登録。
- 追加モジュール（2026-10-19 公開）: accordion-curtain `1IMlG5tVZMTeP-LBcmZPnG59Cg_h9fw_zKDykA_ajzzs`（KH-0052）／paper-post-wood `1gwnL5gDyS8pDeTHi_9IkXAbmH3h2tJmuP5nMU8W8JHQ`（KH-0017）／synthetic-paper-indoor `1ws-L6X_aii8i_yGepXzNv-4p8GXZOYIc2jAD23XAsZc`（KH-0049）。
関連 [[feedback-construction-manual-as-google-slides]] [[feedback-construction-knowhow-accumulate-every-case]]

## 索引の要約
- modules/<name>.json＋figs を取り込む・直す時はモジュール側・Drive 部品スライドは folder 15MfMAyhne0ncMzeOzwgQNZYSpNdwCIJW・台帳 source の module:<id> でパネル生成も同じスライドを取り込む（本番反映済み 2026-10-18）・トラスは例図でなく案件固有の diagram-plan/diagram-truss を毎回描く（cr 10/19）・全作業をモジュール化し試行錯誤は knowhow.mjs add で各モジュールのログに貯める／アコーディオン・木製支柱・合成紙を追加・LEDUP 転倒防止（針金）は全案件必須（cr 10/19）
