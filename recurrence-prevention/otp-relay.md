# OTP relay

## 目的

ふわが金さんへ確認コードを求めたとき、金さんが答える前に DWD でメールを読み、同じ Beeper チャットへ機械が返信する。

## 動き方

- 1分ごとに AI の依頼文を検索し、チャット ID は検索結果から得る。
- 依頼前20分から現在までの DWD メールを調べ、送信元ヒントを優先する。
- 金さんが先に回答済みなら送らない。曖昧なコードも送らない。
- `scope=otp-relay` の有効な承認がある場合だけ返信する。
- 生コードは送信本文だけに置き、state・台帳・標準出力には残さない。
- 個人メールの OTP は kim@orgiast.jp への転送が設定されるまで読めない。

承認記録の例（正規の承認機構から作る）:

```json
{"scope":"otp-relay","to":"*","approver":"kim","approvedAt":"…","source":"<金さんの返事のID>"}
```

## 止め方

- 環境変数 `OTP_RELAY=off` にする。
- `otp-relay` scope の承認を正規の承認機構で取り消す。
- Windows タスク `OrgiastOtpRelay` を削除する。

## 置き換え予定

- RULES-MASTER の「保護参照が既定経路」節。
- PR #3857 の need-resolver にある OTP 経路。
