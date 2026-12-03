---
name: feedback-seat-number-only-and-drive-handoff
description: PCは割り当て番号(作業用014等=fleet-pc-mapのremoteName)でしか呼ばない。hostname・自己推測番号は禁止。他席への手順・秘密はローカルパスでなく対象席アカウントに共有したGoogleドキュメントでその席のClaudeに読ませる(2026-11-04 kim厳命)
metadata:
  node_type: memory
  type: feedback
  originSessionId: 70ecd572-51c5-40e8-be39-e5b7b56ec981
  modified: 2026-11-05T09:01:47.264Z
---

PC は Chrome リモートデスクトップの割り当て番号（作業用014・kim-PC など、fleet-pc-map.json の remoteName）でしか呼ばない。hostname（DELL、DESKTOP-XXXXXXX）や自分で推測した番号を人向けの文章に出さない。自席は `tools/seat-name.mjs --self` で引き、引けなければ「番号未登録の席（hostname: X）」と書く。

他の席で実行させる手順・秘密は、scratchpad などのローカルパスで kim に「開いてコピー」させない。Google ドキュメントにして対象席のアカウントに共有し、その席の Claude 自身に読ませて実行させる。kim に渡すのは、その席の Claude に打つ1行だけにする。

**Why:** 2026-11-04、作業用014（hostname DELL）の Claude が自席を「作業用999」と名乗り、kim-PC の Claude も「DELL 席」と書いたため、kim が席の特定を往復で解く羽目になった（kim:「ユーザーにとっては相当負担」）。同じ日に、enroll コマンドを scratchpad の txt に置いて「4行目をコピー」と手渡し、「クリックで開けない・場所も書いていない」と指摘された。

補足（2026-11-05 実測）: fleet-mail の「user-PC」（seisaku-team@）は 10/30 から lane-health を送ってくる登録済みの席。作業用014（hostname DELL、OS ユーザー USER）とは別の機体。名前が似ていても同一視しない。

**How to apply:** ONBOARDING §1.5.0.2 / §1.5.0.3。gate は `tools/seat-name-gate.mjs`（SEAT-NAME / LOCAL-HANDOFF）。関連: [[feedback-file-reference-always-link]] [[feedback-minimize-user-work-absolute]]
