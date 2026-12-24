---
name: reference-line-pc-app-send-as-kim
description: 社員の個人LINEへ kim 名義で送るには、起動中のPC版LINEをキー操作＋スクショ確認で動かす（tools/line-pc-act.ps1）。2026-10-22 岡崎さん宛で送信成功
metadata:
  node_type: memory
  type: reference
  originSessionId: 22de4c4f-edb9-4995-9451-ebbf1127f3ee
  modified: 2026-10-22T06:03:05.594Z
---

社員の個人 LINE へ送る経路。連携bot（[[reference-line-oa-renkei-bot]]）は webhook が active:false のままで、宛先台帳も空（2026-10-22 時点）。そのため社員には届かない。

手順（2026-10-22 実測で成功）: `powershell -STA -File ~/.claude/tools/line-pc-act.ps1 -Action <shot|click|paste|key>`
- 毎回 LINE 本体（bin\current\LINE.exe）の最大ウィンドウを前面化し、操作後にスクリプトと同じフォルダへ line.png を撮る（tools 版なら ~/.claude/tools/line.png）。
- 検索欄の位置はウィンドウ相対で (260,89)、検索結果の1件目は (270,175)、入力欄は (880,900)。
- **宛先は表示名で探さない**。社員は表示名が本名でない（岡崎友里恵＝「yurie」）。相手が最近送った文面で検索する（メッセージ検索）と、トークが1件に絞れる。
- 入力欄に書きかけが残っていることがある。^a で全選択してから paste で置き換える。
- 送信前にスクショを撮り、宛先と本文を目で確かめてから {ENTER} で送る。
- UI Automation では文字が取れない（[[project-line-openchat-ai-news]]）。スクショで判定する。
- Clipboard.SetText はたまに失敗する。スクリプトは再試行と読み戻しを入れ、失敗したら貼り付けない。
