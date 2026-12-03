---
name: reference-orgiast-wordpress-site
description: "orgiast.jp 公式サイト(WordPress)の構造と編集経路。/staff/{slug} は記事ではなく「WPユーザーのプロフィール情報」欄"
metadata: 
  node_type: memory
  type: reference
  originSessionId: 70f21469-faee-48d0-84ee-8557eff6db18
  modified: 2026-08-25T13:53:09.895Z
---

# orgiast.jp 公式サイト（WordPress）

- WP 本体は **`/wp/` 配下**。管理画面 `https://www.orgiast.jp/wp/wp-admin/`、ログイン `https://www.orgiast.jp/wp/wp-login.php`（画像認証なし＝自動ログイン可）
- 認証情報は **`~/.claude/orgiast-wp.env`**（2026-08-25 kim より受領、再聞き禁止）。ユーザー名 `orgiast_admin`
- WordPress **5.0.3** / テーマ `orgiast_1902`。ダッシュボードに「**WP・プラグインの更新は行わないこと**」と明記 → 更新系操作は禁止
- 主要プラグイン: CPT UI / ACF(カスタムフィールド) / All in One SEO / SiteGuard / JWT Authentication / Smart Slider / Shared Files

## `/staff/{slug}` は投稿でも固定ページでもない（探しても見つからない）

**著者アーカイブの URL ベースを `staff` に書き換えたもの**で、本文は **WordPress ユーザーの「プロフィール情報」(user description) 欄**。だから:

- 管理画面の左メニューに「スタッフ」は無い（正常）
- REST の posts/pages 検索・サイトマップにも出てこない
- 編集場所は **ユーザー → 該当ユーザー → プロフィール情報**。金功勇 は **user_id=4 / slug `kim`** → `…/wp-admin/user-edit.php?user_id=4`
- 公開側の確認は `https://www.orgiast.jp/staff/kim`、値だけなら `https://www.orgiast.jp/wp-json/wp/v2/users?per_page=20` の `description`（未認証で読める）
- 固定ページは6件のみ（company/services/flow/contactus/policy/contactform-complete）。会社概要は page_id=5

## CDP 自動操作の注意（実際に踏んだ罠）

WP のプロフィール編集フォームは送信ボタンが `name="submit"` なので、**`form.submit()` は「関数ではない」で落ちる**（ボタン要素が同名プロパティを覆う）。`document.querySelector('#submit').click()` を使う。落ちても画面上の textarea には新しい値が残るため、**保存できたように見えて実際は未保存**になる。必ず**ページを再読み込みしてサーバー値を読み直す**こと（[[feedback-execute-verify-before-done]]）。

**How to apply:** 公式サイトの文言修正は上記経路で Claude 側が完結できる（kim の手作業ゼロ）。会社情報の正誤判断は [[user-orgiast-group-profile]]、PR TIMES 側の一次ソースは [[reference-prtimes-press-kit-api]] を参照。

## 索引の要約
- /staff/{slug}=WPユーザーのプロフィール情報欄。認証は ~/.claude/orgiast-wp.env・更新禁止
