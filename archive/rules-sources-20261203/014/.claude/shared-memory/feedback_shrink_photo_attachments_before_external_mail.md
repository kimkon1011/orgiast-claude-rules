---
name: feedback-shrink-photo-attachments-before-external-mail
description: 社外メールにスマホ写真を添付するときは1MB未満に縮小し、送信後に postmaster の差し戻しを必ず確認する
metadata:
  node_type: memory
  type: feedback
  originSessionId: f04d6d57-dd0a-4113-8e47-870ec5381a95
  modified: 2026-11-05T06:55:02.467Z
---

社外へメールで写真を添付するときは、送る前に幅1400px程度・1MB未満に縮小する。EXIF の向きは System.Drawing では反映されないので、縮小後の画像を Read で見て向きを確かめる。送信後は `gmail-search --query "newer_than:1h from:postmaster"` で差し戻しが無いかを確認してから「送った」と報告する。

**Why:** 2026-11-05、V220d の車検見積でガレージギルド（biglobe のアドレス、softbank へ転送）に 3.5MB の車検証写真を送った。転送先がサイズ超過で差し戻したのに、送信 API の成功だけを見て kim に「送りました」と報告し、次の確認で初めて気付いた。小さな整備工場や個人事業者は、容量の小さいプロバイダメールや携帯への転送を使っていることが多い。

**How to apply:** `gmail-draft.mjs --attach` に写真を渡す前に縮小する。送信成功の報告は、差し戻しの確認を終えてから書く。関連: [[feedback-ack-reason-no-completion-words]]
