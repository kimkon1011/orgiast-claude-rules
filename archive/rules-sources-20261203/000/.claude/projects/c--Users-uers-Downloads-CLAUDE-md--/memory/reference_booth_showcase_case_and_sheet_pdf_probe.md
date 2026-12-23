---
name: reference_booth_showcase_case_and_sheet_pdf_probe
description: お客様に見せる実施計画書の見本はC0036(パーソル/メディアネットワーク JITW秋2026)。シート内の画像有無はgid別PDF書き出しで判定する
metadata:
  node_type: memory
  type: reference
  originSessionId: e46b2d4e-cc94-4a1d-b946-88804091239a
  modified: 2026-11-04T12:01:47.776Z
---

お客様に「実施計画書と制作フォルダの管理」の見本として見せる案件は **C0036**（メディアネットワーク／パーソルクロステクノロジー様 Japan IT Week 秋 2026/10、実施計画書 `1lHtj2XZTjs-485VzuK3fcYjF_XHsO398Y43igWBACgQ`）。2026-10-23 に主要8案件を比較して選定した。レイアウト（会場全体図・小間割・平面図）、搬入出計画（日別の車両・ドライバー・経路図）、05本番使用最終版の約30ファイルが揃っている。次点は C0040 メディカルアーツ様。図面は最良だが、搬入出の表にサンプル値（1986年・2023年）が残っている。社名伏せの見本用コピーは autopilot が作成済み（2026-11-04）。

**Why:** シートに貼った画像（over-grid image）は Sheets API の値に出ない。大きい実施計画書は Drive の xlsx export が `403 too large` になる。そのため「画像未確認」で止まりやすい。

**How to apply:** DWD（kim@orgiast.jp、scope は `auth/drive`。`drive.readonly` は unauthorized_client になる）でトークンを取得し、`docs.google.com/spreadsheets/d/<id>/export?format=pdf&gid=<sheetId>` でシートごとに PDF を書き出す。`/Subtype /Image` の数で画像の有無を判定し、Read で目視確認する。連続で書き出すと 429 が出るので、間隔を空ける。[[project_booth_production_app]]
