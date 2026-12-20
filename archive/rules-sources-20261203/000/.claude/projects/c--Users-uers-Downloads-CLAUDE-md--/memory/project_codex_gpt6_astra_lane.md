---
name: project-codex-gpt6-astra-lane
description: "GPT-6 Astra は当社 Codex(ChatGPT プラン \"prolite\" = Pro $100 相当)で 2026-09-10 から利用可。Codex CLI 0.153 以上が必要。既定 Sol 温存・長時間/高難度/昇格のみ Astra、上限時は Sol へ退避の方針"
metadata: 
  node_type: memory
  type: project
  originSessionId: bd9efef8-bce6-4a48-8ed2-cb55b500227b
  modified: 2026-09-10T08:24:03.900Z
---

2026-09-10 確認: kim@orgiast.jp の ChatGPT プランは JWT 上 `chatgpt_plan_type=prolite`（Pro $100 相当）。Codex の model 一覧に `gpt-6-astra` が出る（Windows 0.153.4 / WSL 0.154.0 で確認。WSL は 0.146 で出なかったので `sudo -n npm i -g @openai/codex@latest` で更新した。sudo はパスワード不要）。

Astra の catalog 情報: context 272k（最大 872k）、reasoning effort low/medium/high/xhigh/max/ultra（ultra=自動タスク委譲・multi_agent v2）、`fast` 速度ティアあり、computer_use / browser_use が stable。上限は Sol より速く消費（Pro $100 で 5h あたり 25〜225 メッセージ目安、週上限あり、消費が速いと Issue #43201 で報告）。

**方針（2026-09-12 PR#346 で main へ merge 済み・ONBOARDING §1.17.2 が正本）**: 通常実装は Sol（上限温存）、`--lane astra` / 指示ファイル先頭 `<!-- lane: astra -->` / 45分超の長時間タスク / Sol 失敗時の昇格のみ Astra。Astra の usage limit は `codex-astra` キーでクールダウンし Sol へ退避（cheap-code へは落とさない）。

**Why:** 投稿（国光宏尚 2026-09-08）のとおり Astra は知能指数では Fable 5.1 に劣るが、AutomationBench 41.4% vs 31.4%、OSWorld 72.6% と「長時間・多ツールで完遂する力」が上。当社の「監督=Claude、実装=Codex」体制では実装レーンの長時間タスクにだけ効く。ただし上限が Sol の数分の一なので全部 Astra にすると即枯渇する。

**How to apply:** 実装委譲は `node tools/codex-do.mjs --prompt-file <spec> --lane auto` を既定にし、E2E/マイグレーション/横断リファクタは `--lane astra`。直叩きは `wsl -d Ubuntu --cd "C:\...\repo" -- timeout 2400 codex exec -m gpt-6-astra -c 'model_reasoning_effort="high"' -s workspace-write - < spec.md`（`--cd` は Windows パス形式。`/mnt/c/...` を渡すと WSL が ERROR_PATH_NOT_FOUND で即終了する）。関連: [[feedback-cost-effectiveness-first]] [[feedback-never-trade-dev-quality-for-cost]]

**2026-09-13 実測（このPC 直近7日）**: astra 77セッション/612.8k tok、sol 322セッション/3000.8k tok、astra の上限到達 0 回。温存設計が効いており Pro $100 のまま運用できている。
