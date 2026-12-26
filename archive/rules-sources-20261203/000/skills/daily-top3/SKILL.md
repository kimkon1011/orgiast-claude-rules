---
name: daily-top3
description: 4社（オージャスト/Reブース/NEXTForward/東邦鋼業）の日次TOP3経営サマリーの取得・再生成・パイプライン点検。「今日のTOP3」「日次TOP3」「4社の状況」「今日の経営サマリー」「各社どうなってる」など日次の経営状況確認の依頼が来たら必ずこのスキルを使う。
---

# 4社 日次TOP3（スマホ経営OSの入口）

## 既存パイプライン（まず状態確認、二重実装しない）
- 生成: `orgiast-weekly-bot` repo の `src/daily_top3.py` + `.github/workflows/daily-top3.yml`（日次 07/08時 JST）→ Opus で4社TOP3 → `TOP3_INGEST_URL` へ POST
- 表示: secretary-pc の `Top3Widget`（Dashboard 最上部）。state は `~/.claude/secretary-state/top3.json`、API は `app/api/top3/route.ts`(GET) / `ingest`(POST, `x-top3-secret`)

## 手順
1. **鮮度確認**: `~/.claude/secretary-state/top3.json` の生成日時を読む。今日の分があればそれを提示。
2. **無い/古い場合**: `gh run list --repo kimkon1011/orgiast-weekly-bot --workflow daily-top3.yml` で失敗確認 → `gh workflow run` で強制発火 → `gh run view --log` で結果 assert（/deploy-verify の流儀）。
3. **提示時の必須観点**:
   - NEXTForward 民泊は赤字継続案件（一次源「新【NF】民泊価格自動化」Sheet `1YLBuZmKN…`）— 必ず含める
   - 東邦鋼業は粗利累積昨対比の悪化トレンド（一次源「年間予算管理（東邦）」Sheet `10ENyCXa…`、会計期4月開始）
   - オージャストはネクサスを分析対象から除外（既知の主力・年-10%減衰前提）、非ネクサスの伸び率を見る
   - 案件一覧の粗利80万/件はHR用プレースホルダ — 経営判断に使わない（freee 売上で判断）
   - pending 通知（signup/consultation/inquiry）件数+最古経過時間（24h/72h/168h エスカレーション）
4. **データソース直参照が必要な場合**: memory `project_orgiast_100oku.md` のデータソース一覧（年間予算は親シート I3 セル経由で最新期 URL 取得）。

## 注意
- 会計期: オージャスト=10月開始 / 東邦=4月開始
- Sheets URL を kim に提示する時は `/a/orgiast.jp/` 形式
