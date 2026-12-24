---
name: feedback-case-status-read-group-dm-first
description: 案件の進捗（発注済みか・出荷・追跡番号）を答える前に、担当者が報告している Discord グループDMを discord-read-window.ps1 で読む。管理表・シートは更新が止まる
metadata:
  node_type: memory
  type: feedback
  originSessionId: ffd20032-25e4-472b-839e-c8431f5567f7
  modified: 2026-11-05T04:08:22.428Z
---

案件の「もう〜したか」「今どうなっているか」を判断・回答する前に、**担当者（アシスタント・プロデューサー）が報告している Discord グループDM を必ず読む**。Bot は入れないが `tools/discord-read-window.ps1 -Chat '<チャット名>' -Recent 80` で kim の操作ゼロで読める。

**Why:** 2026-11-05 C0039（阡周会イルミ）で、白石さんがグループDM「佐藤優奈, 白石秋子（土日：日中対応不可）」に 10/23 支払い・10/31 出荷・UPS 追跡番号まで報告していたのに、Claude は 10/9 で更新が止まったサプライヤー比較シートだけを見て「発注してください」と kim に手渡した。kim がスクショで指摘し「なぜ発見できないのか調べて再発防止を」と依頼。読むツールは既にあったのに、案件メモに連絡チャネルが書かれておらず、case-consult-sources skill にもグループDMの手順が無かった。

**How to apply:**
- 案件メモ（`~/.claude/daily-<案件>.md`）の先頭に「連絡チャネル」節を置き、グループDM名と読むコマンドを書く。無ければ担当者名で探して追記する
- 状況の回答・手渡し文を書く前に読み、報告に「グループDM（<名前>・最新日付）」を入れる。読めなければ「未確認」と書き、シートだけで断定しない
- case-consult-sources skill 3.5 節（PR #1567）。関連: [[discord-group-dm-read-via-uia]] [[project-c0039-illumination-cost-squeeze]] [[project-shiraishi-role-send-only]]
