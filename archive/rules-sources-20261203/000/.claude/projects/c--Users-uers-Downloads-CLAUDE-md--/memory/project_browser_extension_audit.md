---
name: project-browser-extension-audit
description: 全社PCのブラウザ拡張の権限棚卸し（Sider発端）。実測値と判定基準、集約の仕組み。触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: d6d19c41-969d-4f06-b3bd-8bf11bdf73be
  modified: 2026-08-25T13:39:03.011Z
---

# ブラウザ拡張の全社棚卸し（2026-08-25 開始 / 発端 = Sider）

kim の問い「seisaku-team のPCに sider.ai が入っていたけど危なくない？」から着手。
**方針: 棚卸しして全社の一覧が揃ってから消す/ブロックを決める（kim 決定）。個別削除もポリシー配布もまだしない。**

## Sider の評価（実機 + 一次情報で確認済み）

- 実体: Chrome 拡張 `difoiogjjojoaoomphldepapgpbgkhkb` v5.32.1、**seisaku-team@orgiast.jp の Chrome Profile 13** のみ。
  導入 2026-08-07、`Local Extension Settings` は 08-25 も更新（＝稼働中）。**未ログイン**
  （ストレージに `seisaku-team`/`orgiast`/`accessToken` 等のマーカー 0 件）＝社内データ大量流出の痕跡は無い。
- 付与済み権限: `<all_urls>` + `cookies` + `userScripts` + `scripting` + `tabs` + `offscreen`
  + `declarativeNetRequest`、`withholding_permissions: false`（無制限）。
  → 技術的には全社内画面の内容・入力・セッションCookieを読める。
- 運営 = **Vidline Inc.（米国ボストン）**。中国系ではない。
- プライバシーポリシー（sider.ai/policies/privacy を curl で取得して確認）: **プロンプト/ページ内容の
  AI学習利用について記述が一切ない**（"train" は社員教育の文脈のみ、"model" の語ゼロ、LLM再委託先名ゼロ）。
  「収集＝あなたが閲覧・操作したコンテンツ」と広く書く。**コミュニケーション情報は99年保持**。
  広告Cookieでクロスサイト行動収集。共有先として Google/Cloudflare/Microsoft を挙げるのみ。
- 第三者評価: Incogni の AI拡張238本調査で **最もプライバシー侵襲的な3位**、
  「クエリとIPを外部アナリティクスへ送信」。LayerX ExtensionPedia も high risk。

## 実測: kim 開発機1台で 拡張168本 / HIGH 14種（2026-08-25）

判定 = 広域ホスト（`<all_urls>`/`*://*/*`/`http://*/*`/`https://*/*`）**かつ**機密API
（cookies, userScripts, debugger, desktopCapture, tabCapture, nativeMessaging, proxy, webRequest,
webRequestBlocking, history, management, privacy, clipboardRead）→ high。標準同梱は `builtin` で別枠。

**Sider より広く刺さっているものがあった**（＝Sider だけ消しても意味が薄い、が最大の学び）:
- `nlipoenfbbikpbjkfpfillcgkoblgpmj` **AwesomeScreenshot**（Cookie+画面録画+タブ録画・`<all_urls>`）が
  **kim / seisaku-team / cr / kim(Edge) の4アカウント**。Edge には旧ID `gpmljinohlbfgmeoaeceoajachkabijo` も。
- `pjnefijmagpdjfhhkpljicbbpicelgko` **Voice In**（clipboardRead + **debugger**）が seisaku-team / genbateam.toho。
  音声入力に debugger は過大。
- MEDIUM 側に `Record, Transcribe & ChatGPT for Google Meet`（全サイト権限・会議文字起こし）が kim/seisaku-team。
- 権限が用途に妥当で機械的削除対象にしないもの: Claude 拡張(Anthropic公式)/uBlock/ロボフォーム/MetaMask。

## 調査手順（再現用・Chrome を閉じずに読める）

- プロファイル→アカウント: `<User Data>/Local State` の `profile.info_cache[<dir>].user_name`
  （実データ: Default=kim, P2/P10/P11/P13/P14/P15/P3 に各アカウント。**P13=seisaku-team**）
- 拡張と権限: `<Profile>/Secure Preferences` の `extensions.settings.<id>.active_permissions`
  （`granted_permissions` は fallback）。`Preferences` にも一部入る。
- **表示名は `__MSG_appName__` になっている**ので `Extensions/<id>/<ver>/_locales/{ja,en}/messages.json` を
  引かないと人が読めない表になる（Sider も AwesomeScreenshot もこれ）。
