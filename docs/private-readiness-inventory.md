# 共通ルールの非公開化前点検

対象は c1853a0 の追跡ファイル。GitHub の通常・raw・API・アーカイブ・短縮URL、clone、変数経由の取得、Muse・ふわ・グロボ・Grok の記載と生成元を照合した。行番号は変更前。外部の保存済みプロンプトや各端末の資格情報は未確認。

**先に各PCの更新経路を切り替える。** 非公開化後は同期ツール自身を旧経路で直せなくなる。閲覧サイトは決まりと手順だけを配る。導入コード・指示JSON・日報・画像をそこに追加しない。

## 1. 公開取得に依存するコード

表内のパスは tools/ 起点。HTTPS Git は資格情報ヘルパー等が既に使える環境なら動く。対話なしの実行ユーザーでも読めるか確認する。認証済み API は対象リポジトリに限定し、任意の上書きURLや転送先に資格情報を渡さない。

| ファイルと行 | 失敗する処理 | 移行案 |
|---|---|---|
| onboarding-sync.mjs:38,276–284,297,369,885 | ONBOARDING の Contents API と raw 代替、ZIP、履歴 fetch、mission の raw | 認証済み Git の同じコミットから本文と配布物を読む。代替も認証付きにする |
| onboarding-sync.ps1:32,119,335,342,415 | raw 本文、案内文と ZIP | 同じ経路に統一し、案内はローカル版へ |
| fleet-agent.mjs:26,384–386、fleet-poller.mjs:30,129、fleet-poller.ps1:274 | 指示・コマンド JSON の定期取得 | 各実行主体で認証済み Contents API を使い、取得失敗を指示ゼロと区別 |
| version-drift.mjs:9,96、interaction-adoption.mjs:10,22 | 未認証の main ツリー照合 | 認証済み Trees API か更新済み origin/main を使う |
| claude-pace-report-watch.mjs:19,23–28 | GH_TOKEN がないと未認証で日報確認 | 認証済み gh を代替にし、権限不足と日報欠落を区別 |
| deadline-visit-selftest-run.ps1:8,14 | 指定 ref の試験資材を raw 取得 | 認証済み checkout から同じ ref を読む |
| feedback-kit/widget/install.mjs:18,68,149、feedback-form-gate.mjs:214 | 部品取得、再導入コマンドと案内 | 認証済み作業ツリーから本体・部品をまとめて配布 |
| instagram/publish-media.mjs:54–56,81–90,167,190–211、instagram/README.md:18,43 | 書き込みは認証済みでも raw の読み戻しと外部サービスの画像取得が失敗 | 公開承認済み画像だけを別の配信先に移し匿名 GET を確認 |
| auto-session-launcher.mjs:193–194、fleet-directive-send.mjs:261、claude-pace-report-publish.mjs:70、stuck-pr-sweeper.mjs:336（対象リポジトリ選択時） | HTTPS clone | 実行アカウントの Git 認証を確認。書き込みは従来の権限の範囲で行う |
| 下表の bootstrap、install、fleet-fix、nightly、restore | 初回・復旧用の直接取得 | 下表参照 |

commit-landed.mjs:19,64–65、gh-login-oneclick.ps1:162,186,203,220、quota-sweep.mjs:503,514 は認証付き。is.gd の直接呼び出しは追跡ファイル内に見当たらない。

## 2. 他PC・社員PCへの導入と復旧

| ファイルと行 | 前提と移行案 |
|---|---|
| STANDARD-PC-SETUP.md:24,30,58,69,173,296、docs/SETUP-MAC.md:18 | 手順自体とインストーラー、ONBOARDING が raw。初回は認証済みの社内配布から取得し、その後の Git 認証も検証。296 は curl 許可例で認証は付かない |
| VM-SETUP.md:35、docs/X-0019-ai-seo-agent-runbook.md:77,107、docs/session-auto-relaunch-setup.md:7 | VM・常駐機の clone、再起動用の raw 指示。実行主体の認証後にローカル手順を読む |
| tools/bootstrap.ps1:8,26、tools/bootstrap.sh:24、tools/install-orgiast.ps1:188,255,273、tools/install-orgiast.sh:56 | clone と ZIP。Git 未導入時にも入手できる社内配布物を用意し、ZIP 代替を含めて移行 |
| tools/fleet-fix-now.ps1:4,15,45,55、tools/nightly-bootstrap.ps1:114,180、tools/restore-claude-from-drive.ps1:105–107 | 修復スクリプト本体の raw、ZIP、clone。復旧用配布物と無人 Git 認証を事前確認 |
| tools/keyserve-enroll.mjs:12,21、tools/interaction-rollout.mjs:132、tools/feedback-kit/widget/INSTALL.md:81 | 貼り付け用コマンドにも raw が残る。生成元で社内配布または認証済みローカル版へ変更 |
| kimari/R-1045.md:28,37,39、R-1081.md:30–32、R-1082.md:18、R-1085.md:23（同ディレクトリ） | 導入コマンド、hook 代替取得、レポーターの clone。旧プロンプトも更新 |
| RULES-MASTER.md:4959,4977,4982,10423,10442,10510–10511,10569,10724 | 同じ導入指示と raw 失敗時の再案内。認証済み取得と社内配布に揃える |

