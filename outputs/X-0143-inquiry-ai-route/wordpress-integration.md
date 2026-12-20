# WordPress統合ガイド — 問合せにAI経由を入れる

オージャスト公式サイト（WordPress）への具体的な設定手順。

---

## 1. 「知ったきっかけ」フィールド追加

### 1.1 Contact Form 7 の場合

1. WordPress管理画面 > お問い合わせ > お問い合わせフォーム を開く
2. 該当フォームの編集画面で、以下のショートコードを任意の位置に追加:

```
<p>知ったきっかけ（任意）
    [select your-referrer "選択してください" "Google検索" "AIの回答（ChatGPT・Claude・Gemini等）" "SNS（X・Instagram等）" "知人の紹介" "展示会・イベント" "雑誌・記事" "その他"]
</p>
```

3. メール設定タブで `[your-referrer]` がメール本文に含まれていることを確認
4. 保存して完了

### 1.2 MW WP Form の場合

1. WordPress管理画面 > MW WP Form > フォーム一覧 > 該当フォームの編集
2. プルダウンメニューフィールドを追加:
   - 名前（name）: `your-referrer`
   - 必須: いいえ
   - 選択肢（1行に1つ）:
     ```
     選択してください
     Google検索
     AIの回答（ChatGPT・Claude・Gemini等）
     SNS（X・Instagram等）
     知人の紹介
     展示会・イベント
     雑誌・記事
     その他
     ```
3. メール設定で `{your-referrer}` が含まれていることを確認
4. 保存

### 1.3 Gravity Forms の場合

1. WordPress管理画面 > Forms > 該当フォームの編集
2. ドロップダウンフィールドを追加
3. ラベル: 「知ったきっかけ（任意）」
4. 選択肢:
   | テキスト | 値 |
   |---------|-----|
   | 選択してください | |
   | Google検索 | google |
   | AIの回答（ChatGPT・Claude・Gemini等） | ai |
   | SNS（X・Instagram等） | sns |
   | 知人の紹介 | referral |
   | 展示会・イベント | event |
   | 雑誌・記事 | magazine |
   | その他 | other |
5. 必須: オフ
6. 保存

### 1.4 その他フォームプラグイン

どのプラグインでも以下の方針で追加する:

- フィールド名: `your-referrer`（または同等）
- ラベル: 「知ったきっかけ（任意）」
- タイプ: ドロップダウンまたはラジオボタン
- 選択肢: `Google検索` / `AIの回答（ChatGPT・Claude・Gemini等）` / `SNS（X・Instagram等）` / `知人の紹介` / `展示会・イベント` / `雑誌・記事` / `その他`
- 必須: いいえ

---

## 2. AI回答サマリーウィジェットの設置

### 2.1 カスタムHTMLウィジェットとして追加

1. WordPress管理画面 > 外観 > ウィジェット
2. 「カスタムHTML」ウィジェットを追加
3. `outputs/X-0143-inquiry-ai-route/inquiry-ai-widget.html` の内容をコピー＆ペースト
4. タイトルは空欄のまま（HTML内でタイトルを指定済み）
5. 問い合わせフォームの横のウィジェットエリアに配置
6. 保存

### 2.2 ページ編集で直接埋め込む（ウィジェットエリアがない場合）

1. 固定ページ編集画面 > お問い合わせページを開く
2. カスタムHTMLブロックを追加
3. `inquiry-ai-widget.html` の内容を貼り付け
4. フォームのショートコードの横（または下）に配置
5. 公開

### 2.3 テーマファイルに直接追加（上級者向け）

`sidebar-contact.php` または `page-contact.php` に以下を追加:

```php
<div class="ai-summary-sidebar">
  <?php
    // inquiry-ai-widget.html の内容をここにコピー
    // または include で読み込み
    // include( get_template_directory() . '/parts/ai-summary-widget.php' );
  ?>
</div>
```

CSSでフォームと横並びにする:

```css
@media (min-width: 769px) {
  .contact-form-wrapper {
    display: grid;
    grid-template-columns: 1fr 360px;
    gap: 24px;
    align-items: start;
  }
}
```

---

## 3. 初回のAI回答取得と反映

### 3.1 プロンプト実行

各AIアシスタントで以下のプロンプトを実行する:

1. **ChatGPT Search** / **Claude** / **Gemini** / **Perplexity**:
   - 「株式会社オージャスト（展示会ブース制作）について教えてください」
   - 「https://rebooth.co.jp のサービス内容を要約してください」
   - 「日本の展示会ブース制作会社を比較して、おすすめを教えてください」

2. 各AIの回答の**先頭100〜200字程度**を抜粋
3. 回答の内容が自社にとって適切か確認（明らかな誤情報があれば修正を検討）
4. `inquiry-ai-widget.html` の各AIエントリーの `p.ai-text` 内を更新
5. 更新日を `最終更新` に反映

### 3.2 更新の自動化（中期的目標）

AEO月次監査（`outputs/X-0143-aeo-audit-prompt/`）のタイミングで以下を同時実行する:

1. AEO監査プロンプトの実行
2. 上記の「オージャストについて」プロンプトの実行
3. AI回答サマリーの内容更新（手動 or Claude Codeが生成）
4. 「知ったきっかけ」の集計

---

## 4. データ集計

### 4.1 Contact Form 7 の場合

Contact Form 7 の保存機能（フック）または CSV エクスポートプラグインを使用:

```php
// functions.php に追加（Contact Form 7 の送信データをDB保存する例）
add_action('wpcf7_before_send_mail', function($contact_form) {
    $submission = WPCF7_Submission::get_instance();
    if ($submission) {
        $data = $submission->get_posted_data();
        $referrer = isset($data['your-referrer']) ? $data['your-referrer'] : '';
        // 必要に応じてデータベースやGoogle Sheetsに保存
    }
});
```

### 4.2 月次集計フォーマット

```
# AI経由問い合わせ 月次レポート

対象月: YYYY年MM月
全問い合わせ数: XX件

## 経路別内訳
- Google検索: XX件 (XX%)
- AIの回答: XX件 (XX%)
- SNS: XX件 (XX%)
- 知人の紹介: XX件 (XX%)
- 展示会・イベント: XX件 (XX%)
- 雑誌・記事: XX件 (XX%)
- その他: XX件 (XX%)

## AI経由の傾向
- 前月比: +XX件
- AIの種類別（任意で分割した場合）:
  - ChatGPT: XX件
  - Claude: XX件
  - Gemini: XX件
  - Perplexity: XX件
  - AI Overviews: XX件
  - その他AI: XX件
```

---

## 5. トラブルシューティング

| 問題 | 原因 | 対策 |
|------|------|------|
| ウィジェットが表示されない | カスタムHTMLブロックが正しく配置されていない | ブロックエディタのプレビューで確認 |
| レイアウトが崩れる | テーマのCSSと競合 | `.ai-summary-widget` の `max-width` を調整 |
| スマホで見づらい | レスポンシブ対応不足 | メディアクエリが正しく設定されているか確認 |
| 「知ったきっかけ」がメールに届かない | メールテンプレートにフィールドが含まれていない | メール設定で `[your-referrer]` を追加 |
| AI回答が古い | 更新忘れ | 月次AEO監査と紐付けて定期更新リマインダーを設定 |