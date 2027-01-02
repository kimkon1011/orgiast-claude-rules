---
name: feedback_placeholder_glyph_lookup_breaks_silently
description: テンプレの伏字(◯○〇)を照合キーにすると、見た目が同じ別コードポイントで黙って外れる。安定した実テキストを起点に構造で引く
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 8c73279f-71e5-4f93-8e9a-fe3efdb4e6b6
  modified: 2026-08-30T07:34:54.869Z
---

テンプレートのセルを探すのに **伏字（`◯` `○` `〇` `＿＿`）を照合キーにしてはいけない**。

**実害（2026-08-30 ブース制作アプリ 請求書生成）**: `請求書テンプレート_株式会社オージャスト` の
`A3=○○○○ 株式会社` / `A4=代表取締役　○○　○○　様` を前方一致で探して置換する実装にしたところ、
**宛名と担当者行が置換されないまま PDF が生成された**。原因は文字コード:

| | 文字 | コードポイント |
|---|---|---|
| テンプレートの実データ | `○` | **U+25CB** WHITE CIRCLE |
| コード内の照合文字列 | `◯` | **U+25EF** LARGE CIRCLE |

**目視では絶対に区別できない**。同じ関数でもプレーンテキストの `【お支払期限】` は一致して正しく書けたので、
「一部だけ書けている」という最もタチの悪い壊れ方になった。単体テストは全件緑のまま通り抜けた
（テストも同じ U+25EF で書いたため）。

**Why**: 伏字は「人が後で書き換える前提のダミー」であり、テンプレートを直す人が別の丸文字や `＿＿＿` に
変えたら黙って壊れる。照合キーとして本質的に不安定。加えて、仕様書に글리프を書いて渡す経路
（Claude → md → Codex → ソース）のどこかで正規化・化けが起きうる。
[[feedback_never_paraphrase_searchable_identifiers]] と同じ失敗の別形。

**How to apply**:
- **必ず残る実テキスト**（`請求書番号` `合計` `品目` 等のラベル）を起点にし、
  そこから **行・列のオフセットで構造的に**目的セルを引く。
  例: `請求書番号` を含むセルの row を取り、宛名 = 同 row の 1 列目、担当者 = row+1 の 1 列目。
- どうしても伏字判定が要るなら **文字クラス `[○◯〇●]` で正規化**してから比較する。単一文字を直接書かない。
- テストは **実テンプレートから抽出した本物のコードポイント**で書く。手打ちの글리프でテストを書くと
  テストごと同じ間違いをして緑になる。実データは xlsx export → `[hex(ord(c)) for c in value]` で確認できる。
- 🔴 **「ラベルが見つからなかった」を握り潰さない**。今回の見逃しの本体はこれ。
  置換関数が `false` を返すだけで呼び出し側が戻り値を捨てていたため、
  **「テンプレの様式が変わった」という異常**が「値が空だから書かない」という**正常動作**と区別されず消えた。
  `{written, reason:'ok'|'label-not-found'|'empty-value'|'formula'}` を返し、
  `label-not-found` が 1 つでもあれば確認事項に積み、完了メッセージを `⚠` にする。

関連: [[feedback_never_paraphrase_searchable_identifiers]] [[feedback_codex_tests_can_hide_broken_feature]]
[[feedback_sheet_column_resolution_by_header]] [[feedback_delivery_verify_real_render]]
[[project_booth_invoice_and_cover_letter]]

## 索引の要約
- ○U+25CB≠◯U+25EF
