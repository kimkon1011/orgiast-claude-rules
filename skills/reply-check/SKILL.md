---
name: reply-check
description: 合言葉「返信チェック」。kim 宛で未返信の Messenger・LINE・メール・Discord を集め、返信案をチャットに並べて確認してもらい、OK が出たものだけ送る。状態は返信キュー（tools/reply-queue.mjs）が正本で、kim の修正は学習ループ（tools/reply-learning.mjs）に記録して次の案に効かせる。Discord の kim 宛は discord-autoreply.mjs が全件を承認なしで代理回答する（kim 2026-11-06 指示）。「返信チェック」「未返信チェック」「返事してないもの」「返信案を見せて」「/reply-check」と言われたら必ずこのスキルを使う。
---
ルールはGitHubの kimkon1011/orgiast-claude-rules（RULES-MASTER）だけを見る。作業の前に毎回読む。
ルールを足すときも直すときも、書くのは正本だけ。CLAUDE.md・メモリー・スキル・AGENTS.md・指示欄など、正本以外には書き込まない。
