---
name: reference-seisaku-team-gmail-draft-route
description: 制作チーム（seisaku-team@orgiast.jp）名義の Gmail 下書きは tools/gmail-draft.mjs（DWD・gmail.compose 委任済み）で直接作れる。kim に From 切替を頼まない
metadata:
  node_type: memory
  type: reference
  originSessionId: e592efa6-760a-4717-b14d-897f204d00cc
  modified: 2026-10-22T01:28:00.347Z
---

`seisaku-team@orgiast.jp` の受信箱に**直接**下書きを作る経路がある（2026-09-22 実測・追加設定不要）。

```
node C:/Users/uers/Downloads/orgiast-claude-rules/tools/gmail-draft.mjs --to <外部宛> --subject "<件名>" --body-file <本文ファイル> --json
node C:/Users/uers/Downloads/orgiast-claude-rules/tools/gmail-search.mjs --user seisaku-team@orgiast.jp --query "in:drafts subject:<件名>" --json   # 読み戻し
```

- 既定の user が seisaku-team@orgiast.jp。`--user` で他の orgiast.jp アカウントも可。`--delete <draftId>` で取り消し。送信 API は実装していない（下書きまで）。
- Gmail MCP（claude.ai コネクタ）は認証アカウント kim@ にしか下書きを作れず、`from` 指定もできない。**共有アカウント名義が要る時は MCP ではなくこちら**。
- 詳細: `orgiast-claude-rules/docs/shared-account-gmail-draft-route.md`
- **PDF 添付付き下書きも作れる（2026-10-22 実測）**: gmail-draft.mjs は添付非対応だが、同じ SA 鍵で `sub=kim@orgiast.jp` + scope `drive`（drive.readonly は未委任）のトークンを作れば、Sheets は `docs.google.com/spreadsheets/d/<id>/export?format=pdf&gid=<見積シートgid>&range=A1%3AN38`、Docs は Drive API `files/<id>/export?mimeType=application/pdf` で PDF 化でき、multipart/mixed の raw を seisaku-team@ の drafts に POST すれば添付付き下書きになる。見積書は gid を必ず sheets 一覧で確認（解説シートを誤出力しかけた）。kim に「PDF を書き出して添付して」と頼まない。

**Why:** 2026-10-02 プロテク吉田様宛の案内メールで「seisaku-team で」と言われたのに、MCP の schema に from が無いのを見て「kim が From を切り替えて」と手作業を渡した。経路は9/22に作られていたが memory 索引に無く、発見できなかった。

**How to apply:** 「○○（共有アドレス）で下書き」「制作チームから送る」と言われたら最初にこのツールを使う。内部宛は従来どおり block される（[[feedback-describe-live-artifact-not-code]] の照合も同時に行う）。
