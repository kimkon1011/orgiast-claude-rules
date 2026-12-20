---
name: feedback-codex-upload-script-rerun-duplicates
description: Codex に Drive 権限の読み戻しなど「読むだけ」を頼むと、手元の upload_tmp.mjs を再実行して同名ファイルが増える。指示に「作成系スクリプトは実行しない」を必ず書く（2026-11-16 鹿沼で2件重複）
metadata:
  node_type: memory
  type: feedback
  originSessionId: a9d75ad9-2a1e-4630-99b6-1f5d0aa644f3
  modified: 2026-11-16T06:26:31.951Z
---

user-PC の Drive は drive-upload.mjs が invalid_grant、Drive MCP の create_file はファイル参照（sha256:）不可の席がある。その時は Codex に gws 中継（tools/lib/gws-proxy.mjs の gwsFetch＋GWS_MARKER、multipart で https://www.googleapis.com/upload/drive/v3/files）で上げさせると通る（PDF 1.3MB・CSV→Sheets変換・txt→Docs変換とも成功、size/name を読み戻せる）。

ただし、中継の permissions.list は 403。権限は files.get の fields=permissions(emailAddress,role) で読み戻せる。share_file は組織承認が要る席がある。

**Why:** 2026-11-16 鹿沼 261219KNM で、権限の読み戻しを頼んだ Codex が切り分けで upload_tmp.mjs を再実行し、確定版案シートと文面ドキュメントの重複2件が増えた。削除は kim の許可後のみのため残り、kim に削除可否を聞く手間が増えた。

**How to apply:** 読み取り専用の依頼文には「upload_tmp.mjs など作成・変更系スクリプトを実行しない、GET のみ」と明記し、権限は files.get の permissions で読ませる。アップロード用スクリプトは使い終わったら残さない。関連: [[project-user-pc-gws-403-drive-upload]]

## 索引の要約
- Drive 上げは gws 中継、権限は files.get の permissions で読む（2026-11-16 鹿沼）
