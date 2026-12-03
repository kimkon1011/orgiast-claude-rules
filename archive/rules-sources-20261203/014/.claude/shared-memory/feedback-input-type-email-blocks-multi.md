---
count: 2
name: feedback-input-type-email-blocks-multi
description: フォーム値がサーバー検証に届かない時は、まずHTML入力のブラウザ標準制約(type/pattern/required)を疑う
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 177e5955-7a36-4d71-b9ae-d8a1088ca497
---

anniversary-mail の宛先メール欄でカンマ区切り複数アドレス（`kasama@dimplex.jp,kasama@bgman.biz`）が「3回」エラーになった。過去2回はサーバー側 `parseEmailList` ばかり直して直らなかった。真因は入力欄が `<input type="email">` で、**ブラウザ標準の HTML5 バリデーションがカンマをサーバー到達前に弾いていた**（「"@"に続く文字列に記号「,」を使用しないでください」）。`parseEmailList` は正しく動いていたが一度も発動していなかった。

**Why:** 単一 `type="email"` はカンマ区切り複数アドレスを許容しない（複数許容には `multiple` 属性が要るが、`;`/読点/空白区切りは通らない）。サーバー側検証をいくら直しても、値がそこに届いていなければ無意味。

**How to apply:**
- フォーム入力の値が「サーバーに届く前に」拒否されている症状（送信ボタンが効かない/ネイティブなツールチップ風エラー）では、**まず DOM の input を見る**。`type` / `pattern` / `required` / `maxlength` などブラウザ標準制約を最初に疑う。サーバーロジックは後回し。
- 複数値やカスタム書式を1欄で受けるなら `type="text"` + `inputMode="email"` にして、検証はサーバー（`parseEmailList` 等）に一本化する。単一の送信者/ログイン欄は `type="email"` のままでよい。
- 再発（2回目以降）は「前回と同じ層」を直している疑い。層（クライアントDOM / ネットワーク / サーバー）を切り替えて調べる。スクショで実UIのエラー文言を読むと層が一発で分かる（今回もスクショで即判明）。
- 検証は必ず実ブラウザで: Playwright で `input.checkValidity()===true` / `validationMessage===""` を assert（本番URLに対して）。関連 [[feedback-execute-verify-before-done]]

## 索引の要約
- フォーム値がサーバー検証に届かない時はまずHTML入力のブラウザ標準制約(type=email等)を疑う