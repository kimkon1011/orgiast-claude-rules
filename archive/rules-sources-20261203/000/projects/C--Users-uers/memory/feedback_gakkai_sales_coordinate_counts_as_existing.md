---
name: gakkai-sales-coordinate-counts-as-existing
description: 学会出展の営業先照合では、coordinate@（医学会併設企業展示コーディネート事業部）経由の出展申込も既存取引として扱い、新規向け文面を使わない
metadata:
  node_type: memory
  type: feedback
  originSessionId: d6166bbe-9454-46f2-9455-6fe75390623f
  modified: 2026-11-19T10:08:20.021Z
---

学会出展・協賛の営業候補を照合するとき、Gmail の検索はドメイン単位で seisaku-team@ を見る（coordinate@・eigyou@ はグループ受信なのでここに入る）。coordinate@ から一斉送信された「機器展示をお申込みの企業ご担当者様へ」の宛先に入っている会社は、当社の学会側の取引先なので既存取引として外す（2026-11-19 シスメックスの例。照合表では「過去接点」とされていた）。照合表の判定はそのまま信じず、送る前に Gmail で読み直す。

**Why:** 照合表は件名・社名の一致で判定しており、coordinate@ 経由の申込や過去の取引を「過去接点」「当社送付のみ」と誤って分類していた（テルモも既存取引なのに過去接点の扱いで、新規向けの定型文が作られていた）。

**How to apply:** 営業文面を作る前に `tools/gmail-search.mjs --user seisaku-team@orgiast.jp --query "from:<domain> OR to:<domain> OR cc:<domain>"` で各社を確認する。また、出典が前回（2026年）の大会なのに、2027年の大会に「ご出展されていた」と過去形で書く下書きが安いAIから出てくる。そのため、前回の回数と次回の回数を対応表にして指示に入れる。
