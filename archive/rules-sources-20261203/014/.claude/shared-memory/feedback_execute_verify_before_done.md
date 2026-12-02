---
name: feedback-execute-verify-before-done
description: コード/デプロイ/cron 変更後は Claude 側で動作検証まで完結。確認も含めて user に丸投げしない
metadata:
  node_type: memory
  type: feedback
  originSessionId: f4748d69-fba3-4ec3-8b97-c9c513a5987f
---

# 実行→検証→完了報告のサイクルを Claude 側で完結

**ルール**: コード変更／デプロイ／cron／env 追加など、何かを「動かした」と報告する前に、その挙動を Claude 側で観測して期待通りか検証する。「次回 cron 発火で確認できます」「明日のジョブで分かります」を user に丸投げしない。発火を強制し、結果ログを Claude が読んで初めて「確認完了」と言う。

**Why**:
- 2026-05-30 ブース制作アプリ ③ スケジュール生成: 「もう一度押して」を何度も依頼 → user から「実行→エラー検証までそちらで」と要望
- 2026-06-03 aujust-sales-automation の `GMAIL_POLL_USERS` 追加: 当初「次回 cron 発火後に Vercel ログで確認できます」と user に渡そうとした → 「確認もそちらでできるかな？」と指摘。`gh workflow run` で強制発火 → `gh run view --log` で response JSON 内 `dwd:***REDACTED***@orgiast.jp / dwd:***REDACTED***@orgiast.jp` 両方を確認 → 完了報告。**この検証導線をルール化せよ**との明示要望。
- 2026-06-08 同 aujust-sales-automation: 案件選択プルダウンに「20周年映像 _前金」が出ない件で deploy 後 user に「確認お願いします」と渡したら **2 連続でまた『出てこない』返答**。原因は (a) Supabase row cap 1000 で全件 fetch できていない (b) 同会社名別 customer の deals が picker filter で漏れる の 2 段重ね。user から「今後はすべての変更はテストまで自動でそちらでやってくれるかな」と明示要望 → **UI 変更も DB レベルで filter ロジックを再現実行して期待データが含まれるか assert してから user に渡す**。「user に画面で確認してもらう」を完了報告にしない。
- 2026-06-08 さらに同セッション: DB level の test だけで OK 報告した後 user から「テストした?」と確認 → 「実際の browser での UI 描画は未検証」と認めて Playwright e2e 自動化提案 → user 承認「**それは今後全ての Claude Code 開発でルール化して**」。**全プロジェクトで UI 変更時は browser-level e2e テスト(Playwright + auth-bypass session inject)まで Claude 側で完結させる**ことを恒久ルール化。
- 2026-06-12 同 aujust-sales-automation: staff fix / archive-stub / picker perf 改善をまとめて deploy → 「終わった」と完了報告 → user 確認 → 「名城大学の案件が無いと出る」発見 → 「**実装したあとに、すべてテストして問題ないかチェックしてから報告するというのを全体のルールに適用してくれるかな。ONBOARDING にも反映して**」と再強化要望。今回の脱落理由 = (a) Playwright e2e を新規追加 perf 用 spec で書いてなかった (b) ガベージ deal 172件 が picker の 1000 row cap を食ってる仕様変化を見落とした。**「変更したら必ず Playwright で実描画 assert」を absolute rule 化** (ONBOARDING §1.4.4 を「UI 限定」→「すべての変更で実テスト必須」に格上げ済み)。
- 2026-06-15 ブース制作アプリ C0021 schedule sheet 再構築: 「rebuild 完了 2479 セル再評価」と完了報告 → 実際は row 1 ラベル (`■制作スケジュール`/`開催日`/`作成日`) と row 6 ヘッダー (`日付`/`内容`) 全部未復元 (merge cell の non-top-left に setValue したため Sheets API 黙殺)。 user 怒り「**またルール違反**」「**どんなケースでも置きないように**」「**ONBOARDING にも反映して**」。 失敗パターン: GAS `Range.setValue` でも non-top-left merge セルへの書き込みは silent ignore。 検証層を Layer 1 (関数の戻り値) で止めて **書き込んだセルの実値を read-back する** Layer 2 を入れていなかった。
- 2026-06-17 ブース制作アプリ Upload dialog: 7.21MB PDF 添付 → 「読み込み中」で 5 分 hang → 「`reader.readAsDataURL` に修正、 backend 検証 OK、 user dialog を開き直してください」と報告 → user「**テストした？**」 → 認めて Node で OLD/NEW 両パターンを 7MB データで実行確認。 root cause: 私が「frontend 変更は browser でしか e2e 検証できない」と勝手に判断して、 Node で再現できる部分まで諦めていた。 user 「**テストは毎回するというルールじゃなかったっけ？どうして実行されなかったか原因をしらべて。 他のケースでも置きないように汎用的な対策にしてほしい**」。 → **generic ルール強化**: frontend 変更は **Node で再現可能なロジック (pure 関数 / V8 で同じ挙動の crash パターン) を必ず extract → Node test で assert** する。 標準 ブラウザ API (readAsDataURL 等 W3C File API) は spec を信頼可能だが、 ロジック層 / 既知 bug パターン (例: `String.fromCharCode.apply(null, hugeArray)` の stack overflow) は **必ず Node で再現テスト**。 「frontend だから手で確認してもらう」を完了報告とせず未完了 todo に残す。
- 2026-06-15 同 aujust-sales-automation で **同じルールを再び破った** (3 件連続): (a) /manual force-static 削除を typecheck pass で deploy → e2e なし → user 指摘で 後付け e2e (b) 配信停止ボタン分離を typecheck pass で deploy → e2e なし → user に「テストした？」と指摘 (c) テンプレ Application error の log 仕込みを deploy → user に「同じ操作試して」と振った (Playwright で再現 spec を自分で書けば確認できる)。 user 怒り「**なぜルールが適用されなかったかを調べて再発防止をして徹底的にルールが実行されるようにして、ONBOARDING にも反映して**」。 → 報告テンプレを ONBOARDING §1.4.4 に追加 (typecheck/deploy のみで Layer 1/2 が無い 5 行報告は完了報告と見なさない)、 失敗パターン表に 「typecheck pass のみ報告」「ハードリロードしてと user に頼む」「同じ操作試してと user に頼む」「cache のせいと早合点」 を明文化。 **これ以上同じ失敗を繰り返したらルールが機能していない証拠**、 次の再発時は hook 化 or 報告 block の機械的強制 を入れる。

