---
name: project-checklist-review-3points-pending
description: 学会ブースチェックリスト抽出レビューの確認依頼3点はkim未回答、かつDocが前提とする管理画面の変更導線が実は2点欠けている
metadata:
  type: project
  originSessionId: headless-auto-session-2026-09-09-10
  modified: 2026-09-08T17:15:52.815Z
---

2026-09-07 のチェックリスト抽出レビュー Doc（https://docs.google.com/a/orgiast.jp/document/d/1Q-sgNCmK2_6CLTcDtXx6OIDONcOL27o7Raz2mVYnLZ0/edit）末尾「確認をお願いしたい判断（3点）」が kim 未回答（2026-09-09 時点、Discord 検索でも関連返信なし）。

**Why 重要**: Doc は3点とも「気に入らなければ管理画面(`ChecklistAdmin.html`)で変更できる」という前提で書かれている。2026-09-09 の自動セッションで実際に管理画面のコードを調べたところ、前提が一部崩れていた。

- ③スタッフ設営初日・撤収日が15件超(17/18件) → 「非表示」ボタンで対応**可能**（`src/ui/ChecklistAdmin.html` 165-169行目、`i.active=false` → `Checklist_adminUpsert`）。kim が多いと感じたら自分で数クリックで減らせる。
- ①現場立会者をディレクターに割当（プロデューサーが正しい場合は移したい） → 管理画面に role 編集欄が**存在しない**。バックエンド`Checklist_adminUpsert`(`src/Checklist.js:945`)はitem.roleを受け付けるが、UI側(`addRole()`含む)は新規作成時にしかroleを設定できない。
- ②箱別(JITBOX/展示台/ロゴボックス)積込完了写真をディレクターの1項目に統合 → 項目分割機能が**存在しない**。「新規追加+旧項目非表示」の手動回避しかない。

**How to apply**:
- kim がデフォルト(①ディレクター割当のまま／②写真統合のまま)で良ければ何もしなくてよい。③だけ管理画面から自分で調整可能と伝える。
- kim が①か②を変えたい場合、または今後同種の「役割編集」「項目分割」ニーズが出た場合は、`src/ui/ChecklistAdmin.html` に role 編集`<select>`と分割(複製)ボタンを追加する小さな実装が必要。バックエンドは既に対応済みなのでUI追加のみで済む見込み。
- 実装先はブース制作アプリ repo (`c:\Users\uers\Downloads\ブース制作アプリ`)。**この repo はリモート未設定・CIなし・他セッション由来の大量の未コミット差分(`src/Code.js`等)が常駐**しており、通常の「ブランチ→PR→CI green→マージ」workflow が使えない。着手前に `git status --porcelain` で自分の変更だけになるクリーンな状態を作る（stashではなく、無関係差分の持ち主セッションを先に確認する）か、専用worktreeを切ってから作業する。[[feedback_concurrent_sessions_share_worktree]]

関連: [[feedback_gas_ui_menu_headless_test_split]]
