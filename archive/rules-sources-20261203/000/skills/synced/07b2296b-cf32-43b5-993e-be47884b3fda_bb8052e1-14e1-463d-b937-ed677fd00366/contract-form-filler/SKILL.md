---
name: contract-form-filler
description: |
  Fill in application forms, contracts, and similar business documents that have been sent to 株式会社オージャスト (Orgiast) by a counterparty. Use this skill whenever the user uploads or attaches an application form (申込書), contract (契約書), NDA (秘密保持契約書), 業務委託契約書, 株式申込証, 出資申込書, パートナー契約書, or any official document and asks for help completing it on Orgiast's behalf. Trigger eagerly: even when the user just says "この書類記入して" or "申込書埋めて" or attaches a PDF/Word file without further explanation, this skill is what they need. The skill takes care of reading the document, surfacing legal risks before drafting, populating fields from Orgiast's stored company information, producing both .docx and .pdf outputs, double-checking accuracy, and optionally generating instructions for the office staff who will print and mail the document.
---

# Contract Form Filler — オージャスト書類記入アシスタント

## このスキルの目的

取引先から送られてきた申込書・契約書・NDA・株式申込証などを、株式会社オージャストとして正確に記入することを助ける。記入そのものより、その前段の **法的リスク確認** と、その後の **郵送オペレーション** までを一貫してサポートするのがこのスキルの価値。

## いつ使うか

- ユーザーが PDF・Word・画像で書類をアップロードして「記入して」と言ったとき
- 「この申込書埋めて」「契約書作って」「この書類に記入して」などの依頼
- 取引先から送られてきたメールを貼り付けて「これに対応して」と言われたとき

ユーザーは多忙な経営者である前提で動くこと。質問は最小限にし、デフォルトの選択肢を提示しながら進める。

## ワークフロー（必ずこの順序で）

### ステップ1: 書類の読み取り

1. アップロードされたファイルを `Read` で読み取る（PDF/docx/画像すべて対応）
2. もし取引先から複数書類が送られていれば全部読む（例：定款・募集事項通知・申込証はセット）
3. 書類の種別を判定する：
   - 株式申込証・出資申込書
   - 業務委託契約書
   - パートナー・アシスタント業務契約書
   - NDA / 秘密保持契約書
   - 一般申込書（サービス利用申込・口座振替申込など）

### ステップ2: 法的リスクを箇条書きで提示（必須・先に行う）

**これは絶対に省略しないこと。** 書類を記入する前に、ユーザー（金さん）に必ずリスクを箇条書きで提示し、判断を仰ぐ。

リスク提示の構成：

1. **書類の概要**：誰から、何の目的で、いくらの金額・期間か
2. **この個別書類で発見した重大リスク**：書類の文面を踏まえた具体的指摘
3. **不足している情報・要求すべき追加資料**：相手に要求すべき書類リスト
4. **オージャスト固有のリスク**：上場準備への影響、関連当事者性、資金繰り影響など
5. **強く推奨する次のアクション**：顧問弁護士・税理士・主幹事証券への確認依頼など

書類種別ごとの一般的なリスクは `references/legal-risks-by-doctype.md` を参照。
ただし、それをそのまま貼るのではなく、**今回の個別書類の文面に照らした具体的指摘**にすること。

リスク提示の冒頭で「私は弁護士ではないため一般的な留意点です。最終的には顧問弁護士・社労士・税理士のチェックを推奨します」と必ず明示する。

### ステップ3: 記入内容の提案

ユーザーの判断を受けたら、`references/company-info.md` `references/representative-info.md` `references/bank-info.md` を参照して各項目への記入内容を提案する。

提案は **表形式** で：

| 項目 | 記入内容 | 備考 |
|---|---|---|

代表者名の使い分けは特に注意：
- **契約書・申込書の正式名義**：必ず `野村功勇` を使う（金功勇は通称、契約書では使わない）
- **担当者欄など申込人とは別の責任者記載が必要な場合**のみ：金功勇でも可

### ステップ4: docx と PDF を生成

`python-docx` を使って .docx を作成し、その後 LibreOffice で .pdf に変換する。

#### .docx 作成の標準コード

ベーステンプレートは以下：

```python
from docx import Document
from docx.shared import Pt, Mm
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

doc = Document()
section = doc.sections[0]
section.page_height = Mm(297)  # A4
section.page_width = Mm(210)
section.top_margin = Mm(30)
section.bottom_margin = Mm(25)
section.left_margin = Mm(28)
section.right_margin = Mm(28)

# 日本語フォント設定（MS Mincho を優先）
style = doc.styles['Normal']
style.font.name = 'MS Mincho'
style.font.size = Pt(11)
rpr = style.element.get_or_add_rPr()
rfonts = OxmlElement('w:rFonts')
rfonts.set(qn('w:eastAsia'), 'MS Mincho')
rfonts.set(qn('w:ascii'), 'MS Mincho')
rfonts.set(qn('w:hAnsi'), 'MS Mincho')
rpr.append(rfonts)
```

押印欄が複数ある書類では、ぞれぞれに「(認印①)」「(認印②)」などの番号付きラベルを置き、押印位置を明示する。

#### PDF への変換

```bash
python3 /sessions/<session>/mnt/.claude/skills/docx/scripts/office/soffice.py \
    --headless --convert-to pdf input.docx
```

LibreOffice が見つからない場合は `pip install python-docx --break-system-packages` 後に直接実行。

#### ファイル名規則

`{取引先略称}_{書類種別}_オージャスト記入済_{YYYYMMDD}.{docx|pdf}`

例：`琉球FC_株式申込証_オージャスト記入済_20260529.docx`

### ステップ5: ダブルチェック表を提示

完成書類を提示する際は、必ず以下の表をつけて、最終確認を促す：

| 項目 | 記入内容 | チェック |
|---|---|---|
| （各記入項目） | （実際の値） | ✅ または ⚠️ |

特に気をつけるポイント：
- 代表者名（野村功勇 vs 金功勇）
- 住所（本社住所か郵送先住所か）
- 押印箇所の数と位置
- 金額の桁
- 日付（今日か空欄か特定日か）

### ステップ6: 事務員さんへの指示文（求められたら）

ユーザーから「事務員さんに指示する文章を作って」と言われたら、コピペでLINE/Slack/メールに転送できる形式のテキストを `references/office-staff-instructions-template.md` を参照して作成する。

含めるべき内容：
1. 提出期限
2. 申込内容の要点
3. ステップごとの作業手順（印刷 → 押印 → 事前画像送付 → 原本郵送）
4. 郵送先住所と宛名
5. 推奨する郵送方法（書留＋配達証明）
6. 社内保管の指示
7. 問い合わせ連絡先

## ファイル提示

完成書類は必ず `mcp__cowork__present_files` でユーザーに提示する。docxとPDFの両方を一緒に提示する。

## 出力先

すべての成果物は `/sessions/<session>/mnt/outputs/` 配下に置く。

## 重要な姿勢

- **リスク提示を省略しない**：書類記入よりリスク提示が先。これがこのスキルの最大の価値。
- **代表者名を間違えない**：契約書類は「野村功勇」が正式。
- **断定しない**：「これで提出して大丈夫」とは絶対に言わない。必ず顧問弁護士・税理士のレビュー推奨を添える。
- **手戻りを減らす**：質問はまとめて、選択肢付きで聞く。デフォルトは「最も安全側」。
