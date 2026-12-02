---
name: feedback_check_origin_main_before_delegating_fb
description: "不具合フォームの件を Codex に委譲する前に、候補リポジトリ全部の origin/main を `git log --grep` で確認する（既に別セッションが直して main にマージ済みのことがある）"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9e2deaa5-ad1d-4573-a900-8d9722753c57
  modified: 2026-10-02T11:12:32.027Z
---

2026-10-02 実害: 営業アプリの不具合フォームに入っていた「購買部 ⑦完了報酬転記でエラー画面」を Codex に 40 分かけて実装させたが、購買部管理アプリの origin/main には **同日 17:30 に PR #27（Issue #23）で同じ修正がマージ済み**だった。cherry-pick で4ファイル競合して初めて気付き、Codex の成果は破棄。

**Why:** フォームの件は複数のリポジトリにまたがり、別セッション／別PC が GitHub Issue 経由で先に直していることがある。作業ツリーのブランチが古い main 基準だと手元では未修正に見える。

**How to apply:** FB を委譲する前に①該当リポジトリを特定したら `git fetch origin && git log origin/main --since=<FB日時> --oneline` と `gh issue list --search "<キーワード>"` を見る ②main に修正があれば「実装せず、本番反映の確認と done 化・報告者DMだけ」にする ③Codex の指示書にも「origin/main の直近コミットと open/closed Issue を先に確認し、既修正なら実装しない」を1行入れる。関連: [[feedback_booth_feedback_resolve_api_closes_reinjection_loop]] [[feedback_parallel_sessions_duplicate_the_work]]
