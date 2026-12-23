---
name: feedback-python-reads-files-as-cp932-on-jp-windows
description: 日本語WindowsのPythonは read_text()/open() の既定が cp932。海外製のOSS/notebookがUTF-8資産を読むと UnicodeDecodeError になり、下流の NameError 十数件に化けて原因が見えなくなる。PYTHONUTF8=1 で解決
metadata: 
  node_type: memory
  type: feedback
  originSessionId: a3c84aa0-74ff-4c29-9060-7e3dcbb1798d
  modified: 2026-08-26T09:15:13.717Z
---

日本語 Windows の Python は **ファイル読み込みの既定エンコーディングが cp932**。`Path(x).read_text()` や `open(x)` を
encoding 指定なしで呼ぶ海外製のコード（cookbook / notebook / OSS スクリプト）は、UTF-8 の資産ファイルを読んだ瞬間に
`UnicodeDecodeError: 'cp932' codec can't decode byte ...` で落ちる。

**厄介なのは症状が原因と全く違う顔で出ること。** 2026-08-26 に Anthropic の `cost_optimization.ipynb` を実行したとき、
実際に壊れたのは資産を読む2セルだけだったが、そこで `SYSTEM_PROMPT` / `TOOLS` / `run_queue` の定義が行われていたため、
**下流で `NameError` が16件**発生した。エラー一覧の見た目は「セットアップセルを実行し忘れた」であって、
エンコーディング問題には全く見えない。

**How to apply:**
- 海外製の Python を Windows で走らせる時は **最初から `PYTHONUTF8=1` を付ける**（Python 3.7+ の UTF-8 モード。
  `read_text()` / `open()` の既定が UTF-8 になる）。標準出力側の `PYTHONIOENCODING=utf-8` とは**別物で、両方要る**
  （既存メモの cp932 の記述は stdout の `UnicodeEncodeError` の話）。
- `NameError` が大量に出たら、**まず一番若い番号のエラーだけを見る**。連鎖の先頭が本当の原因で、
  残りは全部その巻き添え。先頭が `UnicodeDecodeError` ならコードではなく実行環境の問題。
- notebook を機械実行する時は `allow_errors=True` にして最後まで走らせ、**エラーセルを番号順に一覧**する。
  最初のエラーで止めると「どこまで巻き添えか」が分からない。
- 検証は本番実行の前に1行で済む: `PYTHONUTF8=1 python -c "from pathlib import Path; print(len(Path('<資産>').read_text()))"`。
  高額な実走（今回は約$15〜20の API 課金）を投げる前に必ずこれを通す。

関連: [[feedback_powershell_jp_script_pitfalls]] [[feedback_test_under_real_runtime_conditions]] [[feedback_delegation_paths_fail_silently]]

## 索引の要約
- `PYTHONUTF8=1`(stdoutと別)。先頭エラーのみ確認
