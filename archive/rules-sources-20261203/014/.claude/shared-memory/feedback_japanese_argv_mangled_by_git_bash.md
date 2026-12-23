---
name: feedback_japanese_argv_mangled_by_git_bash
description: Git Bash から curl.exe 等のネイティブ Windows exe に日本語引数を渡すと CP932 に変換されて壊れる。API が「見つからない」と答えたら、まず自分の計測経路を疑う
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 6e876b4e-ec0a-4fc8-9097-62c96b02af46
  modified: 2026-09-24T19:51:45.341Z
---

Git Bash（MSYS2）は **ネイティブ Windows の exe を起動するとき argv を ANSI コードページ（日本語環境では CP932）へ変換する**。
そのため `curl -sL --get --data-urlencode "event=株式会社トラストスタジオ" "$URL"` は、
UTF-8 ではなく **CP932 のバイト列を percent-encode して送る**。受け取ったサーバ側では
`������Ѓg���X�g�X�^�W�I` のような文字列になり、名前照合は必ず外れる。

**2026-08-28 の実害**: ブース制作アプリの案件情報 API が「実在案件でも `case not found` しか返さない」と
1セッションかけて結論づけ、`SpreadsheetApp.getActive()` が web app で null になっている等の仮説を立て、
version 3 を一時デプロイして A/B までやって「以前から壊れていた」と引き継いだ。
**実際には API は最初から正常**で、壊れていたのは curl の引数だけだった。
同じ文字列を Python の `urllib.parse.urlencode` で送った瞬間に `ok:true` が返った。

**Why:** 計測経路の文字化けは「サーバ側の不在」と区別がつかない。エラーメッセージ（`case not found`）は
**入力が化けても正しく動いても同じ文言**になるので、症状だけでは絶対に判別できない。

**How to apply:**
- 日本語を含むリクエストの検証は **argv を通さない**。ヒアドキュメントで Python/Node のスクリプトに渡すか、
  スクリプトファイルに書いて実行する（heredoc は stdin なのでバイト列が保存される）。
  `python - <<'PY' … urllib.parse.urlencode({...}) … PY` が最短。
- どうしても curl を使うなら、**percent-encode 済みの ASCII 文字列**を作ってから渡す。
- API が「見つからない」を返したら、**その API に「今なにを受け取ったか」を返させる**診断を先に作る
  （token で保護した `action=diag` を一時デプロイ→確認→削除）。受信パラメータをそのまま echo させれば
  1往復で切り分けが終わる。仮説を並べる前にこれをやる。
- 出力側の化け（`UnicodeEncodeError` / コンソールの文字化け）は別問題。`sys.stdout` を
  `io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')` で包む。入力側の
  [[feedback_python_reads_files_as_cp932_on_jp_windows]] とも別物で、3つとも独立に起きる。
- 同じ理由で [[feedback_codex_prompt_via_file_not_argv]]（Codex への指示を argv で渡すな）が成立している。
  **argv は日本語と特殊文字の両方を壊す経路**だと覚える。

**2026-08-30 追記 — 化けた文字列は「指紋」から元を特定できる（が復元はできない）**:
不具合フォーム中継キューに 08-28 から滞留していた1件の `app_name` が
`U+FFFD 77 FFFD FFFD FFFD FFFD FFFD U+01D7 FFFD FFFD 41 FFFD 76 FFFD FFFD` になっていた。
これは **CP932 バイト列を UTF-8 として decode した結果**で、次の規則で決まる:
- 0x00-0x7F のバイトはそのまま ASCII として生き残る（`購買部管理アプリ` の CP932 は `8D 77 94 83 …` なので `77`='w' が残る）
- 単独の 0x80-0xBF / 不正なリードバイトは `U+FFFD` に潰れる（**ここで情報が消えるので復元は不可能**）
- たまたま `C7 97` のように**正しい UTF-8 の2バイト列**になった箇所だけ実在の文字（`U+01D7`）が残る

