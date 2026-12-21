---
name: reference-media-radar-matching
description: "メディアレーダー案件マッチングは「リード情報を開示」1件15,000円(大型30,000円)・先着・課金取消不可。読み取りは Playwright で可"
metadata:
  node_type: memory
  type: reference
  originSessionId: 69e7767c-058c-4892-bcb8-197b8d9c37a9
  modified: 2026-11-12T09:39:32.048Z
---

- 通知: 「【メディアレーダー】…案件が公開されました」が hospital@orgiast.jp グループ経由で kim@ にも届く(2026-09〜10 で約17件、医療系はほぼ0)
- 提案方法: メール返信ではなく管理画面 consultation_list.php の「リード情報を開示する」(POST)→相手の連絡先が出る→自社から連絡。**1件15,000円(月1,000万以上の案件は30,000円)、先着、開示後の課金取消不可**(2026-10-23 管理画面で実測)。現プラン=無料プラン。サイドバーに「無料開示リンク取得」あり(中身未調査)
- 読み取り専用スクリプト実績: Playwright + `学会協賛メディア/media-kit-node/.env.local` の MEDIA_RADAR_LOGIN_ID/PASSWORD、chrome-profile は `out/media-radar/`。ログイン処理は media-radar-profile.mjs の ensureLogin を流用
- 自動開示は課金を伴うので、判定合格案件のみ・月上限付きで行う。学会協賛ナビ([[project-gakkai-db]])の禁止業界([[feedback-gakkai-realestate-ban]])は除外
- **実装済み (2026-10-25)**: `CLAUDE.md配布/学会協賛メディア/media-kit-node/` に `media-radar-matching.mjs`（判定・費用・月上限・提案文、LLM不使用=0円）、`media-radar-read.mjs`（一覧の読み取り専用取得）、`media-radar-disclose.mjs`（開示実行）、`media-radar-matching.test.mjs`（9テスト）。開示は4重ガード: verdict=pass・月2件/3万円・`--commit`・環境変数 `MEDIA_RADAR_AUTO_DISCLOSE=1`。**最後の1つを設定しない限り課金は起きない**（既定 dry-run）。過去60日19件の判定は pass 0 / reject 19 で目視結論と一致。台帳 `out/media-radar/disclosures.json`、レポート `out/media-radar/judgement-report.md`。残: 「無料開示リンク取得」の実機確認
- **2026-11-12 実測: 日次が沈黙失敗していた**。daily-log は 11/05・06・09〜12 が `spawnSync ETIMEDOUT`（read を15分で打ち切り。11/12 は起動16分後に cases.json 保存済み＝取得は成功、打ち切りで判定に進めず）。失敗は log だけで kim に届かず、kim の「進捗どう？」で発覚。修正（段階別トレース・タイムアウト延長・新しい cases.json があれば判定続行・失敗時 kim-inbox info）を Codex に依頼。「タスクが起動した」だけでなく daily-log の error 有無まで見て完了判定する
- **kim 決定 (2026-11-05): B＝自動開示しない。合格案件ごとに kim が承認**。日次タスク OrgiastMediaRadarDaily（毎日10:10）が `media-radar-daily.mjs` で判定し、合格は kim-inbox に ask（「開示OK」か「見送り」）で積む。`MEDIA_RADAR_AUTO_DISCLOSE` は設定しない。kim が「開示OK」と答えたら、その案件だけ `media-radar-disclose.mjs --commit` で開示する
