---
name: feedback-github-403-is-unverified-not-absent
description: seisaku-team-org リポの collaborator/招待は専用 gh 設定(GH_CONFIG_DIR=~/.config/gh-seisaku-team-org)で Claude が直接確認・送信する。kimkon1011 の 403 は「未確認」であって「未招待」ではない
metadata:
  node_type: memory
  type: feedback
  originSessionId: de3f18a7-3899-4362-bb97-9556d6e5581f
  modified: 2026-10-04T06:40:06.153Z
---

**事故 (2026-10-04):** makimono-cli で西さん(nishiOrgiast)の招待が既に「Pending Invite」だったのに、kimkon1011 の gh では invitations API が 403 で読めず、確認しないまま「再招待してください」とデスクトップ手順を kim に渡した。kim のスクショで既に招待済みと判明。

**Why:** この PC の GitHub 資格情報は kimkon1011 だけだった。seisaku-team-org(type=User の個人アカウント)所有リポの collaborators/invitations は所有者本人でないと読めない。403 を「確認できない」と書かず、手作業依頼に進んだ。

**How to apply:**
- seisaku-team-org リポの権限操作・確認は、専用設定ディレクトリで実行する（kimkon1011 の既定ログインは切り替えない）:
  `GH_CONFIG_DIR="$HOME/.config/gh-seisaku-team-org" gh api repos/seisaku-team-org/<repo>/invitations`
  招待の送信も同じ設定で `gh api -X PUT repos/seisaku-team-org/<repo>/collaborators/<user>`。
- 403 / 権限不足で読めない外部状態は「未確認」と書き、手作業依頼の根拠にしない。まず上の経路で照会する。
- 専用ログインの有無は `$HOME/.config/gh-seisaku-team-org/login-result.txt`（先頭 OK/NG）と `GH_CONFIG_DIR=... gh api user --jq .login` で確認する。
- 無い／切れていたら、Claude が裏で `gh auth login --web` を起動してコードを渡す方式は**使わない**（kim 不在中に約15分で期限切れになる。2026-10-04 に2回失効）。デスクトップのショートカット「seisaku-team-org GitHub承認（ダブルクリック）」が、開いた時点でコードを発行し、`GH_BROWSER` で Chrome のシークレットウィンドウを開き、ログイン後に login が seisaku-team-org か検証し、違えば logout する。消えていたら memory の手順で作り直す。
- 社内メンバー(西さん等)への返信は、kim を経由せず fleet-mail の note で相手 PC に送る（西さん PC = DESKTOP-04U31RG）。Gmail は内部宛禁止のまま。

関連: [[reference-github-personal-repo-collaborators-are-write-only]] [[feedback-internal-messages-in-chat-not-gmail-draft]] [[feedback-handoff-regret-root-cause-every-time]]
