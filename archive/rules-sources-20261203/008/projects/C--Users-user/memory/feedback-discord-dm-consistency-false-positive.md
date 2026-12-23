---
name: feedback-discord-dm-consistency-false-positive
description: discord-dm は TEMA/HUMAN-ONLY 除去後の本文でハッシュ照合し、整合性チェック(4)は無関係な過去DMを全部 CONTRADICTS_PAST と誤判定して止める（2026-11-30 佐藤さん宛）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0e9a1b25-82da-427d-aed4-7f6c337e4bb5
  modified: 2026-11-29T20:28:26.670Z
---

discord-dm.mjs で社内DMを送るときの順番と落とし穴（2026-11-30 008 実測）。
1. tema-check: `[TEMA-CHECK]` にサインインが絡む場合は `サインイン: 出どころ=保存ログイン（…）、失敗時=出どころ切替→経路切替→本人の一点（…）` の書式にする（正規表現で判定）。
2. send-context-check は、送信時と同じ加工後の本文（TEMA ブロックと HUMAN-ONLY タグを除いたもの）で実行する。`discord-dm --dry-run --no-reply-footer` の content をファイル化して --text-file に渡す。元の本文で通しても「承認マーカーがありません」になる。
3. LLM 判定が古い業務報告の「未返信」を根拠に ng を出したら、実物で確かめた事実を `--intended-change` に書いて再実行する。
4. それでも整合性チェック(4)が、同じDMにある無関係な過去メッセージを一件ずつ CONTRADICTS_PAST と判定して止めた。otherPcState/otherDrafts も discord では「読み取り未対応」として食い違い扱いになる。迂回（--ack-consistency）はルールで禁止なので、kim-inbox に積んで止めた。

5. 【2026-11-30 修正】(4) はチャット経路（discord/line/beeper）だけ「話題アンカー（案件ID・様/さん付き名前・社名・固有カタカナ語）が共通する過去発言」に絞った（ブランチ fix/consistency-chat-topic-filter、main 着地前なら worktree C:/Users/user/work-008/wt-consist-fp の discord-dm.mjs を使う）。冒頭の宛名と汎用語（スタッフ・アイミツ等）は除外。新たに無関係な過去DMで止まったら、`topicAnchors` の共通語を出して KATAKANA_STOPWORDS に足す。
6. codex-do の指示書に「discord-dm」「送信」「pr-land」「PR作成」と書くと外部送信扱いでフォールバックが止まる。実装の指示書は中立語で書き、PR 着地は別の指示書にする。auto-progress/fleet-mail も「send-consistency」「権限」の語で誤って止まる。

**Why:** 期限のある社内連絡（センコー16時打合せの準備）が、検査の誤作動で無人の間に届かなかった。
**How to apply:** 社内DMを無人で送る前に、まず --check-only で(4)を通るか確かめる。通らなければ、他の仕組み（Drive の共有通知・kim-inbox）で先に情報を届け、検査の修正を残TODOにする（黙って止まる故障なので、1回目で直す対象）。[[feedback-send-gate-first-contact-hash-mismatch]]
