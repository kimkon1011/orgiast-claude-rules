---
name: case-resume-check-newer-handover-doc
description: 案件の担当席は fleet-mail の移管連絡だけで判断せず、Drive 案件フォルダの「引継書_<案件ID>_…」の新しい方を必ず確認する（270621SIN で3日停止）
metadata:
  node_type: memory
  type: feedback
  originSessionId: b13dc7c7-cc90-44b7-9119-c5c3e42b66d7
  modified: 2026-11-09T03:09:50.493Z
---

担当席を判断する前に、Drive の案件フォルダ（制作＞01企画・提案）で `title contains '引継書'` を検索し、fleet-mail の移管連絡より新しい引継書があればそちらに従う。

**Why:** 2026-11-06、270621SIN（新興機械 MF-TOKYO）で、11/5 の user-PC 発「DELL は止めて」という fleet-mail を根拠に作業用014 が着手しなかった。実際には 11/6 09:37 JST に作業用011 が「kim の指示で続きは作業用014」という引継書を置いていた。その結果、11/13 締切のパースが 11/9 まで誰にも作られず、kim に「パース作ってくれた？」と聞かれて発覚した。

**How to apply:** /case-resume の直後に、①case STATE ②fleet-mail ③Drive の引継書 ④送信済みメールを時刻順に並べ、最新の指示に従う。食い違いがあっても止めず、取り消せる作業（社内向けの生成物）は進めてから報告する。関連: [[booth-perse-dual-provider-no-fallback]]
