---
name: project-1password-migration-no-google-passkeys
description: 2026-11-04 の 1Password 移行はパスワードだけで、Google アカウントのパスキーは 1Password に0件（Google広告のパスキー承認が全滅した原因）
metadata:
  node_type: memory
  type: project
  originSessionId: 789c04aa-6f1d-4402-b788-857972406ec5
  modified: 2026-11-13T08:41:41.631Z
---

2026-11-04 12:57 に 1Password（Employee 保管庫）へ Google 系ログイン27件を一括移行。中身はパスワードのみで、google.com のパスキーは0件（2026-11-05 `op item get` で実測）。そのため Google 広告の「承認のリクエスト」で出る Windows のパスキー選択で「1Password」を選んでも失敗する。

2026-11-05 追記: この PC の Windows Hello には google.com のパスキーが1件ある（`certutil -csp "Microsoft Passport Key Storage Provider" -key -user` で rpIdHash d4c9d9…=google.com、userId=GOOGLE_ACCOUNT:108943467368537426847）。それでも Windows の選択ダイアログには出なかった。前回（2026-10-12、セッション 6eb8991e）の経緯: kim@orgiast.jp のパスキーは Galaxy Tab S11／S25 Ultra／S24 Ultra（Android が自動作成。その端末内専用で、PC から QR で呼べない）と Windows Hello。Workspace のパスワードレスは 10/12 に許可済み。新しく作ったパスキーは Google 広告で使えるまで最長7日かかり、ループの原因になった。→ 新規作成より、Galaxy 本体の Chrome で Google 広告を操作する経路を先に使う。

2026-11-13 照合: Chrome（Default＝kim@orgiast.jp）のログイン 1,984件と 1Password（Employee）1,978件（うち 1,973件は 11/04 の一括移行）。1Password に同じサイトが1件も無いのは3件で、いずれも楽天の Android アプリ（楽天ツールバー／楽天モバイル／楽天ペイ）。照合は scratchpad の chrome-count.mjs・diff.mjs で行い、node:sqlite で Login Data のコピーを読む。パスワードの値は読まない。Google パスワードマネージャーの「データをすべて削除」はパスキーも消すため使わない（Android が自動で作った Google アカウントのパスキー＝承認の予備も消える）。保存の確認と自動ログインはオフにしてあるので、残しておいても害は無い。

**Why:** Chrome／Google パスワードマネージャーのパスキーはエクスポートで移らない。移行後に 1Password 拡張がパスキー要求を横取りし、Chrome 側パスキーも出てこなくなる。

**How to apply:** パスキー要求で詰まったら、まず `op item list` → `op item get` でパスキー有無を判定（scratchpad の op-passkey-scan.mjs 方式）。無ければ「キャンセル→別の方法を試す→パスワード」で本人確認し、myaccount のパスキー画面で 1Password に新規作成させる。Google 広告の機密操作のパスキー必須化（2026 年）と関係 [[reference-google-ads]]。
