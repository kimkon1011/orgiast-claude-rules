---
name: feedback-sa-drive-dwd-pattern
description: Google サービスアカウント (SA) で Drive にファイル作成する時の罠と一発解。SA は Drive 容量 0 GB 固定で parents 指定や owner transfer では quota error。Shared Drive または DWD impersonate のみが正解。2026-06-29
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 040d887b-fc36-43a7-961f-8cd8218258d9
---

# SA で Google Drive にファイル作成する時の一発解（DWD パターン）

EOラーニング企画アプリの「講師用リスト Sheet 自動生成」機能で、Sheet 生成に **6 回 quota エラーを繰り返し**、最終的に DWD（Domain-Wide Delegation）で解決。次回類似タスクで一発で正解に辿り着くためのルール。

**Why:**
2026-06-29、SA で `drive.files.create` を呼ぶたびに `The user's Drive storage quota has been exceeded` エラー。以下を順に試したが全部失敗：

| 試行 | 結果 |
|---|---|
| ① `parents` 指定なしで create | ❌ SA の MyDrive quota = 0 |
| ② `parents: [kim_folder_id]` + フォルダを SA に共有 | ❌ ファイルは SA owned のまま、SA quota 消費 |
| ③ `supportsAllDrives: true` 追加 | ❌ 効果なし（Shared Drive 不在） |
| ④ 作成直後 `permissions.create` で owner transfer | ❌ create が先に quota で失敗、transfer 到達せず |
| ⑤ `drive.drives.list` で Shared Drive 流用 | ❌ kim's organization に Shared Drive 不在 |
| ⑥ DWD で kim を impersonate（`subject: 'kim@orgiast.jp'`） | ✅ ファイル owner = kim、kim's Drive quota 使用 |

user 「**今回のスプレッドシート生成までに何度か失敗したやり取りを今後一発でできるように覚えておいてください**」と明示要望。

**How to apply:**

## SA + Google Drive 系タスクの一発解（決定木）

```
SA で Drive にファイル作成したい？
│
├─ kim's organization に Shared Drive はある？
│    └─ Yes: Shared Drive 内に作成 (supportsAllDrives: true)
│           → SA owned でも Drive quota を消費しない（Workspace 提供分）
│
└─ Shared Drive なし → DWD で kim impersonate が必須
     ├─ a. Workspace Admin で DWD を許可（Client ID + scopes）
     ├─ b. SA JWT に subject: 'kim@orgiast.jp' を渡す
     └─ c. drive.files.create → ファイル owner = kim、kim's Drive 15GB 使用
```

### 禁止パターン（やる前にやらない決定する）

- ❌ `parents: [kim_folder_id]` だけで quota が解決すると期待する
- ❌ SA に Drive 容量を割り当てようとする（GCP API で変更不可、Workspace ライセンス必要）
- ❌ create 後の owner transfer に賭ける（create が先に failed）
- ❌ `drive.file` scope を使う（DWD impersonate + create には `drive` full scope 必要）
- ❌ **subject 付き JWT に DWD 未許可の scope を含める**（2026-06-29 追加事例）
  - DWD は **要求された全 scope が許可リストに含まれている**ことを要求する厳格マッチ
  - `calendar.events.readonly` が DWD 未許可なのに JWT scope に含まれてた → `unauthorized_client: Client is unauthorized to retrieve access tokens using this method, or client not authorized for any of the scopes requested`
  - 対策: `getGoogleAuthClient(subject)` 内で **subject あり時は DWD 許可 scope のみ**、なし時は通常 SA scope を使い分け

## DWD セットアップ（プロジェクト立上げ時に毎回やる）

### 1. SA 作成（既存確認を先に！ [[feedback-check-existing-resources-first]]）

```bash
gcloud iam service-accounts list --project=<PROJECT>
# 既存があれば再作成しない、流用
```

### 2. SA key 発行

