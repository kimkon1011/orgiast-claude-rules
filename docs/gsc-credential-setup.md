# GSCサービスアカウント認証情報のセットアップ

`tools/gsc-ai-search.mjs` を使用するために必要な Google Search Console API のサービスアカウント認証情報を設定する手順。

## 前提条件

- Google Cloud Console へのアクセス（kim@orgiast.jp または seisaku-team@orgiast.jp）
- Google Search Console でのサイト所有権（orgiast.jp）

## 手順

### 1. Google Cloud Console でサービスアカウントを作成

1. [Google Cloud Console](https://console.cloud.google.com/) にログイン
2. プロジェクトを選択（新規の場合は作成）
3. ナビゲーションメニュー → 「IAM と管理」→ 「サービスアカウント」
4. 「サービスアカウントを作成」をクリック
5. 名前: `gsc-reader`（任意）
6. 説明: `GSC API 読み取り専用アクセス`
7. ロール: 「Search Console 読み取り専用」（`roles/webmasters.readonly`）を追加
8. 「完了」をクリック

### 2. JSON 鍵を生成

1. 作成したサービスアカウントをクリック
2. 「鍵」タブ → 「鍵を追加」→ 「新しい鍵を作成」
3. タイプ: JSON を選択 → 「作成」
4. 鍵ファイル（`gsc-credentials.json`）が自動ダウンロードされる

### 3. Search Console にサービスアカウントを追加

1. [Google Search Console](https://search.google.com/search-console) を開く
2. 対象プロパティ（`https://www.orgiast.jp`）を選択
3. 「設定」→ 「ユーザーと権限」→ 「ユーザーを追加」
4. サービスアカウントのメールアドレス（例: `gsc-reader@<project>.iam.gserviceaccount.com`）を追加
5. 権限: 「制限あり（読み取り専用）」を選択

### 4. 鍵ファイルを配置

ダウンロードした JSON 鍵ファイルを以下のいずれかのパスに配置：

```bash
# 推奨
cp ~/Downloads/gsc-credentials.json /path/to/repo/config/gsc-credentials.json

# 代替パス（自動検出対象）
# - config/gsc-credentials.json
# - config/google-sa.json
# - keys/sheets-sa.json
# - .gcp/sheets-sa.json
```

### 5. 環境変数（代替手段）

JSON ファイルではなく環境変数でも設定可能：

```bash
export GOOGLE_SA_KEY='{"type":"service_account","project_id":"...","private_key_id":"...","private_key":"-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n","client_email":"...","client_id":"...","auth_uri":"...","token_uri":"...","auth_provider_x509_cert_url":"...","client_x509_cert_url":"..."}'
```

## 動作確認

```bash
cd /path/to/repo
node tools/gsc-ai-search.mjs --check
```

正常な出力例:
```
✅ 認証情報: config/gsc-credentials.json
   サービスアカウント: gsc-reader@<project>.iam.gserviceaccount.com
✅ トークン取得成功
✅ サイト一覧取得成功（Nサイト）
✅ generativeAi スコープ疎通確認... ✅ 成功（N行）
```

## トラブルシューティング

| 問題 | 原因 | 対処 |
|------|------|------|
| 認証情報が見つかりません | 鍵ファイル未配置 | 手順4を実行 |
| Token request failed: 400 | 鍵ファイルの形式が不正 | 正しいJSON鍵を再ダウンロード |
| Query failed: 403 | 権限不足 | Search Console にサービスアカウントを追加（手順3） |
| データなし（0行） | generativeAi データが未蓄積 | 日付範囲を広げて再試行（--days 90 など） |

## 関連ツール

- `tools/gsc-ai-search.mjs` — GSC API から generativeAi データを取得
- `tools/gsc-ai-search-low-ctr.mjs` — 取得データから低CTRページを分析
- `tools/x0085-gsc-connect.mjs` — 汎用GSC接続ツール
