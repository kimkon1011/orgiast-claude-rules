---
name: reference-heteml-servers-and-renewal
description: heteml 2契約(orgiast/orgiastest)の収容ドメイン・契約期限・決済経路。毎年10月に更新、自動チャージのカード失効で止まる罠
metadata:
  node_type: memory
  type: reference
  originSessionId: 5b1c3cb7-997b-404a-8e01-9fd097506140
  modified: 2026-11-12T06:03:28.405Z
---

# heteml（GMOペパボ）2契約

- 正本: Drive「サーバー情報」Doc `1NzzQDdvRhwY7qmTqphS1yZi8wa88UTg4MgvdiNQ_mW8`（ログインID/PW・収容ドメイン一覧）、「ウェブサイト管理ログイン情報」Doc `1eLllahzpTeDQt0A8KT1D1XeYItEkqzbFlwYQhXUy75M`（FTP/WP）
- **第1サーバー ID orgiast**: 契約 11/01〜10/31 の12ヶ月、2026年は 27,720円/年。決済は おさいぽ！(ID orgiast123) のクレジットオートチャージ。2026-10-04 にカード決済エラー→2026-10-22 に kim がカードで更新済み（契約 2027-10-31 まで、入金確認メール実測）。orgiast.jp は PHP 7.4.33（heteml が独自に修正を当てて 10/22 11:24 に再開）。2026-10-29 info@toho-kogyo.com から不審メール配信→heteml が送信制限（解除はコントロールパネルでのパスワード変更のみ）→2026-11-02 Claude が Playwright で変更済み（一覧 `/mail/account/list/dm/<domain>/` を経由してから `jf_chgMailAccount('<user>')`。update URL 直打ちは /domain/ に戻される。条件: 英大小+数字 12〜16字、成功表示「パスワードを変更しました。」、POP3 pop3.heteml.jp:995 で新OK/旧NG を確認、新PWは「東邦鋼業 各種ログイン情報」Doc に上書き）。info@ は8宛先へ転送しているため PW 変更で受信は止まらない。2026-11-12 maeshima@ も同じ手順で変更済み（info@ へ転送＋サーバー保存）。masakazu.jp（三戸正和様所有・A レコード無しで SSL 更新失敗の通知が来ていた）は kim 承認で heteml から削除済み（ドメイン削除は jf_delDomain の confirm を accept、メール・サブドメインは消えるが /web/masakazu/ の扱いは文言に無い）。収容中で生きている自社サイト: orgiast.jp / toho-kogyo.com / yamabata.jp / airbosaka.com / hoiku100.jp / ipo.co.jp / orgiast-product.jp
- **第2サーバー ID orgiastest**: tetsuko.co.jp のメール(MX mx-proxy501/502.heteml.jp)が乗る。Web は Vercel へ移行済み。契約期限は kim@ に通知が来ておらず、管理画面での照会が必要
- 通知は no-reply@heteml.jp → kim@orgiast.jp、更新月15日に kanri@orgiast.jp にも届く
- 収容一覧のうち19ドメインは登録切れで放置（vrevent.net/remote-kizuna.com は RDAP 404 を実測、2026-10-22）

**How to apply:** 毎年9〜10月に heteml/おさいぽ！の決済エラーメールを Gmail で確認する。「サイトが502」の時は、まず heteml.jp 自体の応答と契約期限を見る。WP は orgiast.jp が 5.0.3 で更新禁止の運用（[[reference-orgiast-wordpress-site]]）。
