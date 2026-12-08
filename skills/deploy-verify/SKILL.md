---
name: deploy-verify
description: コード変更・デプロイ・cron・env・UI 変更後に Claude 側で検証まで完結させる2段検証手順。「デプロイして」「修正して反映」「直して」など変更を伴うタスクの完了報告前、および「テストして」「動作確認して」と言われたら必ずこのスキルを使う。「画面で確認してください」と user に振るのは禁止。
---
ルールはGitHubの kimkon1011/orgiast-claude-rules（RULES-MASTER）だけを見る。作業の前に毎回読む。
ルールを足すときも直すときも、書くのは正本だけ。CLAUDE.md・メモリー・スキル・AGENTS.md・指示欄など、正本以外には書き込まない。
