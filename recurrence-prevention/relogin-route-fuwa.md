# ふわ側の手順：Claude Code の再ログイン（SR-006）— 指示 20270102-2052-000-kaizen-relogin-grobo-route

正本は作戦ボード「決まり」タブ R-1635・R-088 と AGENTS.md。対象は `config/claude-auth-accounts.json`、経路は [マップ49](../portable-knowhow/49_ログイン・購入の成功経路マップ.md) の SR-006 を参照する。

## 1. 日次報告の前（毎回）

1. ふわVMで `node tools/claude-auth-sweep.mjs` を実行し、今回の `~/gb-reports/latest-claude-auth-sweep.md` の4行を日次報告に貼る。既定の120時間以内とログアウトは更新を試みる。送信には明示的な `--dispatch` が要る。確認だけの実行でも更新は動く。
2. 期限まで7日以内の行は、担当・期限・SR-006の到達段・時刻・依頼IDを記す。120時間超は期限確認の時刻を記し、早めに更新するときは `--hours 168` を使う。取得失敗は該当行に残し、設定と実行環境を直して再取得する。前回の報告や正常0件で補わない。
3. 更新できず依頼文ができたら、未決の同じ依頼を `node tools/grobo-request.mjs --list --open` で照合する。未依頼なら `node tools/claude-auth-sweep.mjs --dispatch` で共通の送信前照合を通す。中継（relayed）は到着確認前。ふわ宛てファイルは共有先への反映を確認し、同じ依頼を二重に送らない。
4. 担当（各PCの Claude Code、VMはふわ）が該当の `CLAUDE_CONFIG_DIR` で `claude auth login --claudeai` を起動する。更新試行の終了後は、グロボの着手に合わせて新しい承認URLをふわ経由で渡し、今回のログインを維持する。URL・認証情報は報告、依頼ファイル、台帳に残さない。
5. グロボは既存ブラウザの表示名と組織が AGENTS.md の指定に一致するときだけ承認ボタンを押す。入力欄・アカウント選択・不一致・不明時は何も押さない。担当が同じ設定で `claude auth status --json` を読み戻し、ログイン済みと期限延長を確かめて完了とする。

## 2. node が使えない場合

台帳の各設定で担当が手動で同じ status を取得し、期限・段・時刻を残す。共通の依頼と棚卸しの検査は node が使える担当環境で行う。グロボにコマンド実行を任せない。

## 3. 止め方

- `node tools/grobo-request.mjs --check-reply <id>` で返答を確認する。本人の操作が必要な入力欄・アカウント選択で停止した実記録がある場合だけ、同じ案件に `--record-reply <id> --status stopped --note "停止した段"` を記録する。本人・組織の不一致や不明は操作せず金さんへ知らせる。
- [本人入力の棚卸し](human-input-inventory-fuwa.md) の種類を `login-approval` とし、owner-claude-code・fuwa・grobo-request の結果、時刻、証跡（最後は `grobo-request:<id>`）を残す。検査に通った1操作だけを同じ文に `[棚卸し: case#item]` 付きで出す。支払い・送信・契約・削除・権限変更は通常の承認を維持する。

## 4. 自己点検

対象4件の期限確認数・取得失敗数・更新数・中継中の件数・停止記録のある本人操作数を照合する。着手応答だけで完了と書いていないか、本人にブラウザ承認を割り当てていないかを点検する。
