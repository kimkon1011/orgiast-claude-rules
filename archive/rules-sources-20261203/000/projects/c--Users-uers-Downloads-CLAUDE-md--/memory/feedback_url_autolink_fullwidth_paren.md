---
name: feedback-url-autolink-fullwidth-paren
description: "生URLを全角括弧や日本語の直前に置くと、自動リンクが後ろの文字まで巻き込む。URLは必ず [名前](URL) 形式で書く"
metadata:
  node_type: memory
  type: feedback
  originSessionId: a733e8a9-360a-46b8-81f6-00e7c43e3be9
  modified: 2026-10-05T06:00:12.029Z
---

生URLを全角括弧で囲んだり、すぐ後に日本語を続けたりすると、VSCode の自動リンクが `）が自動で開く。kim@...` までURLとして取り込み、壊れたリンクになる（2026-10-02 kim 指摘「リンクの範囲がおかしい」）。

**Why:** 全角の `）` や日本語は URL の区切り文字として扱われない。リンクを開けないと kim が手で直すことになり、手間がかかる。
**How to apply:** URL は必ず `[Neon の画面](https://console.neon.tech)` のようなマークダウンリンクで書く。生URLを本文に置かない。開く操作そのものも、可能なら Claude 側で起動しておく（ダブルクリックも省く）。関連: [[feedback-minimize-user-work-absolute]]

**2026-10-05 再発の真因:** ①グローバル CLAUDE.md のアカウント併記ルールの書式例が `<URL>（**アカウント**で開く）` と生URL＋全角括弧そのものだった（常時ロードの指示が禁止形を指定）→ `[名前](URL)（…）` に修正 ②`hooks/url-format-guard.ps1` が `stop_hook_active` で skip しており、別 gate の差し戻し後の応答が無検査で通った → 再生成時も検査（3回上限）＋ `last_assistant_message` 優先に修正。
