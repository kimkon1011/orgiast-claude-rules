# 仕組みの実測試験

記録日時: 2026-12-03 05:40:24 JST。Windows / Node test runner。副作用は一時home内のダミーファイル・ローカルkim-inboxだけ。社外送信・他PC操作・プロセス停止なし。

## 実行コマンドと終了コード

作業ディレクトリ: C:\Users\uers\gb-reports\rules-review-onesource-0330\wt-codex2

|コマンド|終了コード|結果|
|---|---:|---|
|node --test tools/rules-single-canon.test.mjs tools/rules-governance.test.mjs tools/onboarding-sync.test.mjs tools/setup-manifest-onboarding.test.mjs|0|96/96合格|
|node --test tools/rules-codex2.test.mjs|1→0|初回ダミーerror文字列429が登録条件HTTP 429に一致せず1件失敗。fixture修正後3/3合格|
|node --test tools/rules-codex2.test.mjs tools/rules-governance.test.mjs tools/rules-single-canon.test.mjs|0|通知例外の追加修正後25/25合格（追加5件を含む）|
|git diff --check|0|空白不整合なし|
|node read-sheet.mjs|0|seisaku-team@orgiast.jpでSheets GETのみ。159行を取得|
|node ledger-dryrun.mjs|0|6ファイルを集計、addなし。各母数等式をassert|
|node replace-000.mjs|0|onboarding-sync --rules-only dry-run→実行とも0。初回8件のうち旧バックアップ7件を原文へ復元。稼働メモリー1件案内化・全件読み戻し|

## (a) rule-write-guard

実子プロセス tools/hooks/rule-write-guard.mjs のstdinにWrite入力を渡した。CLAUDE.md・memoryへの「必ず確認すること」は終了2・permissionDecision=deny。無害なproject会議記録は終了0。rules-write-gate.mjsは終了0でもJSONでdenyを返すプロトコルで、提案ファイルrule-proposalsを実際に作ることをassert。Write/Edit/MultiEdit、5種類の対象、案内2文の許可を確認。

## (b) グロボ直接実行

guardedExecで無害なnode子プロセス（マーカーファイル作成）を実行。急ぎフラグなしはstatus=2でマーカー未作成。kim発言・出典・依頼IDを備えた一時homeのダミーフラグは60分内status=0で作成、期限ちょうど以後status=2。未来の許可・別ID・60分超・署名情報のない旧フラグは拒否。実際の000に急ぎ許可は設定していない。

## (c) 上限停止の自動再開

usage-reset-resumeのダミー停止をtickに渡し、reset前は実行0回、reset以後に実node子プロセスがマーカーを作成、2回目は重複実行なし。6時間未再開の別レコードは、実ローカルkim-inboxをlistItemsで読み戻し1件、ふわ用stalled-usage-ID.jsonも読み戻し。case-limit-resume経路も同じ両保存先を読み戻した。

発見した不足: usage経路はinboxだけ、case経路はふわだけ。両経路を補強。通知のロック待ちを200msに限定し、通知例外でも再開は継続、失敗を記録して再試行する。EACCESを注入した2件の回帰試験で確認。Layer 1=状態遷移、Layer 2=実stdin・子プロセス・ファイル/inboxの読み戻し。UI変更がないためブラウザ試験は対象外。

## (d) ドットとCodexへの案内

Codexのリポ内案内はAGENTS.md.templateに存在し、下記の2文と一致する。000のC:/Users/uers/AGENTS.mdは正本未収録16段落があり保持。Codex=999の実機は他PC操作禁止の範囲なので未操作・未確認。再開条件は999で元本文を退避し正本段落一致を確認してから、そのPCのonboarding-syncを実行すること。

Dotはconfig/agents/docs/toolsの名前探索とふわ定義のdot対象を確認した範囲では専用配布ファイルを特定していない。配置案はDotの恒久指示欄。実UI・既存指示本文を取得し退避と段落一致を確認できることを再開条件とする。今回は他PC・外部UIへ書き込まない。

案内文（配布元RULES_NOTICE）:

ルールはGitHubの kimkon1011/orgiast-claude-rules（RULES-MASTER）だけを見る。作業の前に毎回読む。
ルールを足すときも直すときも、書くのは正本だけ。CLAUDE.md・メモリー・スキル・AGENTS.md・指示欄など、正本以外には書き込まない。


## 正本・ふわ定義の確認

ADD-TO-MASTERの9行すべてが正本に存在することを文字列一致でassert。既存「ルールはここだけに書く」は変更時の矛盾点検・長期利益点検を含むため重複追加なし。「依頼台帳は1枚だけ」に移行後archive/保管を明示。承認者は金さんだけの既存規定を維持。
config/fuwa-canonical-audit.jsonにはledger-integrityの4項目とunregistered-requestsの会話・全メール・Beeper全サービス/個人/グループが既存。

## 最終レビュー後の補強

- 段落照合は部分文字列一致から、正本マーカーを除いた段落全文の一致へ変更。元の8件も全文一致で再照合し全件0欠落。
- 過去の.memory-body-backup配下7件を原文へ復元し、今後は明示source-listでもバックアップを置換しない機械ガードを追加。最終状態は案内化1件・既存案内584件・保持1503件。
- 最終コマンド node --test tools/rules-codex2.test.mjs tools/rules-single-canon.test.mjs tools/rules-governance.test.mjs は27/27合格（追加7件）。重複を除いた関連検証は103件。