```bash
gcloud iam service-accounts keys create key.json \
  --iam-account=<SA>@<PROJECT>.iam.gserviceaccount.com \
  --project=<PROJECT>
```

IAM API 無効化の場合は事前に `gcloud services enable iam.googleapis.com` が必要だが、SA 自身は通常 enable 権限なし → user に GCP Console で **Keys タブ → Add Key → JSON** を依頼（1 回のみ）。

### 3. base64 化して Vercel env に登録

```bash
B64=$(base64 -w0 key.json)
echo "$B64" | vercel env add GOOGLE_SERVICE_ACCOUNT_KEY_B64 production
```

### 4. **DWD を Workspace Admin で許可**（← Drive 書き込みする全プロジェクトで必須）

直リンク: https://admin.google.com/ac/owl/domainwidedelegation

- 「新しく追加」
- Client ID: key.json の `client_id` フィールド（数字 21 桁）
- OAuth scopes:
  - `https://www.googleapis.com/auth/drive`（Drive 書き込みなら full scope 必須、`.file` だと不可）
  - `https://www.googleapis.com/auth/spreadsheets`
  - その他必要な scope（Gmail / Calendar 等）
- 承認

### 5. impersonate 用 env 設定

```bash
echo "kim@orgiast.jp" | vercel env add GOOGLE_IMPERSONATE_EMAIL production
```

### 6. コード側で subject を渡す

```typescript
// lib/google/auth.ts
export function getGoogleAuthClient(subject?: string): JWT | null {
  ...
  const client = new google.auth.JWT({
    email: json.client_email,
    key: json.private_key,
    scopes: [...],
    ...(subject ? { subject } : {}),
  });
}

// 使用側
const auth = getGoogleAuthClient(process.env.GOOGLE_IMPERSONATE_EMAIL);
```

## チェックリスト（Google Drive 書き込みコードを書く前に毎回確認）

- [ ] SA がプロジェクトで既に作成されているか確認した（gcloud iam service-accounts list）
- [ ] **Drive にファイル作成するなら DWD 設定が必要**と把握している
- [ ] OAuth scope は `drive.file` でなく `drive` フル（create + permissions の両方で必要）
- [ ] GOOGLE_IMPERSONATE_EMAIL を Vercel env に設定する手順を実装に含めた
- [ ] lib/google/auth.ts は subject 対応している（cachedImpersonatedClients map）
- [ ] テスト用 SA で local の test スクリプト書いて、DWD 設定の動作確認をしてから本番投入

## DWD 設定済 SA 一覧 (orgiast.jp Workspace)

| SA email | Client ID | scopes | 設定日 | プロジェクト |
|---|---|---|---|---|
| `aujust-sheets-reader@aujust-sales-automation.iam.gserviceaccount.com` | `110910358431552197763` | drive + spreadsheets + gmail.readonly + gmail.compose | 2026-06-30 (drive+spreadsheets 追加) | aujust-sales-automation (sales-app の イベント Sheet/PJ folder 自動生成で利用) |
| `108902278000468668347` ("drivecopy") | `108902278000468668347` | drive + spreadsheets | 既存 | eo-learning 系 |

新 SA を sales-app で使うときは「DWD 既設定の有無」 を上記表で先に確認。 未設定なら admin.google.com で 既存 row に scope 追加する形 (新規 row 増やすと無駄)。

impersonate subject: kim@orgiast.jp / seisaku-team@orgiast.jp / nishi@orgiast.jp の 3 アカウントで動作確認済み (`scripts/test-sa-dwd-impersonate.ts`)。

## 関連

- [[feedback-check-existing-resources-first]] — SA 既存確認も忘れがち、毎回必要
- [[feedback-credentials-never-reask-universal]] — SA key は再聞き禁止、過去 transcript から復元
- [[feedback-max-automation-minimum-handoff]] — DWD 設定は本当に user しかできない（Workspace Admin）

詳細 ONBOARDING.md §1.1.5 参照。

## 索引の要約
- 容量0GB
