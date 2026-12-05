---
name: project-seat-self-sufficiency
description: 他席が kim-PC に依頼して業務が止まる問題の実測原因（252件の分類）と対策。1Password で解けるのは約5%だけ。GitHub 権限・フォークPR・偽の「kim手動マージ」関所が最大要因（2026-11-04）
metadata:
  node_type: memory
  type: project
  originSessionId: fcff0a71-7e95-45c9-8ce4-998a721a2722
  modified: 2026-11-04T11:42:35.799Z
---

2026-11-04 kim「引き継いでも結局 kim-PC に依頼が来て業務が続かない。各PCで完結させて。1Password 契約したらできる？」

**実測（fleet-inbox 直近60日、他PC→kim-PC 252件）**: GitHub 権限・マージ 96 / 技術的には不要な運用依頼 52 / DWD・Workspace 32 / Vercel・Supabase 所有 26 / kim 判断 14 / 秘密値 13 / ローカル固有 11 / GAS 8。上位リソースは orgiast-claude-rules の PR 116件。

**GitHub が詰まる真因**: 全19リポが kimkon1011 個人所有（org 無し）。auto-merge.yml は ①フォークPR対象外 ②automerge ラベル必須 ③`*keyserve*|*secrets*|*.env*` は「🔒 kim の手動マージ」。③は実際は kim-PC の Claude がマージしているだけで人のレビューは無い＝ただの経路の関所。main 保護は必須チェック test/test-posix のみなので Write 席は自分でマージできる。11/04 時点で未マージ PR 約60件。

**11/04 実施**: 全19リポで nishiOrgiast / cr568 / seisaku-team-org / genbateamtoho-ctrl に Write 付与（一部は招待中→各席で自動承諾ツールを Codex 実装中）。退職者 mihofurukawa0430-svg を aujust から削除。Codex 第1段（gh-accept-invites・access-doctor・フォーク→base push・automerge 自動付与・fleet-mail の kim-PC 宛て権限依頼ゲート・ルール文言）、第2段（keyserve を PC 単位許可リスト＋tier で案件鍵も配る）を起動。

**11/04 第2段の進捗**: keyserve PR #8（PC 単位 tier: `ORGIAST_PC_TIERS_JSON`・`ORGIAST_PC_SECRETS_JSON`・`ORGIAST_PROJECT/WORKSPACE_KEYS_JSON*`。上位 tier は PC 固有秘密で認証された PC だけ）と #9（HANDOVER.md）をマージし、`vercel deploy --prod` で本番反映。反映後も keyserve-status は primary・HTTP 200・従来15ファイルで不変を確認。keyserve は Git 連携の自動デプロイが無く、本番反映には HANDOVER.md ゲートがある。棚卸し文書 = orgiast-claude-rules PR #1509（project 89項目/20ファイル、workspace 11項目、VERCEL_TOKEN は未検出）。残り = env 投入と、各PCへの PC 固有秘密の初回配布方法。codex-do の `--origin unattended` は日次8件で枯れるので、kim が待つ作業は既定（interactive）で起動する。

**11/04 第1段の着地**: PR #1512（gh-accept-invites・access-doctor・pr-land・lib/seat-github・fleet-mail の seatSendGate・ONBOARDING 文言）が automerge で main 着地。本番で実測: 招待承諾は kimkon1011 以外の招待3件を「対象外」で無視、access-doctor は19リポ push 可、kim-PC 宛て「マージ依頼」は exit 2 で拒否。

**1Password の位置づけ**: 鍵の置き場所が変わるだけで、権限・所有・関所は解けない。鍵の配布は既存 keyserve（Vercel 常駐・全PC enroll 済み）で足りる。11/03 決定（契約するなら全部 1Password に一本化）は維持。

**Why:** ルール（[[feedback-handoff-self-contained-no-return-to-sender]]）だけ作っても、権限と鍵の実体が kim に偏ったままなので依頼が止まらなかった。
**How to apply:** 引き継ぎ・新席では、まず `node tools/access-doctor.mjs --fix`（第1段マージ後）。cr@ は社員（増田さん）の Mac でも使うため、鍵はアカウント単位でなく PC 単位で配る。関連: [[feedback-kim-operates-all-seats]] [[project-orgiast-security-handbook]]