**重要: 報告テンプレを 必ず使う**:
```
- 実装: <変更内容 1 行>
- typecheck: PASS ✅
- Layer 1: <script 名> → PASS ✅
- Layer 2: <spec 名> → e2e N passed ✅
- deploy: <commit hash> Vercel Ready ✅
```
Layer 1/2 が空の 5 行報告は **未完了 todo** として残す。 「短い修正だから不要」 という Skip 判断を内部で行うことを禁ずる。

**How to apply**:

検証パスは「ジョブ／関数の置かれている場所」によって違う。コードを動かした瞬間に「次にどう叩いて結果を見るか」を必ず決めてから push する。

### Web/API/cron 系の検証

| 動かしたもの | 強制発火 | 結果取得 |
|---|---|---|
| Vercel デプロイ | `vercel --prod` → `vercel inspect <url>` で `status ● Ready` 確認 | `vercel logs <url>` または対象 endpoint に curl |
| Vercel cron (vercel.json) | URL に curl + `?token=***REDACTED*** または `Authorization: Bearer` | response JSON を直接読む |
| GitHub Actions ワークフロー | `gh workflow run <file.yml>` → `gh run watch <id>` | `gh run view --job=<id> --log` で curl response の中身も拾える |
| Next.js API route | `curl -sS -H "Authorization: Bearer $TOKEN" <url>` | response JSON を grep |
| Supabase migration / 行操作 | service_role で対象テーブルを select | rowCount + 値を assert |
| Next.js Server Component / Client filter (UI 系) | `scripts/test-*.ts` で **fetch ロジックと filter ロジックを TS でそのまま再現実行**(service_role 経由で auth bypass) | 期待要素が含まれるか `expect`/`assert` 相当の if + console.log で確認、NG なら修正→再 push |
| GAS 関数 | コマンドキュー (§1.4.1) / Web App POST / `clasp run` | Drive MCP で結果 Sheet/Doc を read_file_content |

### Sensitive env が pull できないケース

Vercel で `Sensitive` フラグの env (`CRON_SECRET` 等) は `vercel env pull` で空文字になる。直接読まずに、その env を**使っている経路**で発火させる:
- GitHub Actions secret 経由で叩くワークフロー (`gh workflow run cron-polling.yml` 等) があるなら、そこから叩く
- 無ければ deploy hook URL や public な health endpoint で代替

### 検証ループ

1. push / deploy / env 追加
2. 強制発火させる手段を選ぶ（上表）
3. response / log を取得して assert
4. 想定外なら **user に報告する前に** 自分で修正 → 再 push → 再発火 → 再 assert
5. user に「完了」を伝えるのは assert OK 後だけ

### 例外

- 関数が UI 入力（モーダル/プロンプト/サイドバー操作）を必須にしている → user 実行後に Drive MCP / DB 読みで結果検証に切替
- 第三者システム（外部 API・他社 Sheets）に副作用が出る操作 → 確認なしで強制発火しない
- LLM 結果の質的判定（要約の良し悪し等）→ Claude は構造的に出てきたか（length>0、JSON valid）まで確認、最終的な質は user 確認に委ねてよい

### プロジェクト立ち上げ時のテンプレ作業

新規プロジェクトで以下を**初回**に仕込む:
- GAS: `appsscript.json` の `executionApi.access = "MYSELF"` + コマンドキュー方式
- Vercel 系: `gh workflow run` 可能な workflow_dispatch エントリを cron 系 workflow に必ず追加 (`on: workflow_dispatch:` を schedule と並べて書く)
- API route: token guard を入れて Claude 側からも curl で叩けるようにする（user の手作業発火を経由しないで済む）

### Web UI 変更時の必須検証パターン(2段階)

ボタン/プルダウン/フィルター/list 表示/モーダル/フォーム の変更で「画面で見て確認してください」と user に振らない。**両方** の検証層を通してから報告する。

**Layer 1: ロジック層(scripts/test-*.ts)** — DB query + filter ロジック を Node で再実行:

1. **server-side fetch ロジックを完全再現**: 同じ supabase query、同じ `.range()`/`.limit()`/`.eq()` を Node で実行
2. **client-side filter ロジックも再現**: useMemo/filter の中身を Node で同じく実行
3. **代表ケースで期待値 assert**: 「○○ customer 選んだ時に △△ deal が候補に含まれる」「○○ status の件数が N」など具体的な assertion を console.log で OK/NG 出力
4. **NG なら user に渡す前に修正 → 再実行 → OK 確認**

**Layer 2: ブラウザ層(Playwright e2e、必須)** — 実際に deploy 済み production ページを auth 越しでロードして DOM を assert:

1. `@playwright/test` を `pnpm add -D` で導入(プロジェクトに無ければ初回 setup)
2. **Auth 越え**: Supabase Auth プロジェクトなら `supabase.auth.admin.generateLink({type: 'magiclink', email: '<test_user>'})` で magic link を発行 → playwright で navigate → cookie 取得 → 以降の test に注入。または service_role で `auth.admin.signInWithIdToken` 等。**専用 test user(e.g. test-bot@orgiast.jp)を 1 つ作っておく**のがクリーン
3. **コア導線をシナリオ assert**: 例「/inbox?filter=unmatched を開く → 最初の未マッチに『エクストリンク』と type → dropdown に『廣瀬 雄一 案件 2件』が表示される」を `expect(page.locator(...)).toContainText(...)` で確認
4. **assertion NG なら user に渡す前に修正 → 再 push → 再 e2e**

これで「Layer 1 OK だが UI 描画で死んでる」(React 側の typo、CSS で hidden、Suspense fallback で止まってる 等)も拾える。**Layer 1 だけで満足して報告しない**。

**新規プロジェクトの初回 setup として**:
- `pnpm add -D @playwright/test`
- `npx playwright install chromium`
- `e2e/auth.setup.ts`: test user の session token を取得して storage state に保存
- `e2e/<feature>.spec.ts`: シナリオ
- `playwright.config.ts`: `use: { storageState: 'e2e/.auth/user.json', baseURL: process.env.E2E_BASE_URL ?? 'https://<prod-host>' }`
- `package.json` scripts: `"e2e": "playwright test"`

UI 変更 commit 時は **typecheck + Layer 1 test + Layer 2 e2e** を必ず走らせる。一連を `pnpm verify-ui` のような npm script にまとめておくと自動化が楽。

### Frontend (HTML/JS) 変更の Node-side テスト パターン (2026-06-17 追加)

「frontend は browser でしか動かないからテスト不可」は **嘘**。 大部分のロジックは V8 で動くので Node でテスト可能。 以下を必ず実施:

1. **ロジックを pure 関数として extract**: FileReader/DOM などブラウザ依存 API は薄い wrapper にして、 中の変換ロジック (base64 slicing、 文字列分割、 配列処理 等) は pure JS 関数として切り出す
2. **Node test を `test/<name>.test.js` に書く**: `node test/xxx.test.js` で実行可能なシンプル assert script。 外部 dependency 不要 (built-in `Buffer`/`Blob` でほぼ足りる)
3. **既知の bug パターンを「OLD must throw」として残す**: 例えば `String.fromCharCode.apply(null, hugeArray)` が V8 で stack overflow するのを実 7MB で確認 → 「OLD throws RangeError」を assert にしておく。 これで誰かが昔の実装に戻したら CI で落ちる
4. **W3C 標準 API (readAsDataURL/fetch/URL/Blob 等) の挙動は spec 信頼可**: native 実装は壊れない前提で OK。 ただし 「使い方を間違えていないか」 は spec 出力を Node で模擬 (例: `data:type;base64,XXX` 文字列を Buffer.toString('base64') で生成) して slicing/parsing ロジックを test

**実例** (`reブースタスク進捗管理表-bound/test/frontend-upload.test.js`):

```js
const TEST_SIZE = 7 * 1024 * 1024;
const sample = Buffer.alloc(TEST_SIZE); /* fill */
// OLD bug: should throw
try {
  const uint8 = new Uint8Array(sample.buffer);
  btoa(String.fromCharCode.apply(null, uint8));
  console.log('OLD did NOT throw — regression!');
} catch (e) { console.log('OLD threw as expected'); }
// NEW slicing logic
const dataUrl = 'data:application/pdf;base64,' + sample.toString('base64');
const idx = dataUrl.indexOf(',');
const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : '';
const decoded = Buffer.from(b64, 'base64');
assert(decoded.equals(sample));
```

「frontend だから user に確認してもらう」を完了報告にしない。 Node で再現できない部分だけ user 検証に回し、 **その理由を明示** して未完了 todo として残す。

### GAS / Sheets 書き込みの黙殺パターン (2026-06-15 追加)

`Range.setValue(v)` / `setFormula(f)` は以下のケースで **silent ignore**(エラー無し、戻り値も同じ Range)。 関数の戻り値だけ見て「OK」と判定すると壊れる:

1. **Merge cell の non-top-left への書き込み** — Sheets API は merge 範囲の左上以外を read-only 扱いする。 setValue しても反映されない。 read-back すると空のまま
2. **Protected range への書き込み**(編集権限が無い) — エラー無しで無視されるケースあり
3. **データ検証 (drop-down/range 限定) に違反する値** — 一部条件で reject

**必須対策**: GAS で「**書き込んだら read-back**」をルール化:
```js
sheet.getRange('S1').setValue('開催日');
SpreadsheetApp.flush();
const actual = sheet.getRange('S1').getValue();
if (actual !== '開催日') {
  // merge の top-left を探して書き直し:
  const merged = sheet.getRange('S1').getMergedRanges();
  if (merged.length > 0) merged[0].setValue('開催日');
}
```

または `getMergedRanges()` を先に呼んで top-left に向ける。 **戻り値だけ見て『書けた』判定しない**。

### Vercel API/Page 全般の見落としポイント

- **Supabase REST default row cap 1000**: `.limit(5000)` を書いても 1000 で切られる。`.range(0,999) → .range(1000,1999) → ...` の pagination で全件取得が必要。これに気づかず「データ取得済みなのに UI に出ない」事故が頻発するので、`select` の結果 length が ちょうど 1000 なら **必ず** pagination 化を疑う
- Sensitive env (`Sensitive` フラグ) は `vercel env pull` で空文字 → そのまま使うと NULL 認証で詰む

**Related**:
- [[feedback-automate-everything-possible]] — 全プロジェクト共通の自動化原則
- [[feedback-max-automation-minimum-handoff]] — 手作業最小化
- [[feedback-gas-claude-execution]] — clasp run でClaude側完結（同じ趣旨）
- [[feedback-gas-command-queue]] — GAS 用のキュー方式
- [[feedback-credential-injection-classifier-block]] — Sensitive env が pull できないケースの背景
- [[feedback-verify-before-manual-request]] — そもそも手作業依頼の前に根本診断

## 索引の要約
- /deploy-verify
