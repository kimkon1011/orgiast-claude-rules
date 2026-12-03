---
name: feedback-split-sessions-per-task
description: 1つの会話に多数の無関係タスクを積むと文脈肥大→品質低下・エラー増・コスト増(=「疲れた長ターン」)。タスク/トピックごとに新セッションを開く。継続は会話履歴でなくmemoryが担う。長くなったらClaudeから新セッションを提案する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: eabbb938-34b7-483f-86f1-cce3e59e25a9
  modified: 2026-08-20T04:51:02.151Z
---

**kim指摘(2026-08-16)**: 私が「疲れた長ターン」を頻発 → 解決策は**セッションを細かく分ける**こと。1つの巨大会話に配布・caching・巡回・課金調査…と多数の無関係タスクを積むと、毎ターン巨大履歴を再処理し文脈が肥大→**集中力低下・初歩ミス増・トークンコスト増**。これがまさに「疲れた長ターン」の正体。[[feedback-token-efficiency]] [[feedback-test-under-real-runtime-conditions]]

**How to apply**:
1. **タスク/トピックごとに新セッションを開く**(installer配布 / caching / 巡回スキャナ / 課金調査 は別セッション)。1セッション=1目的。
2. **継続性はmemoryが担保**(MEMORY.md索引＋topicファイル)。新セッションは0からでなく、関連memoryを読んで続きから入れる。だから安心して区切ってよい。長い会話履歴を"文脈の保存先"にしない。
3. **会話が多タスクで肥大してきたらClaude側から「ここで区切って、続きは新セッションで」と能動提案する**(userに気づかせる)。特に本番デプロイ等の重要作業は、散らかった長ターンの末尾でなく、清潔な新セッションで丁寧にやる。
4. 効果: 文脈クリーン=品質↑・エラー↓・コスト↓(巨大履歴の再処理が消える=キャッシュも効きやすい)。実装はCodex委譲で主ループを軽く保つ[[feedback-sonnet-as-default]]のと合わせ、監督ターンを短く保つ。
5. 区切る前に: 未完了タスクと再開手順をmemory/該当topicに書き、次セッションが迷わず続けられるようにする(/session-triage も活用)。

**運用の型(2026-08-19 実装・kim「次の作業のセッションの始め方をつくって」)**: 閉じる→開くを1本のループにした。kim の操作は**新セッションで `/session-start` と打つだけ**。
- **出口 `/session-close`**: 引き継ぎを画面に出すだけで終わらせず、**`~/.claude/next-session.md` に書き出す**(kim にコピペさせない)。見出し構成は固定(次の1目的/対象/完了条件/直前セッションの成果/残TODO/触る前に読む memory/未決)。既存の未着手 TODO を消さずに引き継ぐ。
- **入口 `/session-start`**(新規 skill `~/.claude/skills/session-start/SKILL.md`): next-session.md を読み → 「触る前に読む memory」を**本体まで実際に読み** → 目的を1件に確定(未定なら AskUserQuestion で1件選ばせる。候補は next-session.md の残TODO + session-handoffs.md + memory の未決) → 完了条件を検証手段込みで決める → 実装は Codex へ委譲 → 着手。
- **打ち忘れ保険 `~/.claude/hooks/next-session-notice.ps1`**(SessionStart hook・14本目): next-session.md が **24時間以内に更新**され、かつ**その版を未提示**の時だけ 1回 additionalContext で案内する(版ガード `.next-session-shown` に mtime を記録)。24h 超は黙る(放置分は /session-triage の担当)。日本語 ps1 なので **BOM+CRLF 必須**、context 注入なので **async は付けない**。
- **引き継ぎ票の自動更新 `~/.claude/hooks/handoff-autowrite.ps1`**(Stop hook): kim に毎回 `/session-close` を打たせないため、**応答に書いた「残TODO」を Stop hook が拾って `## 自動収集: <sid8>` ブロックだけを差し替える**。LLM を呼ばない=追加コストゼロ、残TODO の無いターンは何もしない。/session-close は着手時にこのブロックを `## 残TODO` へ統合して消す。人が整えるセクションは hook から一切触らない。
  **初版(2026-08-19)は実データで2つとも踏んだので必ずこの形にする(2026-08-20 修正)**:
  1. **誤抽出**: 起点を「`残TODO` を含む行」にしたら、**「残TODOはありません」と書いた応答の直後の無関係な箇条書き**を票に流し込んだ(別セッションの説明文3行が引き継ぎ票に入った)。→ 起点は**見出し/強調/行末コロンの形のみ**(`## 残TODO` / `**残TODO**` / `残TODO:`)に限定し、「箇条書き以外の本文が来たら打ち切る」を入れる。
  2. **並行セッションの票の奪い合い**: 単一ブロックにしたため、同時に動く別セッションが最後に Stop して**票を丸ごと奪った**。→ ブロックを**セッションID別**にし自分の分だけ差し替える。増殖防止に24h超の他セッションブロックは削除。
  実測(全PASS): 見出し形式は拾う/本文言及ではファイルのハッシュが変わらない/別セッションIDのブロックと共存して互いを消さない/人手セクションは1バイトも変わらない。
- **close を丸ごと自動化はしない(意図的)**: commit/push/PR と memory 永続化は勝手に走らせると事故る(未完成物の push・誤 memory)。自動化するのは「引き継ぎ票の鮮度維持」まで、判断が要る部分は `/session-close` に残す。閉じ忘れ自体は `session-purpose-gate.mjs` のドリフト検知が着手前に提案する。
- 区別: `session-handoffs.md` は /session-triage が作る「放置セッション再開一覧」で別物。`next-session.md` は「直前セッションからの引き継ぎ票」。

**hookで機械強制済み(2026-08-19)**: 自己規律だけでは守れず同じセッションに積み続けていたため `tools/session-purpose-gate.mjs` を配布(PR #14 に同梱)。SessionStart で `**[本セッションの目的]**` の1行宣言を要求し、UserPromptSubmit で目的ドリフト(トークン重なり<0.12 / 「別件」「ところで」「次は」等)を検知したら**着手前に** /session-close→新セッション を提案させる。16ターン超は肥大ナッジ。ブロックはしないので user が「続けて」と言えば継続。判定は純ローカルでAPI課金ゼロ、状態は `~/.claude/session-purpose/<session_id>.json`(14日で自動掃除)。誤検知抑制: 短文・継続語(続き/直して/テストして/ok/commit/push)・スラッシュのみは対象外。
