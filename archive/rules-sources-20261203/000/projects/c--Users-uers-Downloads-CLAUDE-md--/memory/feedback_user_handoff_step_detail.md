---
name: feedback-user-handoff-step-detail
description: user に手作業依頼するときは 「どれを選ぶ/どれは触らない/完了判定の見え方」 を 毎 step に細書きする
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 040d887b-fc36-43a7-961f-8cd8218258d9
---

# 手作業依頼の step は 5 要素 を毎回書く

**ルール**: user に Discord / Vercel / Supabase / GCP 等 SaaS UI の手作業を依頼するとき、 各 step に必ず 5 要素を書く:

1. **直リンク URL** (§1.5.1 既存ルール)
2. **どの選択肢を選ぶか** (画面に並ぶ複数候補から 名前完全コピペで指示)
3. **これは触らない / の継承のまま** の項目を **明示** (画面に並んでいる が変更不要なものを 名前で指示)
4. **完了判定の見え方** (緑チェック ✅ / Save ボタン消える / バッジ表示 等、 user が「終わった」 と確信できる視覚条件)
5. **入力値は「略さないフル値」を「ワンクリックでコピペできる形」で** (下記)

## 第5要素の詳細 (2026-07-06 追加、 kim 明示要望「二度と略して作業者に面倒をかけるな」)

- **絶対に略さない**: scope / URL / ID / env 値などを短縮形で書かない。 例: `forms.body.readonly` ではなく **`https://www.googleapis.com/auth/forms.body.readonly`** とフル値。 UI 側が「フル値でないと invalid」 になるケースが多く、 略すと user が「スコープが正しくありません」 等のエラーで手戻りする (2026-07-06 DWD forms scope で実際に発生、 2 往復ロス)。
- **ワンクリックでコピペできる形**: 入力させる値は 1 値 = 1 コードフェンス で単独提示する (説明文と同じ行に混ぜない)。 コードブロックは UI 上でワンクリックコピーできるため。 複数値なら値ごとに別コードフェンスに分ける (まとめて 1 ブロックにすると 1 個だけ貼りたい時に困る)。
- **クリックだけで済むなら直リンク優先**: GCP API 有効化などはエラーメッセージが返す `console.developers.google.com/apis/api/.../overview?project=...` の直リンクをそのまま貼り、「開いて『有効にする』ボタンを押すだけ」 にする (コピペ0)。
- **やってはいけない例**: 「forms スコープを追加して」 (略しすぎ) / 「下記2つを追記」 と本文中にベタ書き (コピペしづらい) / 「https://www.googleapis.com/auth/ を頭に付けて」 (user に文字列連結させる = 手間)。

**Why**:
- Discord/Vercel/Supabase 等は 1 画面に多数の項目が並んでおり、 user は 「これも変える？」「これは元のまま？」 で迷う
- ステップが曖昧だと 1 step あたり 1〜3 往復のラリーが発生し、 5 分の作業が 20 分に膨らむ
- 2026-06-17 オージャスト営業日報の Discord bot 追加で 「メンバーとロール どっちも入れる？」「権限どれ？」 と 2 回逆質問された → ルール化

**How to apply**:
- step ごとに 「✅ する項目」 と 「触らない項目」 を 表 or リストで両方書く
- スクショベース UI なら画面に書いてある日本語そのまま引用 (`「メッセージを送信」` 等)
- 入力欄がある場合は コードフェンス で コピペ可能な文字列 を提示
- 「適切な権限」「必要なものだけ」 のような曖昧表現は禁止 → 具体的項目名を列挙

**完了判定パターン**:
- フォーム保存: 「Save ボタンが消える / Saved と緑表示」
- 権限トグル: 「該当行が ✅ 緑、 ページ離脱しても残る」
- 共有: 「dialog を閉じた後 file 右上に該当アバターが並ぶ」
- ▶実行: 「実行ログに Execution completed が出る」
- OAuth: 「リダイレクトで /dashboard 等に戻り、 connected バッジ等が表示」

**Related**:
- [[feedback-action-url-always]] §1.5.1 直リンク URL ルール (前提)
- [[feedback-ui-navigation-accuracy]] UI 案内の精度ルール (推測禁止)
- [[feedback-automate-everything-possible]] そもそも手作業を最小化
- ONBOARDING.md §1.5.2 で詳細版を保持

## 索引の要約
- [[feedback_shared_config_merge]]