**生き残った ASCII と U+FFFD の並びは元の文字列の指紋になる**ので、候補文字列を CP932→UTF-8 decode して
並びが一致するか照合すれば元テキストを同定できる。今回はこれで本文末尾が `対応不要。`
（`91 CE 89 9E 95 73 97 76 81 42` → `FFFD U+0389 FFFD FFFD s FFFD v FFFD B`）だと確定し、
**Issue 化せず対象外として ack する**判断ができた。化けた文字列を「読めないゴミ」で片付けない。
この滞留が2日続いた構造的な理由は [[feedback_unmappable_queue_item_retries_forever]] に分けて書いた。

**2026-09-25 追記 — 化けた feedback Issue は「投稿側の計測経路」を先に疑う（再調査の禁止）**:
purchasing-management-app の Issue #5（文字化けした不具合報告、2026-08-29 起票）を auto-session が拾い、
「アプリのエンコーディング不具合では」と調査しかけた。実際は `2026-08-29-1.summary.md` に
**curl 経由のテスト投稿が bash argv で化けた**と既に記録されており（DM message id が Issue 本文の
Discord リンクと一致）、アプリは健全だった。
**How to apply**: 文字化けした Issue を見たら、①本文の `Discord:` リンクの message id ②同時期の
auto-session 記録 を突き合わせる。`提出者: 不明 / 画面: 不明` かつ自由記述だけが U+FFFD で
テンプレート行（`提出元URL:` 等）が正常なら、**起票側（Node/UTF-8）ではなく入力側で化けている**と確定できる。
本リポジトリ（アプリ）に GitHub 起票コードは無いので、その時点でアプリ側はシロ。

[再発防止] 判定はローカル summary でなく Issue 本文に残す
原因: 2026-08-29 のセッションは文字化けの原因（curl argv）を `auto-session/runs/*.summary.md` にだけ書き、
Issue #5 には何も残さなかった。結果 Issue は「読めない報告」のまま約4週間放置され、**クローズする判断が kim の手作業**になった。
同じ判定は後続の auto-session（2026-09-25）が数分で出せた＝最初から Claude 側で完結できた作業だった。
対策: 判定が「対応不要・テスト投稿・アプリ側シロ」でも、**必ず Issue にコメントしてクローズ（またはクローズ提案）まで自分でやる**。
ローカルの run summary は証跡であって報告先ではない。kim に残すのは「マージの1タップ」だけ。
機械化: 本 memory（feedback_japanese_argv_mangled_by_git_bash）に追記。恒久ルール化は
`auto-session.mjs` の完了条件に「Issue へのコメント有無」を足すのが本筋（orgiast-claude-rules 側・別レーン）。

## 同じ MSYS の argv 書き換えで `git show origin/main:<path>` が壊れる（2026-09-06 実測）

コードページ変換だけでなく **MSYS のパス変換**も argv を書き換える。Git Bash で

    git show origin/main:.github/workflows/x.yml

を打つと `/` を含む引数を Windows パスと誤認し、`origin\main;.github\workflows\x.yml` に変換されて
`fatal: ambiguous argument` で落ちる（**ファイルは実在するのに「無い」と言われる**）。
クォートしても効かない。**`MSYS_NO_PATHCONV=1` を前置きする**と通る。

**なぜ重要か**: `git show origin/main:<file>` は
[[feedback_concurrent_sessions_share_worktree]] が「マージ済みか」「main とバイト同一か」を
**ファイル単位で判定する唯一の手段**として指定している検証コマンド。これが黙って落ちると
「未コミット差分が実在する」と誤判定し、他セッションの作業を巻き込んだ commit をしにいく。
`git show ... | cmp -s - <file>` の形では**空入力と比較して DIFF が出る**ので、落ちたことに気付けない。
→ **この比較を回す前に1件だけ手で叩いて出力が空でないことを確かめる**。
