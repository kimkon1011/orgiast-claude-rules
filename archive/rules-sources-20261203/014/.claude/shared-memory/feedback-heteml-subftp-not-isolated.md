---
count: 2
name: feedback-heteml-subftp-not-isolated
description: HETEML のサブFTPはフォルダを分けるだけで、PHP は全サイト共通の権限で動く。外部の人のプログラム置き場にしない
metadata:
  node_type: memory
  type: feedback
  originSessionId: 4ab8f13b-a7fe-46a7-bebc-4334ac746ece
  modified: 2026-11-02T02:08:47.418Z
---

HETEML（orgiast・users260）のサブFTPアカウントは、FTP で見える範囲を1フォルダに閉じるだけ。そのフォルダの PHP は全サイト共通の OS user orgiast で動き、open_basedir も disable_functions も空。そのため /web 配下の全サイト（orgiast.jp ほか約80）に書き込める（2026-11-02 実測）。

**Why:** cr によると、過去にこのサーバーがハッキングされ、入っている全サイトの広告が出せなくなった。外部の人のプログラムに脆弱性が1つあれば、同じことが再び起きる。Growi p3280「オージャストサーバーのレンタル」の手順はこの危険に触れていない。

**How to apply:** 外部協力者や顧客のプログラム（PHP など）を動かす場所は、専用の VPS か相手のサーバーにする。HETEML を勧めるのは、こちらが中身を確認した静的ファイルだけにする。分離を説明するときは、FTP の範囲ではなく実行権限を確かめてから書く。関連 [[project-kanuma-kct-261121knm]]

## 索引の要約
- 外部の人のプログラムは置かない・過去のハッキングで全サイトの広告停止（cr 11/02）
