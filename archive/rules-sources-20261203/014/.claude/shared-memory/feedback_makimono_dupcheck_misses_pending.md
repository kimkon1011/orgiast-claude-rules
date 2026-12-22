---
name: feedback-makimono-dupcheck-misses-pending
description: マキモノの重複確認 makimono-search.mjs は公開済みしか見ないので、審査待ち(pending)の同義巻物に当たらず重複出品を作る。出品前は --check で pending 一覧も突き合わせる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: ee4d9d91-fdce-4d65-a64a-d3be016deb5c
  modified: 2026-08-30T09:56:22.619Z
---

## 索引の要約

出品前の重複確認は `makimono-search.mjs` だけでは足りない。**pending は検索に出ない**ので `--check` の一覧も見る。

---

**`/session-close` の「重複確認」に使う `tools/makimono-search.mjs` は `/api/v1/search` を叩いており、
公開済み（published）しか返さない。審査待ち（pending）の巻物は1件もヒットしない。**
審査は人手なので pending は数十件・数日単位で滞留する。結果、**同じテーマを何度でも出品してしまう**。

**実害（2026-08-30）**: 「AIの記憶インデックスが読み込み上限で黙って切られる問題の検出と恒久対策」
(`sub_296a52ef`) を出品した直後に `--check` を実行して、2日前に出た
「AIの永続メモリ索引が読み込み上限で黙って切り捨てられる問題を直す」(`sub_f8442836`) が
**pending に居た**と判明した。検索では0件だったので気付けなかった。
引き継ぎ票に既にあった重複ペア `sub_b7a5ab7c` / `sub_734c6cfb`（MCPの「Connected」は疎通の証拠にならない系）
も**同じ原因**。単発のうっかりではなく**手順の欠陥**。

**現時点で取り下げ手段は無い**。`makimono-publish.mjs` のフラグは
`--submit / --check / --list / --scan / --dry / --notify / --ensure-key` 等だけで、
withdraw / cancel / delete は無く、API にも該当エンドポイントが露出していない。
出してしまったら**審査で落としてもらうしかない**ので、重複に気付いた時点で
「どちらを残すか」を添えて kim に申し送る。

**How to apply:**
- 出品前の重複確認は**2本立て**にする。片方だけでは当たらない。
  ```bash
  node <repo>/tools/makimono-search.mjs "<テーマ>"          # 公開済みのみ
  node <repo>/tools/makimono-publish.mjs --check            # 審査待ちのタイトル一覧
  ```
  `--check` の出力は**タイトルだけ**なので、テーマの言い換え（「切り捨てられる」/「切られる」、
  「直す」/「対策」）で見落とさないよう、**キーワードの語幹**で目視照合する
  （[[feedback-never-paraphrase-searchable-identifiers]] の逆で、ここは表記揺れを跨いで探す必要がある）。
- 恒久策として `makimono-search.mjs` 側に pending も混ぜて返す経路を足すのが本筋。
  未実装なので、当面は上の2本立てを `/session-close` の手順として守る。
- **出品してから `--check` する順序をやめる**。`--check` を**先に**実行してから `--submit` する。
  スキル本文は「出品後に必ず `--check --notify`」と書いてあるが、それは滞留報告のためであり、
  **重複確認には遅すぎる**。

**Why:** 重複出品は審査コストを増やすだけでなく、マーケット側で「どちらが正か」を
読み手に判断させることになり、参照経路としての価値を下げる。
検索が沈黙で0件を返すタイプの欠陥なので、**測らないと気付けない**
（[[feedback-checker-model-wrong-not-data]] / [[feedback-delegation-paths-fail-silently]]）。

> **正本は [[feedback_makimono_dedupe_misses_pending]]**（同主題の memory が3件ある）。
> 2026-08-30 に `makimono-publish.mjs` へ出品前ゲートが入り、手順としての2段目視は不要になった。
