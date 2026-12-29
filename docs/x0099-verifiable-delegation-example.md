# X-0099 検証可能な委譲例: Booth AI Lead App

> 元のプロンプト: `apps/booth-lead/codex-prompt.md`
> このファイルはX-0099の「検証可能な委譲」を実践した例。

## 委譲指示（修正版）

### Overview
Build a complete single-page application for trade show booth lead acquisition. Located at `apps/booth-lead/`.

### Files to Create

#### 1. apps/booth-lead/README.md
- Documentation in Japanese
- Title: ブースAIリードアプリ
- 説明：展示会ブースでリード獲得を効率化するウェブアプリ
- 機能一覧：QRスキャン、会話録音、AIスコアリング、文字起こし、CRM連携、メールキャンペーン
- 使い方：4タブの説明
- 技術スタック：Pure HTML/CSS/JS, html5-qrcode, Web Speech API, MediaRecorder API

#### 2. apps/booth-lead/index.html
Complete SPA with 4 tabs:
- **スキャン**: QR code scanner (html5-qrcode CDN) + manual input form
- **ダッシュボード**: Stats + lead table + search filter
- **会話**: Recording + transcription + AI scoring + notes
- **キャンペーン**: CRM export (CSV/JSON), email template generation, import

Include html5-qrcode from CDN: `https://unpkg.com/html5-qrcode`

#### 3. apps/booth-lead/style.css
Modern clean design. Tablet-optimized. Large fonts/buttons for booth staff.
Primary: #1a73e8, accent: #34a853, warning: #ea4335.
Recording indicator animation. Score gauge color coding.

#### 4. apps/booth-lead/app.js
Full application logic as specified in features list.

### 検証条件（委譲先が満たすべき条件）

```bash
# このコマンドが exit 0 で終わること
# 注意: このテストファイルは apps/booth-lead/verify.test.mjs に置く
# （テストファイルが存在しない場合は、委譲先が作って通すのを検証条件とする）
node --test apps/booth-lead/verify.test.mjs
```

1. **構造検証**: 4つのHTMLファイル（index.html, style.css, app.js, README.md）がすべて `apps/booth-lead/` に作成されていること
2. **機能検証**: localStorage にデータが保存・読み込み・削除できること
3. **UI文字列**: UIに表示されるテキストに日本語が含まれていること（英語だけのUIは不可）
4. **エラーハンドリング**: `Camera permission denied`, `Microphone permission denied`, `Speech recognition not supported` の3つのfallback状態が存在すること
5. **タッチUI**: ボタン類の最小タップターゲットが44px以上であること
6. **録音検証**: MediaRecorderのstart/stopが正しく動作すること
7. **スコアリング検証**: キーワード検出によるスコアリングが正しいカテゴリ（hot/warm/cold）を出力すること

### 制約

- **触ってよいディレクトリ**: `apps/booth-lead/` のみ。他のディレクトリのファイルを変更しない
- **外部依存**: html5-qrcode 以外の外部ライブラリを追加しない（Node.js 組み込みモジュールは可）
- **ブランチ**: `feat/booth-lead-verifiable` から切り、PRを作成して push すること
- **force push**: 禁止。レビューコメントがあれば修正コミットを積むこと
- **停止条件**: テストが3回連続で失敗した場合、またはリンターで10を超える警告が出た場合は作業を停止し、経過を報告すること

## 削除した指示（元のcodex-prompt.mdから）

| 削除した指示 | カテゴリ | 削除理由 |
|---|---|---|
| `All Japanese UI text` | Formatting | プロジェクトのドメイン（日本語）から自明。テスト条件に「UIに日本語が含まれる」を追加 |
| `UTF-8 without BOM. LF line endings.` | Encoding | `.gitattributes` と editorconfig で担保。Gitのautocrlf設定に任せる |
| `Clean, commented code` | Quality Generic | 主観的で検証不能。テストが通れば品質は担保される |
| `Error boundaries for all async operations` | Quality Generic | 「すべての非同期」は非現実的。クリティカルパスのfallback3種に絞ってテストに記載 |
| `Proper cleanup` | Quality Generic | 「適切」は主観的。MediaRecorderのstart/stopをテストで検証 |
| `Touch-friendly (min 44px tap targets)` | Formatting | 数値仕様はテスト条件に移行（検証可能に） |
| `Accessible (aria labels)` | Quality Generic | aria labelsは重要だが「付ける」だけでは検証不能。必要ならaxe-coreテストを追加 |
