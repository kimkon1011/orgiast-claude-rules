---
name: feedback-windows-curl-japanese-mojibake
description: user-PC の Git Bash で curl に日本語引数を渡すと CP932 で化ける。Google フォーム送信等は UTF-8 の JSON ファイル＋node fetch で送り、回答シートを読み戻す
metadata:
  node_type: memory
  type: feedback
  originSessionId: b48bd79d-5e2e-4762-a972-b6e8b673ba4f
  modified: 2026-11-09T02:17:56.191Z
---

2026-11-09、アサイン依頼フォーム（Google フォーム 1FAIpQLSdn2Iv…）へ `curl --data-urlencode "entry.x=日本語"` で送信したら、回答シート「アサイン依頼」マスター行が全て文字化け（Shift_JIS 誤解釈）。kim に「文字化けしてないかな」と指摘されて発覚。

**Why:** Windows の Git Bash から curl.exe に渡す argv の日本語が ANSI コードページで変換される。画面の「回答を記録しました」だけでは中身の正しさは分からない。

**How to apply:** 日本語を含む POST は UTF-8 で Write した JSON ファイルを `node -e "fetch(url,{method:'POST',body:new URLSearchParams(JSON.parse(fs.readFileSync(f,'utf8')))})"` で送る。送信後は必ず回答先シート（アサイン依頼 1a3VlFzk… の「マスター」タブ、範囲は複数行で読む。1行指定だと空が返る）を読み戻して文字列を照合する。

## 索引の要約
- フォーム送信は UTF-8 JSON＋node fetch、回答シートを読み戻す（2026-11-09 アサイン依頼で実害）
