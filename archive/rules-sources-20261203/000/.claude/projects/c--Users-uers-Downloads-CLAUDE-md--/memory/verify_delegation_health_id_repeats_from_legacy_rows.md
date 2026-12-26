---
name: verify-delegation-health-id-repeats-from-legacy-rows
description: delegation-health の finding は「24h 窓に旧実装が書いた台帳行が残っているだけ」で再掲される。ledger 行の attempts/fastFail フィールド有無で新旧実装を見分けてから起票を close する
metadata: 
  node_type: memory
  type: reference
  originSessionId: 13d0df8c-d32b-4e8f-b3c8-1d9e343c2b7d
  modified: 2026-09-16T16:54:39.737Z
---

`~/.claude/delegation-health.json` の finding は**直近24h窓の `executor-usage.jsonl` を機械的に数えるだけ**なので、
「真因は既に修正済みだが、修正前の実装が書いた行がまだ窓内に残っている」だけで同じ id が再掲され続ける。
2026-09-17 実測: `codex_empty_output` が 09-16 03:05 の run で 10件、09-17 の窓でも 2件出ていたが、
その2件はどちらも `attempts`/`fastFail` フィールドを**持たない**行＝ `f914f99`(#398) が再試行実装と同時に導入した
フィールドが無い＝修正前の codex-do が書いた遺物だった。実走以降 out=0 は 0件。

**Why:** 起票文の「翌日の health に同 id が出ないこと」を文字通り読むと、窓から旧行が外れるのを待つだけの期間に
「未達」と誤判定して再実装・再デプロイを焼く。逆に旧行の存在自体を「まだ壊れている」証拠と誤読もする。

**How to apply:**
1. 判定は `collectFindings()` を実データで**未来窓投影**する（`--now` か直接呼び）。該当 id が消える日が特定できる。
2. ledger 行のフィールド有無で**新旧実装を切り分ける**。`git log -S "<フィールド名>" -- <tool>` で導入コミットを確定し、
   行の時刻と突き合わせる。フィールドが無い行は「修正前の実装が書いた」＝原則 non-actionable。
3. `codex-do.mjs` のコピーはこのPCに40本以上ある。現役経路か否かは `grep -c FAST_FAIL_SECS <path>` で判定でき、
   STALE なのは repo-backups / Temp / 放棄 worktree のみで実行経路ではないことを確認してから「再発の真因」と結論しない。
4. ここまで実測して初めて「実装不要・再実測で確認」として閉じる。[[feedback-auto-session-stale-ticket-verify-first]] の具体手順。
   恒久的に再掲を止めるなら検出器側で旧行を除外する変更が要る（スコープ判断は別途）。

**関連**: [[verify-codex-do-quota-detection-false-positive]] / [[reference-delegation-health-check]]
