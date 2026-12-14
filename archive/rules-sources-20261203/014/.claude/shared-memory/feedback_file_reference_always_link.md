---
name: feedback-file-reference-always-link
description: ファイル/シートに言及する時は必ずクリック可能なリンクにする。素のファイルID・ファイル名の裸提示は禁止
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 2068df16-a93f-4c2a-8f4d-ac6e86387fad
  modified: 2026-08-07T05:45:52.784Z
---

Drive/Docs/Sheets等のファイルに言及するときは、共有依頼・確認依頼・単なる言及であっても、素のファイルIDやファイル名だけを書かず、必ずクリックで開けるリンク形式(1.5節のURL形式、`/a/orgiast.jp/`等)にする。ONBOARDING §1.5.2.1 に収録済み。

**Why:** 2026-07-23、経営司令室のタスクで「ファイル`13CRscpB6Ks...`を共有してください」と素のファイルIDだけを提示 → kim「こういう書き方をすると、クリックですぐに開けないからコチラに手間がかかる。かならずリンクで表示するようにルール化して」。ファイルIDをURLに組み立てる作業をuserにさせるのは1.5.2.1(入力値は略さずワンクリックコピペ形で)と同じ違反パターン。

**How to apply:**
- ❌「ファイル `<fileId>` を共有してください」
- ✅「[こちら](https://docs.google.com/a/orgiast.jp/spreadsheets/d/<fileId>/edit) を共有してください」
- 共有依頼に限らず、「このファイルで合ってますか」「〇〇の中身を確認して」等ファイルに言及する全文脈に適用
- Driveのfile/folderは`?authuser=自分のメール`も忘れずに付ける([[feedback-google-workspace-url-format]])

**kim が開く「成果物ファイル」は Google Drive に置いて Drive URL で渡す（2026-08-07 kim確定・毎回の基本ルール）:**
- プロンプト・資料・レポート等、**kim に読ませる/使わせるために作ったローカルファイルは、ローカルパスやワークスペース相対リンクで渡さない**（kim は Galaxy モバイル運用が多く、VSCode のワークスペースリンクは1クリックで開けない＝実際に「ワンクリックしても開けない」と却下された）。
- → **Google Drive の Doc 等にして、`docs.google.com/a/orgiast.jp/document/d/{ID}/edit` 形式の URL で渡す**（[[feedback-google-workspace-url-format]]・docsホストは`/a/orgiast.jp/`でauthuser不要）。作成は Drive MCP `create_file`（`textContent`＋`contentMimeType:text/plain`でDoc化、parent=作業ファイル `1uA0J3kPfL7O5t0Ro1jSfi2xDEJE-Y0si`）。ChatGPTに貼るプロンプトは「ここからコピペ」の区切りを本文に入れる。
- ❌「保存先: web/docs/foo.md」／❌ `[foo](学会協賛メディア/web/docs/foo.md)`（モバイルで開けない）
- ✅「[媒体資料プロンプト](https://docs.google.com/a/orgiast.jp/document/d/1Wnqoj.../edit)」（Drive Doc）
- **Why:** 2026-08-07 kim「こういうの開くの面倒だから1クリックで開けるようにして。毎回基本ルールにして」→ ワークスペース相対リンクを出したら「ワンクリックしても開けない。GoogleドライブのURLにして」。素パス/ローカルリンクは開く手間を強いる＋モバイルで機能しない（[[feedback-minimize-user-work-absolute]] 違反）。
- 例外: **開発中のコード参照**（バグ調査でソース行を指す等、IDE前提の文脈）は従来どおり `path#L42` リンクでよい。判定軸＝「kim が中身を開いて使う成果物か（→Drive URL）／開発上の位置指定か（→パスリンク可）」。

関連: [[feedback-user-handoff-step-detail]] [[feedback-ui-navigation-accuracy]] [[feedback-minimize-user-work-absolute]]

**再発と機械的な封じ込め（2026-08-28・PR #91 マージ済み）**: マキモノの指示書を
`[docs/makimono-auto-approve.md](docs/makimono-auto-approve.md)` と相対リンクで提示して kim に指摘された
（「こういうファイルは全部GoogleDriveにあげてURLを提示するっていうルールじゃなかったっけ？」）。
既存の `url-format-guard.ps1` は**生URLが日本語に隣接して壊れる型しか見ていない**ので、この型は素通りしていた。
- `tools/doc-link-drive-guard.mjs`（Stop hook・全PC配布済）: ドキュメント拡張子
  (.md/.pdf/.docx/.xlsx/.pptx/.csv/.txt) への **http でないリンク**を検出したら exit 2 で止め、Drive へ上げる手順を出す。
  除外＝行アンカー付き `path#L42` / コード拡張子 / `/memory/`・`.claude` を含むパス / 脱出タグ `[LOCAL-PATH-OK]`。
- **リポジトリ配布物が正本のドキュメントも、kim に提示する時は Drive の閲覧コピーを作って URL で渡す**。
  Doc の冒頭に「閲覧用コピー・正本はリポジトリ・最終同期日」を書いて二重管理の誤解を防ぐ。
⚠️ **text/plain → Doc 変換は markdown 記号をエスケープする**（`## 見出し` が `\#\# 見出し` と表示される）。
  Drive に上げる本文は `#` `-` `*` を使わず `■` `・` のプレーン整形で書く。MCP に本文上書きは無く削除も禁止なので、
  崩れた版は**リネームして退避**し（例: 「（旧・書式崩れ／見ないでOK）…」）、作り直した方を正にする。

**3度目の再発と、ガードの盲点（2026-09-02）**: NF民泊の売却Q&A回答案を作り、
「保存先: `C:\Users\...\scratchpad\NF民泊_KST質問4点_回答案.md`」とバッククォート付きの
ローカルパスで提示して kim に指摘された（「書類は全てワンクリックでURLでというルールなかったかな」）。
しかも**渡したのは scratchpad**＝セッション用一時領域で、kim には端末上ですら開けない場所だった。

**なぜ hook で止まらなかったか（実測で特定）**: `doc-link-drive-guard.mjs` の `findLocalDocLinks` は
**Markdown リンク `[label](dest)` の形しか見ていなかった**。バッククォート裸パス／裸パスは
正規表現に一度もマッチせず hits=0 → exit 0 で素通り。
`[回答案](C:/...)` や `[指示書](docs/foo.md)` は検知できていたので「ガードがある」と誤認していた。
→ **2026-08-06 の url-format-guard.ps1 と全く同じ失敗の型**（「ある型だけ見るガードを、
全型を見るガードだと思い込む」）。ガードを作ったら**通す側だけでなく素通りする型を必ず実測で列挙する**。

**恒久対策（Codexに委譲・実装済み）**: `findLocalDocLinks` に裸パス検出を追加。
Windows絶対パス／POSIX絶対パス／区切りを含む相対パス＋ドキュメント拡張子を、
バッククォート内も含めて検知。Markdown リンク・外部URLの範囲は excludedRanges で二重計上を回避。
除外方針（[LOCAL-PATH-OK] / /memory/ / .claude / #L42 / コード拡張子 / 区切り無しの裸ファイル名）は据え置き。
`node --test tools/doc-link-drive-guard.test.mjs` 13/13 PASS。
なお `C:\Users\uers\orgiast-claude-rules`（hook 登録先）と `C:\Users\uers\Downloads\orgiast-claude-rules`
（作業先）は**同一 inode のハードリンク**なので、片方を直せば hook 側にも反映される（実測確認済み）。

**4度目の再発と `.claude` 除外の盲点（2026-09-03）**: AI業務基盤の設計書を作り、
`[design-ai-ops.md](C:/Users/uers/.claude/design-ai-ops.md)` と**絶対パスの Markdown リンク**で提示して
kim に指摘された（「クリックしたらひらけるようにしてというルールは？」）。VSCode 拡張のリンクは
**ワークスペース相対パスしか解決しない**ので絶対パスは1クリックで開かず、そもそもモバイルでは開けない。

**なぜ hook で止まらなかったか**: `doc-link-drive-guard.mjs` の除外方針が
**「`/memory/` または `.claude` を含むパスは除外」**（内部用パスの想定）なので、
`C:/Users/uers/.claude/design-ai-ops.md` は**設計上そのまま素通りする**。
裸パス検出を足した 2026-09-02 の改修でも、この除外が効いて検知されない。
→ **`.claude` 配下に置いた「kim に読ませる成果物」がガードの死角**。
`~/.claude` は内部設定と kim 向け成果物が同居するので、パスだけでは区別できない。

**How to apply（追加）:**
- kim に読ませる文書は**最初から `~/.claude` に置かない**。作ったらその場で Drive Doc にして URL で渡す。
  ローカルは正本として残してよいが、**kim への提示は Drive URL だけ**にする。
- Markdown → Doc は **`text/html` で上げる**（`contentMimeType: 'text/html'`）。
  `text/plain` だと `##` が `\#\#` にエスケープされるが、HTML 経由なら**見出し・表・太字がそのまま Doc になる**（実測）。
  変換は `marked`（`~/.claude/node_modules` に導入済み）で `marked.parse(md, {gfm:true})` → `<style>` を付けて渡す。
- Doc は必ず **read-back verify**（`read_file_content`）して、見出しが `#` として生きているか・表が表になっているかを確認する。
- Doc の冒頭に「正本は <ローカルパス>・このDocは閲覧用コピー・最終同期日」を書く（二重管理の誤解を防ぐ）。
