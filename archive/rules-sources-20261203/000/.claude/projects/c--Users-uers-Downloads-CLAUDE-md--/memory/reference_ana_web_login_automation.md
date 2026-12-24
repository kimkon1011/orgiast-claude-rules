---
name: reference-ana-web-login-automation
description: ANA国内線の特典空席をClaude側で照会する時の実測（認証情報の所在・ログイン画面の罠・とくたびマイル休止）。2026-11-06
metadata:
  node_type: memory
  type: reference
  originSessionId: 23ed3cf7-e5b9-4f35-8106-76256cbbb29c
  modified: 2026-11-09T09:47:08.436Z
---

2026-11-06 実測（セッション 23ed3cf7）。

- 認証情報: AMC お客様番号とPWは社内マニュアル Drive Doc「社内マニュアル_NotebookLM連携_Part04」の「出張交通手配」節（ANAとく旅マイル項）にある。値は memory・ファイルに転記しない。照会スクリプトはメモリ上でだけ抽出する（DeepSeek 代替が指示に反して `.pw` に平文保存した実害あり→kim許可で削除）。
- ログイン画面: ヘッダー「ログイン」→ モーダル「会員ログインされる方へ」（中止する／ログイン）が出る。このモーダル内のログインを押さないと入力欄は出ない。`networkidle` 待ちは常時通信でタイムアウトするので `domcontentloaded`＋要素待ち。
- 誤判定の型: ページ全体の本文キーワード（SMS/認証コード）で2FA判定すると誤検知する。判定は URL 変化と visible な見出し・入力欄で行い、スクショと突き合わせる（担当AIの「ログイン成功」報告を鵜呑みにしない）→ [[feedback_verify_external_claims_by_readback]]
- とくたびマイル: 2026-10-27 告知分から一時休止（ANA公式 /ja/jp/guide/amc/award/domestic/toku-tabi/）。通常特典 羽田〜伊丹 0〜300マイル区間 L6,000/R6,500/H9,000（/ja/jp/amc/reference/tukau/award/dom/terms.html、2025-05-20更新）。
- ブラウザ操作は Codex が上限中だと DeepSeek/Gemini 代替が弱く、3回とも未達。急ぐ時は kim に [CLAUDE-IMPL-OK] を提示する選択肢を最初から出す。
