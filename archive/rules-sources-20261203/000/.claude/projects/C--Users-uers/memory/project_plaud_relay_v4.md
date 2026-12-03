---
name: project_plaud_relay_v4
description: Plaud→tl;dv の音声中継（Vercel plaud-audio-proxy）v4 対応 PR #1 は作成済みで、本番マージは kim 承認待ち
metadata:
  node_type: memory
  type: project
  originSessionId: 011f31a4-5260-432e-ad91-4a82ff36d11c
  modified: 2026-11-20T11:34:55.773Z
---

2026-11-20 に原因と置き場所を確定。中継のソースは GitHub kimkon1011/plaud-audio-proxy（master、Vercel、api/audio.js）。送り側（orgiast-claude-rules #2467、nightly-repo の tools/plaud-to-tldv.mjs）は v4 では token の f に `of_` 付き ID を入れるが、中継は旧 /file/temp-url 固定で 403 → `imported=0 failed=21`。直接の署名URLも HEAD は 403 なので、中継側の対応が必須。

修正: PR https://github.com/kimkon1011/plaud-audio-proxy/pull/1（branch fix/plaud-v4-relay、commit 7f52f57）。of_/f_ の ID は /file-app/v4/files/detail → AUDIO_TRANSCODED→AUDIO の content_url、無ければ POST /file-app/v4/files/content/url。許可ホストに cloudfront.net を追加（v4 の配信ホストは未実測）。Windows で node --test 19件合格。

**Why:** マージ＝Vercel 本番反映なので kim 承認が必要。kim-inbox ask は3回目で登録済み（id ki-20261120112835-cd33、key plaud-relay-v4-merge-20261120）。next-session.md は無人セッションから編集不可だった。
**How to apply:** kim-inbox の回答を見る。承認後に PR #1 をマージし、plaud-to-tldv.log の最終 `imported=` 行が1以上になることを確認する（auto-progress の定期チェック「Plaud音声中継v4対応の取り込み再開」、期限 11/27 で登録済み）。0 のままなら、v4 の配信ホストが許可リスト外（中継が 502）の可能性を先に疑う。確認できたらこのメモを削除提案。
