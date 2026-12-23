---
name: project-4sha-smartphone-keiei-os
description: kimの中核構想＝4社(オージャスト/Reブース/NEXTForward/東邦)をほぼスマホのClaude会話だけで経営・実働する「経営OS」。日次TOP3はその入口
metadata: 
  node_type: memory
  type: project
  originSessionId: 03636da3-d2bd-4e22-80f7-e3792584e552
---

kimの最上位ビジョン（2026-04の Claude Cowork 会話で言語化、2026-06 に再依頼）: **4社をほぼスマホのClaude会話だけで回す**。経営判断だけでなく実働（マーケ施策実行/顧客DBからメール送信/経費の無駄抽出→コスト削減/過去販売データ・議事録・Gmailから提案作成）をスマホ最小操作で自動化し、自分の可処分時間を増やしつつ業績を上げる。社員もスマホClaudeを使う。

**重要な経緯認識**: 2026-04の会話の結論（Claude Project＋Cowork＋Driveハブ）は**現環境で既に上位互換に置換済み**。当時kim自身が見抜いた「Cowork↔Project が同期しない／共有記憶ハブが要る」問題は、現在の構成で解決済み:
- [[project-claude-mobile]] = スマホ→PCのClaude Code を Tailscale 経由で叩く。ファイル/MCP/コード/メモリ全部使える真の「スマホ実働エンジン」。Project/Cowork より強力。
- メモリシステム = セッション横断の永続知識＝「共有記憶ハブ」。
- [[project-secretary-pc]] = 「これだけ見ればOK」ダッシュボード＝経営の入口。
- MCP（Drive/Gmail/Calendar/[[project-discord-mcp-connector]]）＋各社自動化（[[project-orgiast-100oku]] weekly-bot, GASコマンドキュー [[feedback-gas-command-queue]]）。

**推奨アーキテクチャ（層モデル）**: ①データ層=4社の各シート＋Gmail/Drive/Calendar/Discord ②ナレッジ層=各社の会社概要/料金表/判断基準/過去実績(2026-04のDrive成果物はここに活きる) ③司令塔層=Claude Code＋メモリ(スマホから claude-mobile で操作、Project/Cowork は使わない) ④自動化層=週次bot/日次TOP3/経費抽出/提案ドラフト等のskill ⑤UI層=秘書アプリ(入口)+claude-mobileチャット(随時実働)+Discord(指示の出口)。

**4社データ源**: オージャスト=[[project-orgiast-100oku]] / Reブース=折口案件＋100億シート＋freee / NEXTForward=[[project-nextforward-minpaku]] / 東邦=[[project-toho-kogyo-gyoseki]]。

**Phase 0 実装済み（2026-06-15）= 4社日次TOP3を秘書アプリに**:
- secretary-pc: `lib/top3.ts` / `app/api/top3/route.ts`(GET) / `app/api/top3/ingest/route.ts`(POST, `x-top3-secret`) / `components/Top3Widget.tsx`(Dashboard最上部)。state= `~/.claude/secretary-state/top3.json`。本番ビルド+`next start -p 3940`再起動で稼働、GET/ingest検証済。ingest secret は secretary-pc `.env.local` の `TOP3_INGEST_SECRET`(値はファイル参照、メモリに書かない)。
- 生成ジョブ: [[project-orgiast-100oku]] weekly-bot に `src/daily_top3.py` + `.github/workflows/daily-top3.yml`(日次07/08時JST)。オージャストは既存collect()のKPI再利用、NF/東邦/Reブース折口は対象シート軽量フェッチ→Opusで4社TOP3→`TOP3_INGEST_URL`へPOST。
- **未完(kim 1回設定)**: ①weekly-bot SA に NF(1YLBuZmKN)・東邦(10ENyCXa)シートを閲覧共有 ②GH repo kimkon1011/orgiast-weekly-bot に Variable `TOP3_INGEST_URL`=https://claude-pc.tailc5d751.ts.net/secretary/api/top3/ingest + Secret `TOP3_INGEST_SECRET`(=.env.localと同値) ③daily_top3.py+workflowを push ④Actions手動発火でテスト。

**How to apply:** この構想に関わる依頼では Project/Cowork へ戻さず、Claude Code＋メモリ＋MCP＋秘書アプリの現構成上で組む。Phase0は実装済(上記)。次は各社「一番効く実働skill」を1個ずつ(候補: NF経費ムダ抽出 / Reブース提案ドラフト自動化)。

## 索引の要約
- 入口=日次TOP3
