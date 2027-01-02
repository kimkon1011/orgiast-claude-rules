---
name: feedback-url-no-trailing-text
description: URLは必ずMarkdownリンク形式にし、直後に区切り無しで文章を続けない(ワンクリックで開けるように)
metadata: 
  node_type: memory
  type: feedback
  originSessionId: a32cf773-567b-4508-bb14-05b88d1d26c3
  modified: 2026-08-06T05:40:56.658Z
---

生URLの直後（空白無し）に日本語の句読点・括弧・文章を続けて書くと、リンククリック時に後続の文字までURLに巻き込まれ、壊れたURLとして404になる。

**Why:** 2026-07-22、学会協賛ナビ tokushoho ページ修正の完了報告で「本番デプロイ済みです（https://sponsor.gakkaisupport.jp/tokushoho）。他の項目...」と生URL直後に括弧・句読点・文章を区切り無く続けた → user がクリックしたらアドレスバーに末尾の日本語まで混入し404 → 「後ろの文字が混ざらないようにリンクを表示するようにルール化して」と明示要望。ONBOARDING §1.5.1.1 に反映済み（[[project-orgiast-onboarding-guide]]）。

**How to apply:**
- URL は必ず `[表示テキスト](URL)` の Markdown リンク形式で書く。生URLを文中にそのまま貼らない
- 生URLしか使えない場面では、直後を改行または半角スペースで区切り、日本語や句読点を隙間なく続けない
- URLの後に説明を続けたい時は「URL → 改行 → 説明文」の順にする（同一行でURLの後ろに文章を続けない）
- これは [[feedback-action-url-always]]（URLを必ず貼る）の補完ルール — 貼るだけでなく「壊れずクリックできる形」で貼る

**2026-08-05 再発**: 合同説明会LPの完了報告で「本番URL: https://godo-setsumeikai.vercel.app（変更なし）」と、ちょっとした注釈のつもりで生URL直後に全角括弧を隙間無く続けてしまい再度指摘された。「補足を一言添えたいだけだから」という油断が一番危ない — **注釈・雑多な一言でも例外なく Markdown リンク形式にする**。Markdownリンク `[text](url)` はリンク要素として閉じているので直後に文章を続けても安全（生URLの時だけ危険）、という違いを覚えておく。

**2026-08-06 3度目の再発→hookで絶対ルール化**: TETSUKO完了報告で「更新済みです（https://tetsuko.vercel.app）。」と全角括弧で生URLを囲みクリック不能に。kim「ルールで行わないってなったはず。ほんとうにやめてほしい。絶対ルールにして」。自己規律が3回破れたので **Stop hook `~/.claude/hooks/url-format-guard.ps1` で機械強制**（settings.json Stop に登録、bak=settings.json.bak.2026-08-06-url-guard）。検知=生URL(Markdownリンク`](url)`でない)が日本語/全角/CJK句読点に隙間なく隣接→block。回避タグ`[RAW-URL-OK]`。単体テスト6/6 PASS(Markdownリンク・URL+半角スペースは通す)。**教訓: 「絶対ルール」要望は自己規律でなくhookで実装する**（[[feedback-claude-settings-edit-authorized]] 追加系は無断可・要backup）。