- 利用痕跡: `History`（sqlite・**コピーしてから開く**）と `Local Extension Settings/<id>` の mtime。
  ログイン有無はストレージ内のマーカー**存在有無だけ**見る（値は読まない・出さない）。
- Windows の python は stdout が cp932 で絵文字が `UnicodeEncodeError` になる →
  `PYTHONIOENCODING=utf-8 PYTHONUTF8=1` を付ける。

## 集約の仕組み（**PR #45 マージ済み ec7672a / GAS デプロイ済み @5**）

既存のフリート点検に相乗りする（新しい認証情報を配らない）。詳細は [[project_fleet_status_sheet_sync]]。
- `tools/browser-extension-audit.mjs`（新規・**読み取り専用**）: 全ブラウザ/全プロファイルを走査してリスク判定。
- `tools/fleet-sheet-report.mjs`: `~/.claude/fleet-sheet.env` があるときだけ第2POST（`kind:'extensions'`）。
  既存 payload は不変（`kind` 無し＝従来動作。旧版PCを壊さない）。
- GAS `gas/fleet-status-sheet/`: `doPost` を `kind` で分岐、新タブ **`拡張機能監査`** に書く。
  既存の fleet status タブには触らない。**そのPCの行を全削除→追記で冪等**、`label` 空は 400 で拒否
  （全行一致で他PCの行を消すため）。
- `risk:'low'` かつ `builtin` の行は送らない（シート数千行化の防止）。

### 稼働状態（2026-08-25 実POSTまで検証済み）

- GAS は同一 deploymentId で再デプロイ（**URL 維持**）。実POST検証: 1回目 `appended:115` →
  2回目 `deleted:115, appended:115`（**連投で行が増えない**）/ `label` 空は `400 label_required`。
- 進捗確認は読み取り専用の `kind:'extensions-describe'` を Web App に POST（セルの中身は返らない）。
  実測: `{"pcCount":1,"totalRows":115,"byLabel":{"kim-PC":{"rows":115,"high":22}}}`
  `describeExtensionAudit` は CommandQueue のホワイトリストにも入れてある。
- 配布は `onboarding-sync.mjs` の `git -C repo pull --ff-only` 経由＝**各PCが次にセッションを開けば自動**
  （メンバーの手作業ゼロ）。実行は `fleet-poller.mjs` → `fleet-sheet-report.mjs`。
- **順序が重要**: GAS を先にデプロイしないと、旧 GAS が `kind` を無視して拡張ペイロードを
  ステータス行として書き、そのPCの status 行を空で上書きする。GAS → 検証 → main マージ の順で入れた。

### レビューで潰した欠陥（Codex 実装 → 監督レビュー。同種の再発に注意）

1. **名前解決が実ディレクトリ名と食い違う**: 実 Chrome は `Extensions/<id>/<version>_0/`。
   `manifest.version` を素で掘ると実環境では常に失敗して `__MSG_appName__` の表になる。
   **テストのフィクスチャも素の `<version>` で作られていた**ので緑のまま実環境だけ壊れる形だった
   （[[feedback_test_under_real_runtime_conditions]] と同型）。
2. POST が2本になったのに1本目失敗で2本目が飛ばず、`main().catch(()=>{})` が握り潰す
   → 「一度も届いていないのに誰も気付かない」（[[feedback_distributed_tooling_silent_noop]]）。
3. 人が読む表の有効列が `true/false`、拡張0本のプロファイルを「読めなかった」に混入。
4. Codex の作業用一時ファイル `.codex-task.md` が `git add -A` で毎回混ざる → `.gitignore` へ。

## 未対応 / 次

- 全社10台への配布と一覧の完成（各PCが次にセッションを開いた時点で自動報告）
  → **その後に kim が削除/ブロック方針を決める**。判断が必要なのは
  **Sider / AwesomeScreenshot / Voice In / Meet文字起こし系**。
- 既知バグ（別件）: `最終報告(JST)` に未来時刻が入る。`cost-loop-state.json` の値を
  `toJst` が二重にシフトしている疑い（既存の status 送信由来）。
- ブロックする場合の手段: `HKCU\SOFTWARE\Policies\Google\Chrome\ExtensionInstallBlocklist`
  （管理者権限不要・全プロファイルから自動アンインストール・レジストリ削除で復元可）。**まだ実行していない。**

## 索引の要約
- kim機1台で拡張168本/HIGH14種。AwesomeScreenshotはSiderより広い。判定基準と集約の仕組み
