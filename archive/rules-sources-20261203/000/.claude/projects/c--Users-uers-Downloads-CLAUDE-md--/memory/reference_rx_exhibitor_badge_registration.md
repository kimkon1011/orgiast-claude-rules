---
name: reference-rx-exhibitor-badge-registration
description: RX Japan 展示会（Japan IT Week 等）の出展社バッジ招待URLは Playwright 実ブラウザで複数人まとめて登録でき、reCAPTCHA 画像認証だけ kim が1回解く。同僚のバッジは本人宛メールで、orgiast.jp 宛なら DWD で取れる
metadata:
  node_type: memory
  type: reference
  originSessionId: c7bff0fd-f8dd-4327-9462-124fc86cb733
  modified: 2026-10-18T11:19:40.550Z
---

2026-10-18 実測（W2様招待 register.html?code=...-IZT、金・百瀬・澤山の3名、¥0）。

- 枚数ドロップダウン→「ご自身と同僚の方」→ **画像 reCAPTCHA が必ず出る**（headless でも headed でも）。Claude は解かない。kim に1回解いてもらう。scratchpad の常駐ドライバ（launchPersistentContext＋cmdN.mjs を順に実行）で、ブラウザを開いたまま待てる
- 会社名は招待元（W2）固定・編集不可 → 部署名に「株式会社オージャスト」を入れると、バッジに「W2 株式会社 (A16-56)／株式会社オージャスト 代表取締役／氏名」と出る
- 同僚の追加は `[data-testid="add-additional-badge"]`。「+」の文字で探すと既存タブを上書きする（実害: 百瀬で澤山タブを上書き）
- 宣伝のラジオは check() が効かない → `label[for="<name>-no"]` をクリックし、checked を読み返す
- 完了画面の「バッジをダウンロード」は入力者分だけ。同僚分は本人宛の「来場登録が完了しました」メールの badgeToken URL から取る。orgiast.jp 宛は tools/gmail-search.mjs（DWD）で読める。個人 Gmail 宛（澤山 taka05250925@gmail.com）は取れない
- badge.html を開くと「マーケティング設定」モーダルが出てダウンロードを塞ぐ → 全部「いいえ」を確認して［保存］
- 島内諒（W2 S&M本部マーケ）の連絡は seisaku-team@ 宛に届く（kim@ の受信箱には無い）

関連: [[discord-group-dm-read-via-uia]] [[w2-booth-handover-to-cr]]