## 3. ログインできないAIの読み先

| 指示・生成元 | 影響と移行案 |
|---|---|
| INDEX.md:6,8、tools/board-to-github.mjs:461,463 | 全AIに鍵不要・raw 接頭辞を案内。生成版では合言葉付き目次から相対リンクをたどる。外部の is.gd/orgiast_kimari は旧 raw 宛てのため、保存済み指示を直接更新する。短縮先に合言葉を載せない |
| config/fuwa-canonical-audit.json:39、ONBOARDING.md:5、RULES-MASTER.md:81423 | 正本を読む指示。GitHub に入れない読み手には目次と該当 R 番号を案内。監査設定自体は配布しない |
| portable-knowhow/README.md:17,101、hot.md:20、41_*.md:5–7,24–25,52（同ディレクトリ） | 全AIへの配布手順と正本ポインタ。RULES-MASTER.md は対象外。各記事末尾も含め、閲覧用の案内には該当する決まりの相対パスを添える |
| portable-knowhow/ の該当記事（ファイル番号:行） | Muse・ふわ・グロボ・Grok のいずれかを含む記事の正本参照は 14:75、17:53、18:53、23:69、24「確かめず」:35、25:42、31:14、32:12、33:12、34:46、36:27、37:17、40「長期的」:33、41:52、42:13、43:162。共通の末尾案内を更新する |
| docs/claude-pace-report.md:9、tools/lib/claude-pace-report-core.mjs:6–7、reports/claude-pace/2026-11-28.md:102 〜 2026-12-27.md:105（26日分） | ふわ用 latest.json は対象外。認証可能な中継で必要な集計だけを渡す。過去分の一括編集より先に生成元を直す |

## 4. 人が参照するだけのリンク

| 集計対象 | 延べ件数 |
|---|---:|
| Markdown 内の当該リポジトリへの絶対URL。全278件から導入25件、AI向け案内・共通正本ポインタ78件、画像配信例2件を除外 | 173 |

## 5. GitHub Actions

実測分数は YAML から判定できない。以下は待ち時間を含まないジョブ単位の上限。時刻は日本時間。

| .github/workflows/ | 契機 | 処理と上限 |
|---|---|---|
| auto-merge.yml | PR 作成・更新・ラベル追加・再開、PR レビュー、check suite 完了、手動 | 自動マージ条件確認と設定、10分 |
| ci.yml | main 宛て PR、main push、手動 | Ubuntu のテスト、ガード、構文、索引・正本検査、10分 |
| clean-install.yml | bootstrap、install-orgiast.ps1、verify-setup、setup、manifest、onboarding-sync、knowledge-pack、fixture、ensure-run-hidden、register-hooks、自身の指定パス変更を含む PR、手動 | Windows 新規導入、25分 |
| cost-improve-watchdog.yml | 毎日11時10分、手動 | 改善監視、10分 |
| cost-monitor.yml | 毎日8時、手動 | 費用報告、10分 |
| fleet-triage.yml | 毎日9時23分、手動 | 稼働確認と報告、10分 |
| test.yml | 全PR、main push | Windows 25分、Ubuntu 15分。並列なら最長25分、合計上限40分 |

main 宛て PR と main push で ci.yml と test.yml の Ubuntu が tools 直下の Node 試験と selftest-guards を重複実行する。グループ名が別なので相互キャンセルされない。test.yml は自動探索の範囲が広く、Windows の PowerShell 検査もある。ci.yml 固有の構文・索引・正本検査と、保護設定が参照する Windows の test 名を維持した上で Ubuntu の重複分を統合できる。
