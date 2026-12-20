---
name: feedback-cheap-lane-research-fabricates-require-evidence
description: "Web調査（展示会・出展企業リスト等）を codex-do に渡すと cheap-first の deepseek が一般知識で企業名・会期を捏造する。指示書に lane: codex と証拠列（取得URL＋本文抜粋）を必須にする"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 39d3d7df-c6cf-426b-9867-e19b251c1a91
  modified: 2026-11-17T05:40:05.684Z
  count: 2
---

2026-11-17 打ち手4（展示会ブース）で、codex-do の cheap-first（deepseek）が「公式で確認」と書きながら、URL のない有名企業（コンテンツ東京に Netflix など）や11〜12月開催の展示会を混ぜたリストを出した。ローカルのファイルも、最初は0バイトの空ファイルが作られただけだった。

**Why:** cheap-first は、ファイルを作れば成功と判定する。そのため中身が捏造でも Codex 本体に回らない。

**How to apply:**
- 事実を集める調査の指示書は、先頭に `lane: codex` を書き、cheap-first を止める。
- 全行に「取得した URL」と「取得した本文の抜粋」を必須にする。抜粋がない行は「未確認」にする。
- 仕上げでは、Claude が WebFetch で3〜5件を抜き取り照合する。
- Codex の Google Drive コネクタは import_spreadsheet と share_file で Sheet を作れる。この PC（DELL）の gdoc-publish は「kim is calendar-only」、gdoc-create は SA 鍵がないため、どちらも使えない。drive-share も、Codex が作った Sheet には 403 になる。

関連: [[feedback-codex-do-no-help-flag-launches-codex]]

## 索引の要約
- 展示会リストで deepseek が企業名を捏造（2026-11-17）
