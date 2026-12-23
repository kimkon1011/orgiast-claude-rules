---
name: feedback_shared_clone_concurrent_sync_breaks_silently
description: 複数の定期タスクが同じクローンを同時に git reset --hard すると、tracked ファイルが一瞬消えて「対象が見つからない」で落ち、しかも Add-Content のログ行が黙って捨てられて証拠が残らない。排他と落とさないログが要る
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b154bcb5-d35b-4cfe-bbc0-0057bca4c9e3
  modified: 2026-09-02T05:24:50.209Z
---

**同じクローンを複数プロセスが同時に同期する設計には、排他と「落とさないログ」を必ず入れる。**

**Why（2026-09-02 実測・orgiast-claude-rules の夜間ラッパ）**: 定期タスクが8本になった日に2つの実害が同時に出た。

1. **ログ行が黙って消える**。ラッパを**8本同時**に起動したところ、**全プロセス exit 0 なのにログは 24行中 5行しか残らなかった**。
   `Add-Content` はファイルが他プロセスに掴まれていると**非終了エラー**を出すだけで、既定の
   `$ErrorActionPreference='Continue'` の下では**その行を捨てて処理を続行**する。
   結果、「動いた証拠」も「落ちた証拠」も残らない。**検証の土台そのものが壊れる**
   （[[feedback_exit_zero_hides_nightly_batch_failure]] の一段深い版：exit code だけでなくログも嘘をつく）。
2. **同期中は tracked ファイルが一瞬消える**。`git reset --hard` はファイルを書き換える際に一度消すため、
   別プロセスから `Test-Path` すると**偽になる瞬間がある**。
   実測: 片方が reset を繰り返す間にもう片方から存在確認を 21,738 回して **71回（約0.33%）が偽**。
   ラッパはこれを「対象が見つからない」と解釈して **exit 1** で落ちていた（`OrgiastNightlyBatch` が
   03:00:02 に exit 1・ログ行ゼロ。行は実害1で消えていた）。

**How to apply**:
1. **同期→自己更新→対象の存在確認までを名前付きミューテックスで排他する**。対象の実行自体は排他の外に出す
   （長時間ジョブが他タスクを待たせないため）。取得待ちには上限を置き、**タイムアウトしても中断せず**
   `warn:` を残して続行する。放棄されたミューテックス（`AbandonedMutexException`）も取得扱いにする。
2. **ログは絶対に捨てない**。`Add-Content -ErrorAction Stop` ＋ 短い待ちでリトライ、それでも書けなければ
   **プロセス別ファイルへ退避**する。「書けなかったので黙って続ける」は最悪の選択。
3. **存在確認は1回で断じない**。共有ツリーでは1秒後に再確認するだけで大半の偽陰性が消える。
4. **同時実行のフォールトインジェクションをテストに入れる**。今回のバグは**逐次の正常系テストでは1件も捕まらなかった**
   （11件 pass の状態で両方とも生きていた）。N本同時に起動し、
   ①全プロセスが exit 0 ②**期待した行が1行残らず全部ある** ③「対象が見つからない」が0件、を assert する。
5. **「今日は8/8成功・warn 0」を根拠にしない**。衝突は確率的なので、たまたま当たらなかった日は正常に見える。
   証拠が確率で消える設計になっていないかを疑う。

[[feedback_scheduled_tasks_must_not_run_from_dev_tree]] [[feedback_self_updating_launcher_clobbers_working_copy]]
